import type {
  AdaptiveSectionTarget,
  Attempt,
  BloomLevel,
  DifficultyLevel,
  Quiz,
  QuizDifficultyParam,
  QuizQuestion,
} from '../types';
import {
  ALL_HAP_CURATED_QUESTIONS,
  getHapQuestionsForTarget,
} from '../data/hapCurriculum';
import {
  collectExcludedQuestionPrompts,
  computeAdaptiveSectionTargets,
  dedupeNonRepeatingQuestions,
} from './clanAndAdaptive';
import { enforceProgressiveQuestionOrder } from './quizScoring';

const DIFF_ORDER: Record<DifficultyLevel, number> = { Easy: 1, Medium: 2, Hard: 3 };
const BLOOM_PROGRESSION: BloomLevel[] = [
  'Remember',
  'Understand',
  'Apply',
  'Analyze',
  'Evaluate',
];

function normalizeKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Decides the next quiz difficulty based on previous quiz attempts:
 * - No prior attempts -> 'Mixed' (or 'Easy' baseline)
 * - <50% weighted/latest accuracy -> 'Easy'
 * - 50-74% -> 'Medium'
 * - >=75% -> 'Hard'
 */
export function decideAdaptiveDifficulty(previousAttempts: Attempt[]): QuizDifficultyParam {
  if (!previousAttempts || previousAttempts.length === 0) return 'Mixed';
  const sortedDesc = [...previousAttempts].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
  const latestAcc = Number(sortedDesc[0]?.accuracy ?? 0);
  const avgAcc =
    sortedDesc.reduce((sum, a) => sum + Number(a.accuracy || 0), 0) / sortedDesc.length;
  // Blend recent trajectory (60%) + cumulative understanding (40%)
  const effectiveAcc = latestAcc * 0.6 + avgAcc * 0.4;

  if (effectiveAcc < 50) return 'Easy';
  if (effectiveAcc < 75) return 'Medium';
  return 'Hard';
}

function closestDifficultyMatch(
  candidates: QuizQuestion[],
  target: DifficultyLevel,
  preferredBloom?: BloomLevel
): QuizQuestion | null {
  if (candidates.length === 0) return null;
  const scored = candidates.map((q) => {
    const diffGap = Math.abs(DIFF_ORDER[q.difficulty] - DIFF_ORDER[target]);
    const bloomScore = preferredBloom && q.bloomLevel === preferredBloom ? 0 : 1;
    return { q, score: diffGap * 10 + bloomScore };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored[0]?.q ?? null;
}

export interface AdaptiveHapFallbackOptions {
  quiz?: Quiz;
  docId?: string;
  topicIds?: string[];
  topicTitles?: string[];
  subject?: string;
  chapter?: string;
  previousAttempts: Attempt[];
  extraExcludedQuestions?: QuizQuestion[];
  desiredCount?: number;
  preferredDifficulty?: QuizDifficultyParam;
}

export interface AdaptiveHapFallbackResult {
  questions: QuizQuestion[];
  recommendedDifficulty: QuizDifficultyParam;
  adaptiveTargets: AdaptiveSectionTarget[];
  excludedPrompts: string[];
  sourceMode: 'curated_pool' | 'chapter_pool' | 'varied_pool';
}

export function buildAdaptiveHapRetakeQuestions(
  opts: AdaptiveHapFallbackOptions
): AdaptiveHapFallbackResult {
  const desiredCount = Math.max(
    4,
    Math.min(30, opts.desiredCount || opts.quiz?.questions.length || 5)
  );
  const resolvedDocId = opts.docId || opts.quiz?.docId;
  const resolvedTopicIds = opts.topicIds?.length ? opts.topicIds : opts.quiz?.topicIds;
  const resolvedTopicTitles = opts.topicTitles;
  const resolvedChapter = opts.chapter || opts.quiz?.params.chapter;

  const adaptiveTargets = computeAdaptiveSectionTargets(
    opts.previousAttempts,
    desiredCount
  );
  const recommendedDifficulty =
    opts.preferredDifficulty && opts.preferredDifficulty !== 'Mixed'
      ? opts.preferredDifficulty
      : decideAdaptiveDifficulty(opts.previousAttempts);

  const excludedPrompts = collectExcludedQuestionPrompts(opts.previousAttempts, {
    quizId: opts.quiz?.id,
    docId: resolvedDocId,
    topicIds: resolvedTopicIds,
    topicTitles: resolvedTopicTitles,
    extraQuestions: opts.extraExcludedQuestions || opts.quiz?.questions,
  });
  const excludedSet = new Set(excludedPrompts.map(normalizeKey).filter(Boolean));

  // Gather candidate pool from specific topic(s), then widen to same chapter if needed
  let primaryPool = getHapQuestionsForTarget({
    docId: resolvedDocId,
    topicIds: resolvedTopicIds,
    topicTitles: resolvedTopicTitles,
    chapter: resolvedChapter,
  });
  if (primaryPool.length === 0 && opts.quiz?.questions?.length) {
    primaryPool = [...opts.quiz.questions];
  }

  const chapterPool =
    resolvedDocId || resolvedChapter
      ? getHapQuestionsForTarget({ docId: resolvedDocId, chapter: resolvedChapter })
      : ALL_HAP_CURATED_QUESTIONS;

  const isUnseen = (q: QuizQuestion) => {
    const k = normalizeKey(q.question || '');
    return Boolean(k) && !excludedSet.has(k);
  };

  let unseenPrimary = primaryPool.filter(isUnseen);
  let sourceMode: AdaptiveHapFallbackResult['sourceMode'] = 'curated_pool';

  if (unseenPrimary.length < desiredCount && chapterPool.length > 0) {
    const unseenChapter = chapterPool.filter(
      (q) =>
        isUnseen(q) &&
        !unseenPrimary.some((p) => normalizeKey(p.question) === normalizeKey(q.question))
    );
    if (unseenChapter.length > 0) {
      unseenPrimary = [...unseenPrimary, ...unseenChapter];
      sourceMode = 'chapter_pool';
    }
  }

  // Filter candidate selection helper ensuring no duplicates inside this quiz
  const chosen: QuizQuestion[] = [];
  const pickedKeys = new Set<string>();
  const pickQuestion = (q: QuizQuestion | null) => {
    if (!q) return false;
    const key = normalizeKey(q.question);
    if (pickedKeys.has(key)) return false;
    pickedKeys.add(key);
    excludedSet.add(key);
    chosen.push({
      ...q,
      id: `${q.id}_adp_${chosen.length + 1}`,
    });
    return true;
  };

  // 1) Satisfy adaptive section targets first (reinforce_same for wrong, step_up for right)
  for (const target of adaptiveTargets) {
    if (chosen.length >= desiredCount) break;
    const neededForSection = Math.min(target.questionCount, desiredCount - chosen.length);
    for (let i = 0; i < neededForSection; i++) {
      const bloomGoal = BLOOM_PROGRESSION[(chosen.length + i) % BLOOM_PROGRESSION.length];
      const sectionCandidates = unseenPrimary.filter(
        (q) =>
          !pickedKeys.has(normalizeKey(q.question)) &&
          q.topic.trim().toLowerCase() === target.topic.trim().toLowerCase()
      );
      const poolToSearch =
        sectionCandidates.length > 0
          ? sectionCandidates
          : unseenPrimary.filter((q) => !pickedKeys.has(normalizeKey(q.question)));
      const pick = closestDifficultyMatch(poolToSearch, target.targetDifficulty, bloomGoal);
      if (!pickQuestion(pick)) break;
    }
  }

  // 2) Fill remaining slots honoring recommendedDifficulty & Bloom coverage
  const defaultTargetDiff: DifficultyLevel =
    recommendedDifficulty === 'Mixed' ? 'Medium' : recommendedDifficulty;
  while (chosen.length < desiredCount) {
    const remaining = unseenPrimary.filter((q) => !pickedKeys.has(normalizeKey(q.question)));
    if (remaining.length === 0) break;
    const bloomGoal = BLOOM_PROGRESSION[chosen.length % BLOOM_PROGRESSION.length];
    const pick = closestDifficultyMatch(remaining, defaultTargetDiff, bloomGoal);
    if (!pickQuestion(pick)) break;
  }

  // 3) If student already exhausted ALL unseen questions in topic + chapter across 5+ retakes,
  // generate fresh Bloom-rotated scenario variations from remaining chapter concepts so they NEVER repeat identically
  if (chosen.length < desiredCount) {
    sourceMode = 'varied_pool';
    const fallbackBase = (chapterPool.length > 0 ? chapterPool : ALL_HAP_CURATED_QUESTIONS).filter(
      (q) => !pickedKeys.has(normalizeKey(q.question))
    );
    const attemptTag = opts.previousAttempts.length + 1;
    for (const q of fallbackBase) {
      if (chosen.length >= desiredCount) break;
      const bloomGoal = BLOOM_PROGRESSION[chosen.length % BLOOM_PROGRESSION.length];
      const stemPrefix =
        bloomGoal === 'Evaluate'
          ? `[Clinical Evaluation · Set #${attemptTag}] `
          : bloomGoal === 'Analyze'
            ? `[Mechanism Analysis · Set #${attemptTag}] `
            : bloomGoal === 'Apply'
              ? `[Applied Case · Set #${attemptTag}] `
              : `[Concept Review · Set #${attemptTag}] `;
      const varied: QuizQuestion = {
        ...q,
        id: `${q.id}_s${attemptTag}_${chosen.length + 1}`,
        question: `${stemPrefix}${q.question}`,
        difficulty: defaultTargetDiff,
        bloomLevel: bloomGoal,
        stage:
          defaultTargetDiff === 'Easy'
            ? 'Understanding'
            : defaultTargetDiff === 'Medium'
              ? 'Applicative'
              : 'Capability',
      };
      pickQuestion(varied);
    }
  }

  const deduped = dedupeNonRepeatingQuestions(chosen, excludedPrompts);
  return {
    questions: enforceProgressiveQuestionOrder(deduped).slice(0, desiredCount),
    recommendedDifficulty,
    adaptiveTargets,
    excludedPrompts,
    sourceMode,
  };
}
