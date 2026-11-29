import type {
  Attempt,
  AttemptAnswer,
  BloomLevel,
  QuestionStage,
  Quiz,
  QuizActivityEvent,
  QuizActivitySummary,
  QuizQuestion,
} from '../types';

export const BLOOM_LEVELS: BloomLevel[] = [
  'Remember',
  'Understand',
  'Apply',
  'Analyze',
  'Evaluate',
];

export function normalizeAnswerText(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeIntegerAnswer(val: string): string | null {
  const cleaned = val.trim().replace(/,/g, '');
  if (!cleaned) return null;
  const match = /^[+-]?\d+(?:\.0+)?$/.exec(cleaned);
  if (!match) return null;
  const parsed = Number.parseInt(cleaned.split('.')[0], 10);
  if (!Number.isFinite(parsed)) return null;
  return String(parsed === 0 ? 0 : parsed);
}

export function isQuestionAnswerCorrect(question: QuizQuestion, selectedAnswer: string): boolean {
  if (!selectedAnswer || !selectedAnswer.trim()) return false;
  if (question.type === 'Integers') {
    const got = normalizeIntegerAnswer(selectedAnswer);
    const expected = normalizeIntegerAnswer(question.correctAnswer);
    return got !== null && expected !== null && got === expected;
  }
  if (question.type === 'Match the following' && question.matchPairs && question.matchPairs.length > 0) {
    try {
      const parsed = JSON.parse(selectedAnswer) as Record<string, string>;
      return question.matchPairs.every(
        (pair) => normalizeAnswerText(parsed[pair.left] || '') === normalizeAnswerText(pair.right)
      );
    } catch {
      return normalizeAnswerText(selectedAnswer) === normalizeAnswerText(question.correctAnswer);
    }
  }
  return normalizeAnswerText(selectedAnswer) === normalizeAnswerText(question.correctAnswer);
}

export function computeProgressiveStageCounts(total: number): {
  understanding: number;
  applicative: number;
  capability: number;
} {
  const count = Math.max(1, Math.floor(total));
  if (count === 1) return { understanding: 1, applicative: 0, capability: 0 };
  if (count === 2) return { understanding: 1, applicative: 1, capability: 0 };

  let capability = Math.max(1, Math.round(count * 0.25));
  let understanding = Math.max(1, Math.round(count * 0.4));
  let applicative = count - understanding - capability;

  while (applicative < 1) {
    if (understanding >= capability && understanding > 1) {
      understanding -= 1;
    } else if (capability > 1) {
      capability -= 1;
    } else {
      break;
    }
    applicative = count - understanding - capability;
  }

  return { understanding, applicative, capability };
}

const STAGE_PRIORITY: Record<QuestionStage, number> = {
  Understanding: 0,
  Applicative: 1,
  Capability: 2,
};

function inferStageRank(q: QuizQuestion): number {
  const diffScore = q.difficulty === 'Easy' ? 0 : q.difficulty === 'Medium' ? 2 : 4;
  const bloomScore =
    q.bloomLevel === 'Remember' || q.bloomLevel === 'Understand'
      ? 0
      : q.bloomLevel === 'Apply'
        ? 1
        : 2;
  return diffScore + bloomScore;
}

export function enforceProgressiveQuestionOrder(questions: QuizQuestion[]): QuizQuestion[] {
  if (questions.length === 0) return [];
  const validStages = new Set<QuestionStage>(['Understanding', 'Applicative', 'Capability']);
  const allTagged = questions.every((q) => q.stage && validStages.has(q.stage));
  const counts = computeProgressiveStageCounts(questions.length);

  if (allTagged) {
    const presentStages = new Set(questions.map((q) => q.stage as QuestionStage));
    const expectsAllThree = questions.length >= 3;
    if (!expectsAllThree || presentStages.size === 3) {
      return [...questions]
        .map((q, idx) => ({ q, idx }))
        .sort((a, b) => {
          const diff = STAGE_PRIORITY[a.q.stage!] - STAGE_PRIORITY[b.q.stage!];
          return diff !== 0 ? diff : a.idx - b.idx;
        })
        .map(({ q }) => ({
          ...q,
          difficulty: q.stage === 'Capability' ? 'Hard' : q.difficulty,
        }));
    }
  }

  // Fallback or partial stage distribution: sort by conceptual -> applicative -> capability complexity and slice cleanly
  const sorted = [...questions]
    .map((q, idx) => ({ q, idx }))
    .sort((a, b) => {
      const stageDiff =
        (a.q.stage && validStages.has(a.q.stage) ? STAGE_PRIORITY[a.q.stage] : 1) -
        (b.q.stage && validStages.has(b.q.stage) ? STAGE_PRIORITY[b.q.stage] : 1);
      if (stageDiff !== 0) return stageDiff;
      const rankDiff = inferStageRank(a.q) - inferStageRank(b.q);
      return rankDiff !== 0 ? rankDiff : a.idx - b.idx;
    });

  return sorted.map(({ q }, i) => {
    const stage: QuestionStage =
      i < counts.understanding
        ? 'Understanding'
        : i < counts.understanding + counts.applicative
          ? 'Applicative'
          : 'Capability';
    return {
      ...q,
      stage,
      difficulty: stage === 'Capability' ? 'Hard' : q.difficulty,
    };
  });
}

export interface StageBreakdown {
  stage: QuestionStage;
  attempted: number;
  correct: number;
  accuracy: number;
}

export function computeStageBreakdown(answers: AttemptAnswer[]): StageBreakdown[] {
  const stages: QuestionStage[] = ['Understanding', 'Applicative', 'Capability'];
  return stages.map((stage) => {
    const matched = answers.filter((a) => a.stage === stage);
    const correct = matched.filter((a) => a.correct).length;
    return {
      stage,
      attempted: matched.length,
      correct,
      accuracy: matched.length > 0 ? Math.round((correct / matched.length) * 100) : 0,
    };
  });
}

export interface BloomBreakdown {
  bloomLevel: BloomLevel;
  attempted: number;
  correct: number;
  accuracy: number;
}

export function computeBloomBreakdown(answers: AttemptAnswer[]): BloomBreakdown[] {
  return BLOOM_LEVELS.map((bloomLevel) => {
    const matched = answers.filter((a) => a.bloomLevel === bloomLevel);
    const correct = matched.filter((a) => a.correct).length;
    return {
      bloomLevel,
      attempted: matched.length,
      correct,
      accuracy: matched.length > 0 ? Math.round((correct / matched.length) * 100) : 0,
    };
  });
}

export interface WhereToImproveAdvice {
  weakBlooms: BloomBreakdown[];
  weakStages: StageBreakdown[];
  weakTopics: TopicBreakdown[];
  suggestions: string[];
}

const BLOOM_GUIDANCE: Record<BloomLevel, string> = {
  Remember: 'Review key definitions, drug/reagent names, and core facts before attempting.',
  Understand: 'Focus on why mechanisms work and compare concepts in your own words.',
  Apply: 'Practice scenario-based and calculation problems using the 20-minute reading notes.',
  Analyze: 'Break multi-step physiological or chemical cause-and-effect chains apart.',
  Evaluate: 'Compare exceptions, contraindications, and edge-case diagnostic judgments.',
};

export function generateWhereToImproveAdvice(answers: AttemptAnswer[]): WhereToImproveAdvice {
  const bloomBreakdown = computeBloomBreakdown(answers);
  const stageBreakdown = computeStageBreakdown(answers);
  const weakTopics = computeWeakTopics(answers, 70);

  const weakBlooms = bloomBreakdown
    .filter((b) => b.attempted > 0 && b.accuracy < 70)
    .sort((a, b) => a.accuracy - b.accuracy);

  const weakStages = stageBreakdown
    .filter((s) => s.attempted > 0 && s.accuracy < 70)
    .sort((a, b) => a.accuracy - b.accuracy);

  const suggestions: string[] = [];
  for (const wb of weakBlooms.slice(0, 2)) {
    suggestions.push(
      `Bloom Level — ${wb.bloomLevel} (${wb.accuracy}%): ${BLOOM_GUIDANCE[wb.bloomLevel]}`
    );
  }
  for (const ws of weakStages.slice(0, 2)) {
    suggestions.push(
      `${ws.stage} Stage (${ws.accuracy}%): Re-read topic examples targeting ${ws.stage.toLowerCase()} mastery.`
    );
  }
  if (weakTopics.length > 0) {
    suggestions.push(
      `Revisit concept(s): ${weakTopics.slice(0, 3).map((wt) => `${wt.topic} (${wt.accuracy}%)`).join(', ')}.`
    );
  }
  if (suggestions.length === 0 && answers.length > 0) {
    suggestions.push('Strong command across tested Bloom taxonomy levels. Challenge yourself with Hard capability drills.');
  }

  return {
    weakBlooms,
    weakStages,
    weakTopics,
    suggestions,
  };
}

export function getShuffledMatchRightOptions(
  seedKey: string,
  pairs: { left: string; right: string }[]
): string[] {
  const items = pairs.map((p) => p.right);
  if (items.length <= 1) return items;

  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    hash = Math.imul(hash ^ (i + 1), 16777619) >>> 0;
    const j = hash % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }

  // Avoid trivial identical alignment when possible
  if (arr.every((val, idx) => val === items[idx]) && arr.length > 1) {
    const first = arr.shift()!;
    arr.push(first);
  }
  return arr;
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

export function summarizeQuizActivities(
  events: QuizActivityEvent[],
  usedFullscreen = false
): QuizActivitySummary {
  const tabSwitches = events.filter((e) => e.type === 'tab_switch').length;
  const windowBlurs = events.filter((e) => e.type === 'window_blur').length;
  const fullscreenExits = events.filter((e) => e.type === 'fullscreen_exit').length;
  const copyAttempts = events.filter((e) => e.type === 'copy_attempt').length;
  const enteredFullscreen = usedFullscreen || events.some((e) => e.type === 'fullscreen_enter');

  return {
    tabSwitches,
    windowBlurs,
    fullscreenExits,
    copyAttempts,
    totalFlaggedEvents: tabSwitches + windowBlurs + fullscreenExits + copyAttempts,
    usedFullscreen: enteredFullscreen,
  };
}

export function scoreQuizAttempt(
  quiz: Quiz,
  userAnswers: Record<string, { answer: string; timeSpentSec: number }>
): {
  score: number;
  maxScore: number;
  accuracy: number;
  correctCount: number;
  answers: AttemptAnswer[];
} {
  const { negativeMarking, negativeValue } = quiz.params;
  const penalty = negativeMarking ? Math.abs(negativeValue || 0.25) : 0;
  let score = 0;
  let correctCount = 0;

  const answers: AttemptAnswer[] = quiz.questions.map((q) => {
    const entry = userAnswers[q.id];
    const selected = entry?.answer ?? '';
    const timeSpentSec = entry?.timeSpentSec ?? 0;
    const isAnswered = selected.trim().length > 0;
    const correct = isAnswered ? isQuestionAnswerCorrect(q, selected) : false;

    if (correct) {
      correctCount += 1;
      score += 1;
    } else if (isAnswered && penalty > 0) {
      score -= penalty;
    }

    return {
      questionId: q.id,
      questionText: q.question,
      selectedAnswer: selected,
      correctAnswer: q.correctAnswer,
      correct,
      timeSpentSec,
      subject: q.subject,
      chapter: q.chapter,
      topic: q.topic,
      difficulty: q.difficulty,
      ...(q.stage ? { stage: q.stage } : {}),
      bloomLevel: q.bloomLevel,
      type: q.type,
    };
  });

  const maxScore = quiz.questions.length;
  const clampedScore = Math.max(0, Number(score.toFixed(2)));
  const accuracy = maxScore > 0 ? Math.round((correctCount / maxScore) * 100) : 0;

  return {
    score: clampedScore,
    maxScore,
    accuracy,
    correctCount,
    answers,
  };
}

export interface TopicBreakdown {
  subject: string;
  chapter: string;
  topic: string;
  attempted: number;
  correct: number;
  accuracy: number;
}

export function computeWeakTopics(answers: AttemptAnswer[], thresholdPct = 70): TopicBreakdown[] {
  const map = new Map<string, { subject: string; chapter: string; topic: string; attempted: number; correct: number }>();
  for (const ans of answers) {
    const key = `${ans.subject}::${ans.chapter}::${ans.topic}`;
    const existing = map.get(key) ?? {
      subject: ans.subject,
      chapter: ans.chapter,
      topic: ans.topic,
      attempted: 0,
      correct: 0,
    };
    existing.attempted += 1;
    if (ans.correct) existing.correct += 1;
    map.set(key, existing);
  }

  return Array.from(map.values())
    .map((item) => ({
      ...item,
      accuracy: item.attempted > 0 ? Math.round((item.correct / item.attempted) * 100) : 0,
    }))
    .filter((item) => item.accuracy < thresholdPct)
    .sort((a, b) => a.accuracy - b.accuracy);
}

export interface StudentAlert {
  userId: string;
  type: 'score_drop' | 'inactive';
  message: string;
  severity: 'high' | 'medium';
}

export function detectPerformanceAlerts(
  userIds: string[],
  attempts: Attempt[],
  nowMs = Date.now(),
  inactiveDays = 7,
  dropThresholdPct = 15
): StudentAlert[] {
  const alerts: StudentAlert[] = [];
  const byUser = new Map<string, Attempt[]>();
  for (const att of attempts) {
    const list = byUser.get(att.userId) ?? [];
    list.push(att);
    byUser.set(att.userId, list);
  }

  const inactiveWindowMs = inactiveDays * 24 * 60 * 60 * 1000;

  for (const uid of userIds) {
    const userAttempts = (byUser.get(uid) ?? []).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
    if (userAttempts.length === 0) {
      alerts.push({
        userId: uid,
        type: 'inactive',
        message: `No quiz attempts recorded in the last ${inactiveDays} days.`,
        severity: 'medium',
      });
      continue;
    }

    const latestMs = Date.parse(userAttempts[0].createdAt);
    if (!Number.isNaN(latestMs) && nowMs - latestMs > inactiveWindowMs) {
      const daysAgo = Math.floor((nowMs - latestMs) / (24 * 60 * 60 * 1000));
      alerts.push({
        userId: uid,
        type: 'inactive',
        message: `Inactive for ${daysAgo} days (no attempts).`,
        severity: 'medium',
      });
    }

    if (userAttempts.length >= 2) {
      const recentAvg =
        userAttempts.slice(0, Math.min(2, userAttempts.length)).reduce((s, a) => s + a.accuracy, 0) /
        Math.min(2, userAttempts.length);
      const priorAttempts = userAttempts.slice(2);
      const baselineAvg =
        priorAttempts.length > 0
          ? priorAttempts.reduce((s, a) => s + a.accuracy, 0) / priorAttempts.length
          : userAttempts[1].accuracy;
      const drop = baselineAvg - recentAvg;
      if (drop >= dropThresholdPct) {
        alerts.push({
          userId: uid,
          type: 'score_drop',
          message: `Recent accuracy dropped by ${Math.round(drop)}% compared to baseline.`,
          severity: 'high',
        });
      }
    }
  }

  return alerts;
}

export function calculateBattlePoints(
  isCorrect: boolean,
  responseMs: number,
  timeLimitMs: number,
  doublePointsActive: boolean
): number {
  if (!isCorrect) return 0;
  const clampedLimit = Math.max(1000, timeLimitMs);
  const clampedResponse = Math.max(0, Math.min(clampedLimit, responseMs));
  const speedRatio = 1 - clampedResponse / clampedLimit;
  const speedBonus = Math.round(speedRatio * 50);
  const basePlusBonus = 100 + speedBonus;
  return doublePointsActive ? basePlusBonus * 2 : basePlusBonus;
}
