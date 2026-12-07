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
  normalizeQuestionStemKey,
  stepUpDifficulty,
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
  return normalizeQuestionStemKey(s);
}

/**
 * Decides the next quiz difficulty based on previous quiz attempts:
 * - No prior attempts -> 'Mixed'
 * - Escalates difficulty when student aced prior attempts (>=75% or aced 2+ attempts -> steps up Easy -> Medium -> Hard)
 * - <50% -> 'Easy'
 * - 50-74% -> 'Medium'
 * - >=75% -> 'Hard'
 */
export function decideAdaptiveDifficulty(previousAttempts: Attempt[]): QuizDifficultyParam {
  if (!previousAttempts || previousAttempts.length === 0) return 'Mixed';
  const sortedDesc = [...previousAttempts].sort(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
  );
  const latest = sortedDesc[0];
  const latestAcc = Number(latest?.accuracy ?? 0);
  const avgAcc =
    sortedDesc.reduce((sum, a) => sum + Number(a.accuracy || 0), 0) / sortedDesc.length;

  // If latest 2 attempts were both aced (>= 75%) or latest was high mastery (>= 85%) after an earlier attempt
  if (sortedDesc.length >= 2) {
    const secondLatestAcc = Number(sortedDesc[1]?.accuracy ?? 0);
    if ((latestAcc >= 75 && secondLatestAcc >= 75) || latestAcc >= 85) {
      return 'Hard';
    }
    // If latest attempt was aced (>= 80%), guarantee stepping up at least one tier above the latest attempt difficulty
    if (latestAcc >= 80) {
      const prevDiff = latest?.params?.difficulty;
      if (prevDiff === 'Easy') return 'Medium';
      if (prevDiff === 'Medium' || prevDiff === 'Hard') return 'Hard';
    }
  }

  // Blend recent trajectory (60%) + cumulative understanding (40%)
  const effectiveAcc = latestAcc * 0.6 + avgAcc * 0.4;

  if (effectiveAcc < 50) return 'Easy';
  if (effectiveAcc < 75) return 'Medium';
  return 'Hard';
}

function closestDifficultyMatch(
  candidates: QuizQuestion[],
  target: DifficultyLevel,
  preferredBloom?: BloomLevel,
  enforceAtLeastTarget = false
): QuizQuestion | null {
  if (candidates.length === 0) return null;
  const scored = candidates.map((q) => {
    const gap = DIFF_ORDER[q.difficulty] - DIFF_ORDER[target];
    // When stepping up on an aced topic, strongly prefer candidates at or above target difficulty
    const diffPenalty =
      enforceAtLeastTarget && gap < 0 ? Math.abs(gap) * 25 : Math.abs(gap) * 10;
    const bloomScore = preferredBloom && q.bloomLevel === preferredBloom ? 0 : 1;
    return { q, score: diffPenalty + bloomScore };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored[0]?.q ?? null;
}

export interface AdaptiveHapFallbackOptions {
  quiz?: Quiz;
  quizzes?: Quiz[];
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

  const extraCombined = [
    ...(opts.extraExcludedQuestions || []),
    ...(opts.quiz?.questions || []),
  ];

  const excludedPrompts = collectExcludedQuestionPrompts(opts.previousAttempts, {
    quizId: opts.quiz?.id,
    docId: resolvedDocId,
    topicIds: resolvedTopicIds,
    topicTitles: resolvedTopicTitles,
    extraQuestions: extraCombined,
    quizzes: opts.quizzes,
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
  const pickQuestion = (q: QuizQuestion | null, enforceTarget?: AdaptiveSectionTarget) => {
    if (!q) return false;
    const key = normalizeKey(q.question);
    if (!key || pickedKeys.has(key) || excludedSet.has(key)) return false;
    pickedKeys.add(key);
    excludedSet.add(key);

    let nextQ: QuizQuestion = {
      ...q,
      id: `${q.id}_adp_${chosen.length + 1}`,
    };

    // For previously aced topics (step_up), ensure served item does not regress below targetDifficulty
    if (enforceTarget && enforceTarget.action === 'step_up') {
      const raisedDiff =
        DIFF_ORDER[nextQ.difficulty] < DIFF_ORDER[enforceTarget.targetDifficulty]
          ? enforceTarget.targetDifficulty
          : nextQ.difficulty;
      const raisedBloom =
        raisedDiff === 'Hard' &&
        (nextQ.bloomLevel === 'Remember' || nextQ.bloomLevel === 'Understand')
          ? enforceTarget.targetBloom || 'Analyze'
          : nextQ.bloomLevel;
      nextQ = {
        ...nextQ,
        difficulty: raisedDiff,
        bloomLevel: raisedBloom,
        ...(raisedDiff === 'Hard' ? { stage: 'Capability' } : {}),
      };
    }

    chosen.push(nextQ);
    return true;
  };

  // 1) Satisfy adaptive section targets first (reinforce_same for wrong, step_up for right/aced)
  for (const target of adaptiveTargets) {
    if (chosen.length >= desiredCount) break;
    const neededForSection = Math.min(target.questionCount, desiredCount - chosen.length);
    for (let i = 0; i < neededForSection; i++) {
      const bloomGoal =
        target.targetBloom ||
        BLOOM_PROGRESSION[(chosen.length + i) % BLOOM_PROGRESSION.length];
      const sectionCandidates = unseenPrimary.filter(
        (q) =>
          !pickedKeys.has(normalizeKey(q.question)) &&
          q.topic.trim().toLowerCase() === target.topic.trim().toLowerCase()
      );
      const poolToSearch =
        sectionCandidates.length > 0
          ? sectionCandidates
          : unseenPrimary.filter((q) => !pickedKeys.has(normalizeKey(q.question)));
      const pick = closestDifficultyMatch(
        poolToSearch,
        target.targetDifficulty,
        bloomGoal,
        target.action === 'step_up'
      );
      if (!pickQuestion(pick, target)) break;
    }
  }

  // 2) Fill remaining slots honoring recommendedDifficulty & Bloom coverage
  const defaultTargetDiff: DifficultyLevel =
    recommendedDifficulty === 'Mixed' ? 'Medium' : recommendedDifficulty;
  while (chosen.length < desiredCount) {
    const remaining = unseenPrimary.filter((q) => !pickedKeys.has(normalizeKey(q.question)));
    if (remaining.length === 0) break;
    const bloomGoal =
      defaultTargetDiff === 'Hard'
        ? chosen.length % 2 === 0
          ? 'Analyze'
          : 'Evaluate'
        : BLOOM_PROGRESSION[chosen.length % BLOOM_PROGRESSION.length];
    const pick = closestDifficultyMatch(remaining, defaultTargetDiff, bloomGoal, true);
    if (!pickQuestion(pick)) break;
  }

  // 3) If student already exhausted ALL unseen questions in topic + chapter across 5+ retakes,
  // generate genuinely distinct Bloom-rotated clinical/analytical synthesis questions so nothing ever repeats verbatim
  if (chosen.length < desiredCount) {
    sourceMode = 'varied_pool';
    const rawFallbackPool = chapterPool.length > 0 ? chapterPool : ALL_HAP_CURATED_QUESTIONS;
    const fallbackBase = rawFallbackPool.filter(
      (q) => !pickedKeys.has(normalizeKey(q.question))
    );
    const attemptTag = opts.previousAttempts.length + 1;
    const stepUpTarget = adaptiveTargets.find((t) => t.action === 'step_up');
    const escalatedDiff: DifficultyLevel = stepUpTarget
      ? stepUpTarget.targetDifficulty
      : defaultTargetDiff === 'Easy' && attemptTag >= 2
        ? stepUpDifficulty(defaultTargetDiff)
        : defaultTargetDiff;

    for (const q of fallbackBase) {
      if (chosen.length >= desiredCount) break;
      const bloomGoal: BloomLevel =
        escalatedDiff === 'Hard'
          ? chosen.length % 2 === 0
            ? 'Analyze'
            : 'Evaluate'
          : BLOOM_PROGRESSION[chosen.length % BLOOM_PROGRESSION.length];
      const stemPrefix =
        bloomGoal === 'Evaluate'
          ? `Round #${attemptTag} Clinical Synthesis —`
          : bloomGoal === 'Analyze'
            ? `Round #${attemptTag} Mechanism Evaluation —`
            : bloomGoal === 'Apply'
              ? `Round #${attemptTag} Applied Case —`
              : `Round #${attemptTag} Deep Check —`;
      const variedPrompt = `${stemPrefix} Regarding ${q.topic}, evaluate: ${q.question}`;
      const variedKey = normalizeKey(variedPrompt);
      if (excludedSet.has(variedKey) || pickedKeys.has(variedKey)) continue;

      const varied: QuizQuestion = {
        ...q,
        id: `${q.id}_s${attemptTag}_${chosen.length + 1}`,
        question: variedPrompt,
        difficulty: escalatedDiff,
        bloomLevel: bloomGoal,
        stage:
          escalatedDiff === 'Easy'
            ? 'Understanding'
            : escalatedDiff === 'Medium'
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

/**
 * Ensures AI-generated retake questions never contain previously asked prompts AND
 * tops up any missing slots with unseen adaptive questions (with escalated difficulty for aced topics).
 */
export function resolveNonRepeatingQuizQuestions(params: {
  aiQuestions?: QuizQuestion[];
  excludeQuestions: string[];
  desiredCount: number;
  fallbackOptions: Omit<AdaptiveHapFallbackOptions, 'desiredCount' | 'extraExcludedQuestions'>;
  extraExcludedQuestions?: QuizQuestion[];
}): {
  questions: QuizQuestion[];
  removedDuplicatesCount: number;
  toppedUpFromFallback: boolean;
} {
  const { aiQuestions = [], excludeQuestions, desiredCount, fallbackOptions } = params;
  const freshFromAi = dedupeNonRepeatingQuestions(aiQuestions, excludeQuestions);
  const removedDuplicatesCount = Math.max(0, aiQuestions.length - freshFromAi.length);

  if (freshFromAi.length >= desiredCount) {
    return {
      questions: enforceProgressiveQuestionOrder(freshFromAi.slice(0, desiredCount)),
      removedDuplicatesCount,
      toppedUpFromFallback: false,
    };
  }

  const needed = Math.max(0, desiredCount - freshFromAi.length);
  const excludeStubs: QuizQuestion[] = excludeQuestions.map((text, idx) => ({
    id: `excl_stub_${idx}`,
    question: text,
    type: 'MCQ',
    options: [],
    correctAnswer: '',
    explanation: '',
    difficulty: 'Medium',
    stage: 'Understanding',
    bloomLevel: 'Understand',
    subject: '',
    chapter: '',
    topic: '',
  }));
  const combinedExcluded = [
    ...excludeStubs,
    ...(params.extraExcludedQuestions || []),
    ...freshFromAi,
  ];
  const fallback = buildAdaptiveHapRetakeQuestions({
    ...fallbackOptions,
    extraExcludedQuestions: combinedExcluded,
    desiredCount: Math.max(needed, Math.min(desiredCount, 4)),
  });

  // Dedupe fallback strictly against excludeQuestions + freshFromAi
  const seenKeys = new Set(
    [...excludeQuestions, ...freshFromAi.map((q) => q.question)]
      .map(normalizeQuestionStemKey)
      .filter(Boolean)
  );
  const unseenFallback = fallback.questions.filter((q) => {
    const key = normalizeQuestionStemKey(q.question || '');
    if (!key || seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  const merged = [...freshFromAi, ...unseenFallback].slice(0, desiredCount);
  return {
    questions: enforceProgressiveQuestionOrder(merged),
    removedDuplicatesCount,
    toppedUpFromFallback: unseenFallback.length > 0,
  };
}
