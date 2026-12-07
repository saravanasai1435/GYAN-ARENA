import type {
  AdaptiveSectionTarget,
  Attempt,
  Batch,
  ClanTier,
  DifficultyLevel,
  FacultyReviewRating,
  LeaderboardEntry,
  Quiz,
  QuizQuestion,
  StudyDoc,
  UserProfile,
} from '../types';
import { buildTopicsSourceContent } from './docTopics';
import { computeAttemptXpGain } from './leveling';
import {
  computeBloomBreakdown,
  computeStageBreakdown,
  computeWeakTopics,
  formatDurationCompact,
} from './quizScoring';

export interface ClanTierMeta {
  tier: ClanTier;
  label: string;
  minAccuracy: number;
  maxAccuracyExclusive: number;
  rangeLabel: string;
  tagline: string;
}

export const CLAN_TIER_METAS: ClanTierMeta[] = [
  {
    tier: 'STAR',
    label: 'STAR Clan',
    minAccuracy: 90,
    maxAccuracyExclusive: 101,
    rangeLabel: '90% & above',
    tagline: 'Top mastery tier — consistently high accuracy and analytical precision.',
  },
  {
    tier: 'SPARK',
    label: 'SPARK Clan',
    minAccuracy: 70,
    maxAccuracyExclusive: 90,
    rangeLabel: '70% – 89%',
    tagline: 'Strong conceptual momentum — refine capability-stage edge cases to reach STAR.',
  },
  {
    tier: 'RUNNERS',
    label: 'RUNNERS Clan',
    minAccuracy: 50,
    maxAccuracyExclusive: 70,
    rangeLabel: '50% – 69%',
    tagline: 'Building pace — target weak Bloom levels and missed sections to enter SPARK.',
  },
  {
    tier: 'DULLERS',
    label: 'DULLERS Clan',
    minAccuracy: 0,
    maxAccuracyExclusive: 50,
    rangeLabel: 'Below 50%',
    tagline: 'Foundation recovery tier — complete guided reading and reinforce core concepts.',
  },
];

export function classifyClanTier(accuracyPct: number): ClanTier {
  const safe = Number.isFinite(accuracyPct) ? accuracyPct : 0;
  if (safe >= 90) return 'STAR';
  if (safe >= 70) return 'SPARK';
  if (safe >= 50) return 'RUNNERS';
  return 'DULLERS';
}

export function getClanTierMeta(tier: ClanTier): ClanTierMeta {
  return CLAN_TIER_METAS.find((m) => m.tier === tier) || CLAN_TIER_METAS[3];
}

export function getNextClanProgression(accuracyPct: number): {
  currentTier: ClanTier;
  nextTier: ClanTier | null;
  targetAccuracy: number | null;
  pointsNeeded: number;
} {
  const safe = Math.max(0, Math.min(100, Math.round(Number.isFinite(accuracyPct) ? accuracyPct : 0)));
  const currentTier = classifyClanTier(safe);
  if (currentTier === 'STAR') {
    return { currentTier, nextTier: null, targetAccuracy: null, pointsNeeded: 0 };
  }
  if (currentTier === 'SPARK') {
    return { currentTier, nextTier: 'STAR', targetAccuracy: 90, pointsNeeded: Math.max(1, 90 - safe) };
  }
  if (currentTier === 'RUNNERS') {
    return { currentTier, nextTier: 'SPARK', targetAccuracy: 70, pointsNeeded: Math.max(1, 70 - safe) };
  }
  return { currentTier, nextTier: 'RUNNERS', targetAccuracy: 50, pointsNeeded: Math.max(1, 50 - safe) };
}

export interface ClanMemberStanding {
  uid: string;
  displayName: string;
  fullName: string;
  studentId?: string;
  avatarColor: string;
  batchIds: string[];
  batchLabel: string;
  avgAccuracy: number;
  clanTier: ClanTier;
  overallRank: number;
  clanRank: number;
  clanTotal: number;
  totalPlayed: number;
  quizCount: number;
  assignmentCount: number;
  battleCount: number;
  battleWins: number;
  totalXp: number;
  reviewedCount: number;
  hasAttempts: boolean;
  isCurrentUser: boolean;
}

export interface ClanDashboardSummary {
  members: ClanMemberStanding[];
  currentUserMember: ClanMemberStanding | null;
  tierCounts: Record<ClanTier, number>;
  activeStudentsCount: number;
  totalStudentsCount: number;
  scopeAvgAccuracy: number;
}

export interface BuildClanStandingsOptions {
  currentUserId?: string | null;
  batchIdFilter?: string;
  batches?: Batch[];
  remoteEntries?: LeaderboardEntry[];
}

export function buildClanStandings(
  users: UserProfile[],
  attempts: Attempt[],
  options: BuildClanStandingsOptions = {}
): ClanDashboardSummary {
  const {
    currentUserId = null,
    batchIdFilter = 'all',
    batches = [],
    remoteEntries = [],
  } = options;

  const batchMap = new Map<string, string>();
  for (const b of batches) batchMap.set(b.id, b.name);

  const attemptsByUser = new Map<string, Attempt[]>();
  for (const att of attempts) {
    const list = attemptsByUser.get(att.userId);
    if (list) list.push(att);
    else attemptsByUser.set(att.userId, [att]);
  }

  const rawByUid = new Map<string, Omit<ClanMemberStanding, 'overallRank' | 'clanRank' | 'clanTotal'>>();

  for (const u of users) {
    if (u.role !== 'student' || u.disabled) continue;
    const stuAttempts = attemptsByUser.get(u.uid) ?? [];
    const totalPlayed = stuAttempts.length;
    const avgAccuracy = totalPlayed
      ? Math.round(stuAttempts.reduce((s, a) => s + (a.accuracy || 0), 0) / totalPlayed)
      : 0;
    const assignmentCount = stuAttempts.filter((a) => a.source === 'assignment').length;
    const battleCount = stuAttempts.filter((a) => a.source === 'battle').length;
    const quizCount = totalPlayed - assignmentCount - battleCount;
    const battleWins = stuAttempts.filter(
      (a) => a.source === 'battle' && (a.battleWon === true || (a.battleRank === 1 && (a.battlePlayersCount ?? 0) >= 2))
    ).length;
    const derivedXp = stuAttempts.reduce((s, a) => s + computeAttemptXpGain(a), 0);
    const totalXp = Math.max(u.xp || 0, derivedXp);
    const reviewedCount = stuAttempts.filter((a) => Boolean(a.facultyReview?.comment?.trim())).length;

    const batchIds = u.batchIds || [];
    const batchLabel =
      batchIds.map((bid) => batchMap.get(bid)).filter((n): n is string => Boolean(n)).join(', ') || 'Unassigned';

    rawByUid.set(u.uid, {
      uid: u.uid,
      displayName: (u.displayName || u.fullName || u.studentId || 'Student').trim(),
      fullName: u.fullName,
      studentId: u.studentId,
      avatarColor: u.avatarColor || '#1E40AF',
      batchIds,
      batchLabel,
      avgAccuracy,
      clanTier: classifyClanTier(avgAccuracy),
      totalPlayed,
      quizCount,
      assignmentCount,
      battleCount,
      battleWins: Math.max(u.battleWins ?? 0, battleWins),
      totalXp,
      reviewedCount,
      hasAttempts: totalPlayed > 0,
      isCurrentUser: u.uid === currentUserId,
    });
  }

  for (const remote of remoteEntries) {
    if (!remote || !remote.uid) continue;
    const existing = rawByUid.get(remote.uid);
    const remoteTotalPlayed = (remote.quizCount || 0) + (remote.battlePlayed || 0);
    if (existing) {
      if (!existing.hasAttempts && remoteTotalPlayed > 0) {
        const avg = Math.max(0, Math.min(100, Math.round(remote.avgAccuracy || 0)));
        rawByUid.set(remote.uid, {
          ...existing,
          avgAccuracy: avg,
          clanTier: classifyClanTier(avg),
          totalPlayed: remoteTotalPlayed,
          quizCount: remote.quizCount || 0,
          battleCount: remote.battlePlayed || 0,
          battleWins: Math.max(existing.battleWins, remote.battleWins || 0),
          totalXp: Math.max(existing.totalXp, remote.totalXp || 0),
          hasAttempts: true,
        });
      }
      continue;
    }

    const avg = Math.max(0, Math.min(100, Math.round(remote.avgAccuracy || 0)));
    const batchIds = remote.batchIds || [];
    const batchLabel =
      batchIds.map((bid) => batchMap.get(bid)).filter((n): n is string => Boolean(n)).join(', ') || 'College Cohort';

    rawByUid.set(remote.uid, {
      uid: remote.uid,
      displayName: remote.displayName || 'Scholar',
      fullName: remote.displayName || 'Scholar',
      avatarColor: remote.avatarColor || '#1E40AF',
      batchIds,
      batchLabel,
      avgAccuracy: avg,
      clanTier: classifyClanTier(avg),
      totalPlayed: remoteTotalPlayed,
      quizCount: remote.quizCount || 0,
      assignmentCount: 0,
      battleCount: remote.battlePlayed || 0,
      battleWins: remote.battleWins || 0,
      totalXp: Math.max(0, Math.round(remote.totalXp || 0)),
      reviewedCount: 0,
      hasAttempts: remoteTotalPlayed > 0,
      isCurrentUser: remote.uid === currentUserId,
    });
  }

  let pool = Array.from(rawByUid.values());
  if (batchIdFilter && batchIdFilter !== 'all') {
    pool = pool.filter((m) => m.batchIds.includes(batchIdFilter));
  }

  pool.sort((a, b) => {
    if (a.hasAttempts !== b.hasAttempts) return a.hasAttempts ? -1 : 1;
    if (b.avgAccuracy !== a.avgAccuracy) return b.avgAccuracy - a.avgAccuracy;
    if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
    if (b.totalPlayed !== a.totalPlayed) return b.totalPlayed - a.totalPlayed;
    return a.displayName.localeCompare(b.displayName);
  });

  const clanBuckets: Record<ClanTier, typeof pool> = {
    STAR: [],
    SPARK: [],
    RUNNERS: [],
    DULLERS: [],
  };
  for (const item of pool) {
    clanBuckets[item.clanTier].push(item);
  }

  const clanPositionMap = new Map<string, { clanRank: number; clanTotal: number }>();
  for (const tier of ['STAR', 'SPARK', 'RUNNERS', 'DULLERS'] as ClanTier[]) {
    const bucket = clanBuckets[tier];
    bucket.forEach((member, idx) => {
      clanPositionMap.set(member.uid, {
        clanRank: idx + 1,
        clanTotal: bucket.length,
      });
    });
  }

  const members: ClanMemberStanding[] = pool.map((m, idx) => {
    const pos = clanPositionMap.get(m.uid) || { clanRank: 1, clanTotal: 1 };
    return {
      ...m,
      overallRank: idx + 1,
      clanRank: pos.clanRank,
      clanTotal: pos.clanTotal,
    };
  });

  const tierCounts: Record<ClanTier, number> = {
    STAR: clanBuckets.STAR.length,
    SPARK: clanBuckets.SPARK.length,
    RUNNERS: clanBuckets.RUNNERS.length,
    DULLERS: clanBuckets.DULLERS.length,
  };

  const active = members.filter((m) => m.hasAttempts);
  const scopeAvgAccuracy = active.length
    ? Math.round(active.reduce((s, m) => s + m.avgAccuracy, 0) / active.length)
    : 0;

  return {
    members,
    currentUserMember:
      (currentUserId ? members.find((m) => m.uid === currentUserId) : null) ?? null,
    tierCounts,
    activeStudentsCount: active.length,
    totalStudentsCount: members.length,
    scopeAvgAccuracy,
  };
}

export interface ClanImprovementTip {
  id: string;
  category: 'activity' | 'understanding' | 'clan_goal';
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'positive';
}

export function buildClanImprovementTips(
  studentAttempts: Attempt[],
  avgAccuracy: number,
  clanTier: ClanTier
): ClanImprovementTip[] {
  const tips: ClanImprovementTip[] = [];
  const progression = getNextClanProgression(avgAccuracy);

  if (studentAttempts.length === 0) {
    return [
      {
        id: 'tip_start_first',
        category: 'clan_goal',
        title: 'Complete Your First Evaluation to Unlock Placement',
        detail:
          'You are currently placed in DULLERS Clan (0%) with 0 quizzes played. Complete a 20-minute topic reading and 10-minute quiz or pending assignment to climb into RUNNERS (50%+), SPARK (70%+), or STAR (90%+).',
        priority: 'high',
      },
      {
        id: 'tip_start_bloom',
        category: 'understanding',
        title: 'Build Multi-Stage Understanding',
        detail:
          'Read full mechanism notes carefully before starting quizzes so you perform strongly across Understanding, Applicative, and Hard Capability questions.',
        priority: 'medium',
      },
    ];
  }

  // 1. Clan Progression Target Tip
  if (progression.nextTier) {
    tips.push({
      id: 'tip_clan_goal',
      category: 'clan_goal',
      title: `Path to ${progression.nextTier} Clan (${progression.targetAccuracy}%+)`,
      detail: `Your current accuracy across ${studentAttempts.length} attempt(s) is ${avgAccuracy}% (${clanTier} Clan). Gain +${progression.pointsNeeded}% overall accuracy to promote into ${progression.nextTier} Clan.`,
      priority: progression.pointsNeeded <= 10 ? 'medium' : 'high',
    });
  } else {
    tips.push({
      id: 'tip_clan_star',
      category: 'clan_goal',
      title: 'Maintain Your STAR Clan Lead (90%+)',
      detail: `Excellent consistency at ${avgAccuracy}% across ${studentAttempts.length} attempt(s). Keep tackling Hard capability-stage questions and battle rooms to defend your STAR position.`,
      priority: 'positive',
    });
  }

  // 2. Understanding Skills (Bloom & Stage + Weak Topics)
  const allAnswers = studentAttempts.flatMap((a) => a.answers);
  const bloomBreakdown = computeBloomBreakdown(allAnswers).filter((b) => b.attempted > 0);
  const stageBreakdown = computeStageBreakdown(allAnswers).filter((s) => s.attempted > 0);
  const weakTopics = computeWeakTopics(allAnswers, 75);

  if (bloomBreakdown.length > 0) {
    const weakestBloom = [...bloomBreakdown].sort((a, b) => a.accuracy - b.accuracy)[0];
    const strongestBloom = [...bloomBreakdown].sort((a, b) => b.accuracy - a.accuracy)[0];
    if (weakestBloom.accuracy < 75) {
      const bloomActionMap: Record<string, string> = {
        Remember: 'review key definitions, classifications, and exact drug/reagent names before quizzes',
        Understand: 'trace why mechanisms happen step by step rather than memorizing isolated terms',
        Apply: 'practice clinical scenarios, posology calculations, and Match/Fill-in-the-blank drills',
        Analyze: 'compare contrasting pathways and cause-and-effect chains across chapters',
        Evaluate: 'focus on exceptions, contraindications, and pharmacopoeial edge cases',
      };
      tips.push({
        id: 'tip_bloom_weak',
        category: 'understanding',
        title: `Strengthen "${weakestBloom.bloomLevel}" Understanding (${weakestBloom.accuracy}%)`,
        detail: `Out of ${weakestBloom.attempted} ${weakestBloom.bloomLevel}-level questions, ${weakestBloom.correct} were right. To lift this skill, ${bloomActionMap[weakestBloom.bloomLevel] || 'revisit the underlying concepts'}.`,
        priority: weakestBloom.accuracy < 55 ? 'high' : 'medium',
      });
    } else if (strongestBloom) {
      tips.push({
        id: 'tip_bloom_strong',
        category: 'understanding',
        title: `Strong ${strongestBloom.bloomLevel} Mastery (${strongestBloom.accuracy}%)`,
        detail: `Your highest understanding skill is ${strongestBloom.bloomLevel} (${strongestBloom.correct}/${strongestBloom.attempted} correct). Next adaptive retakes will step up difficulty here.`,
        priority: 'positive',
      });
    }
  }

  if (weakTopics.length > 0) {
    tips.push({
      id: 'tip_weak_topics',
      category: 'understanding',
      title: `Priority Topics to Re-Read (${weakTopics.slice(0, 2).map((w) => w.topic).join(', ')})`,
      detail: `Topics below 75%: ${weakTopics
        .slice(0, 3)
        .map((w) => `${w.topic} (${w.accuracy}%)`)
        .join(' · ')}. Retake adaptive quizzes—missed areas stay at your current difficulty so you can master them with fresh questions.`,
      priority: 'high',
    });
  } else if (stageBreakdown.some((s) => s.stage === 'Capability' && s.accuracy < 70)) {
    const cap = stageBreakdown.find((s) => s.stage === 'Capability')!;
    tips.push({
      id: 'tip_stage_cap',
      category: 'understanding',
      title: `Capability Stage Edge Cases (${cap.accuracy}%)`,
      detail: `You handle foundational questions well, while Hard Capability items stand at ${cap.accuracy}%. Spend extra review time on clinical exceptions and synthesis questions.`,
      priority: 'medium',
    });
  }

  // 3. Quiz Activity Habits (Pacing, Volume, Focus, Trend)
  const totalQuestionsAnswered = allAnswers.length;
  const totalTimeSec = studentAttempts.reduce((s, a) => s + (a.timeTakenSec || 0), 0);
  const avgSecPerQ = totalQuestionsAnswered > 0 ? Math.round(totalTimeSec / totalQuestionsAnswered) : 0;

  if (avgSecPerQ > 0 && avgSecPerQ < 8 && avgAccuracy < 80) {
    tips.push({
      id: 'tip_activity_pace_fast',
      category: 'activity',
      title: `Slow Down Answer Pacing (${avgSecPerQ}s / question)`,
      detail: `Your average response pace is very quick (${avgSecPerQ}s per question) alongside ${avgAccuracy}% accuracy. Spend 15–25 seconds reading all options carefully to cut avoidable errors.`,
      priority: 'high',
    });
  } else if (avgSecPerQ > 65) {
    tips.push({
      id: 'tip_activity_pace_slow',
      category: 'activity',
      title: `Improve Time Fluency (${avgSecPerQ}s / question)`,
      detail: `You take ~${avgSecPerQ}s per question. Complete a 20-minute guided PDF reading pass before timed quizzes so recall becomes faster under exam timers.`,
      priority: 'medium',
    });
  }

  const flaggedTotal = studentAttempts.reduce(
    (s, a) => s + (a.activitySummary?.totalFlaggedEvents ?? 0),
    0
  );
  if (flaggedTotal > 0) {
    tips.push({
      id: 'tip_activity_focus',
      category: 'activity',
      title: `Keep Fullscreen Focus (${flaggedTotal} focus switch event${flaggedTotal === 1 ? '' : 's'})`,
      detail:
        'Tab switches or window exits were logged during your attempts. Staying inside Fullscreen Exam Mode builds uninterrupted concentration and cleaner faculty evaluations.',
      priority: 'medium',
    });
  }

  const sortedDesc = [...studentAttempts].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
  if (sortedDesc.length >= 2) {
    const latest = sortedDesc[0].accuracy;
    const prevAvg = Math.round(
      sortedDesc.slice(1).reduce((s, a) => s + a.accuracy, 0) / (sortedDesc.length - 1)
    );
    const delta = latest - prevAvg;
    if (delta >= 8) {
      tips.push({
        id: 'tip_activity_trend_up',
        category: 'activity',
        title: `Upward Momentum (+${delta}% on Latest Attempt)`,
        detail: `Across ${studentAttempts.length} played evaluations, your latest score (${latest}%) beat your earlier average (${prevAvg}%). Keep re-attempting with adaptive non-repeating sets!`,
        priority: 'positive',
      });
    } else if (delta <= -10) {
      tips.push({
        id: 'tip_activity_trend_down',
        category: 'activity',
        title: `Score Dip Alert (${delta}% vs Prior Average)`,
        detail: `Your latest accuracy (${latest}%) dipped below your prior average (${prevAvg}%). Revisit missed concepts before launching your next adaptive retake.`,
        priority: 'high',
      });
    }
  } else if (studentAttempts.length < 3) {
    tips.push({
      id: 'tip_activity_volume',
      category: 'activity',
      title: `Play More Adaptive Evaluations (${studentAttempts.length} played so far)`,
      detail:
        'Attempt at least 3–5 topic evaluations or assignments. Every retake serves non-repeating questions and dynamically calibrates difficulty per section.',
      priority: 'medium',
    });
  }

  return tips;
}

export interface AttemptPerformanceInsight {
  suggestedRating: FacultyReviewRating;
  summaryLine: string;
  guidanceLine: string;
}

export function buildAttemptPerformanceInsight(
  attempt: Attempt,
  totalPlayedByStudent: number,
  clanTier?: ClanTier
): AttemptPerformanceInsight {
  const acc = attempt.accuracy;
  const tier = clanTier ?? classifyClanTier(acc);
  const weakTopics = computeWeakTopics(attempt.answers, 70);
  const weakBlooms = computeBloomBreakdown(attempt.answers).filter((b) => b.attempted > 0 && b.accuracy < 65);
  const flagged = attempt.activitySummary?.totalFlaggedEvents ?? 0;

  let suggestedRating: FacultyReviewRating = 'Satisfactory';
  if (acc >= 90) suggestedRating = 'Outstanding';
  else if (acc >= 75) suggestedRating = 'Commendable';
  else if (acc >= 60) suggestedRating = 'Good';
  else if (acc >= 45) suggestedRating = 'Satisfactory';
  else suggestedRating = 'Needs Attention';

  const modeLabel =
    attempt.source === 'assignment'
      ? 'Assignment'
      : attempt.source === 'battle'
        ? 'Battle Room'
        : attempt.source === 'doc_topic'
          ? 'Topic Evaluation'
          : 'Quiz';

  const attemptNumLabel = attempt.attemptNumber ? `Attempt #${attempt.attemptNumber}` : 'Attempt';
  const summaryLine = `${attemptNumLabel} (${modeLabel}, ${totalPlayedByStudent} total played · ${tier} Clan): Scored ${attempt.score}/${attempt.maxScore} (${acc}%) in ${formatDurationCompact(attempt.timeTakenSec)}.`;

  const focusParts: string[] = [];
  if (weakTopics.length > 0) {
    focusParts.push(`revise ${weakTopics.slice(0, 2).map((w) => w.topic).join(' & ')}`);
  }
  if (weakBlooms.length > 0) {
    focusParts.push(`practice ${weakBlooms[0].bloomLevel}-level reasoning`);
  }
  if (flagged > 0) {
    focusParts.push(`maintain focus (${flagged} tab/focus alert${flagged > 1 ? 's' : ''})`);
  }

  const guidanceLine =
    focusParts.length > 0
      ? `Faculty Action Note: Next adaptive quiz will keep missed sections at matching difficulty while raising challenge on mastered sections — ${focusParts.join(', ')}.`
      : acc >= 90
        ? 'Faculty Action Note: Strong conceptual precision across tested Bloom levels; ready for higher-difficulty capability challenges.'
        : 'Faculty Action Note: Solid attempt; continue unlimited adaptive retakes to convert SPARK/RUNNERS accuracy into STAR Clan (90%+).';

  return {
    suggestedRating,
    summaryLine,
    guidanceLine,
  };
}

export function buildSuggestedFacultyReviewDraft(
  attempt: Attempt,
  totalPlayedByStudent: number,
  clanTier?: ClanTier
): { rating: FacultyReviewRating; comment: string } {
  const insight = buildAttemptPerformanceInsight(attempt, totalPlayedByStudent, clanTier);
  return {
    rating: insight.suggestedRating,
    comment: `${insight.summaryLine} ${insight.guidanceLine}`,
  };
}

export function stepUpDifficulty(diff: DifficultyLevel): DifficultyLevel {
  if (diff === 'Easy') return 'Medium';
  return 'Hard';
}

export function normalizeQuestionStemKey(text: string): string {
  return (text || '')
    .replace(/^\s*(?:\[(?:Clinical Evaluation|Mechanism Analysis|Applied Case|Concept Review)\s*·\s*Set\s*#\d+\]\s*)+/i, '')
    .replace(/^\s*(?:q(?:uestion)?\s*\d+[\).:\-\s]+|\d+[\).:\-\s]+)/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function collectExcludedQuestionPrompts(
  attempts: Attempt[],
  options: {
    quizId?: string;
    docId?: string;
    topicIds?: string[];
    topicTitles?: string[];
    extraQuestions?: QuizQuestion[];
    quizzes?: Quiz[];
  } = {}
): string[] {
  const seenMap = new Map<string, string>();
  const topicIdSet = new Set(options.topicIds || []);
  const topicTitleSet = new Set((options.topicTitles || []).map((t) => t.trim().toLowerCase()));
  const quizById = new Map<string, Quiz>();
  for (const qz of options.quizzes || []) {
    quizById.set(qz.id, qz);
  }

  const addPrompt = (raw: string | undefined) => {
    const trimmed = (raw || '').trim();
    if (trimmed.length < 6) return;
    const key = normalizeQuestionStemKey(trimmed);
    if (key && !seenMap.has(key)) {
      seenMap.set(key, trimmed);
    }
  };

  // Extra questions (e.g. current quiz being retaken) are added first so they are never truncated out
  for (const q of options.extraQuestions || []) {
    addPrompt(q.question);
  }

  // Sort most recent attempts first so recent prompts always survive truncation
  const sortedDesc = [...attempts].sort(
    (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)
  );

  for (const att of sortedDesc) {
    const matchesQuiz = options.quizId ? att.quizId === options.quizId : false;
    const matchesDoc = options.docId ? att.docId === options.docId : false;
    const matchesTopics =
      (topicIdSet.size > 0 && Boolean(att.topicIds?.some((id) => topicIdSet.has(id)))) ||
      (topicTitleSet.size > 0 &&
        (Boolean(att.topicTitles?.some((t) => topicTitleSet.has(t.trim().toLowerCase()))) ||
          att.answers.some((a) => topicTitleSet.has((a.topic || '').trim().toLowerCase()))));

    const noFilterGiven = !options.quizId && !options.docId && topicIdSet.size === 0 && topicTitleSet.size === 0;
    if (!noFilterGiven && !matchesQuiz && !matchesDoc && !matchesTopics) continue;

    for (const ans of att.answers) {
      addPrompt(ans.questionText);
    }
    const matchedQuiz = quizById.get(att.quizId);
    if (matchedQuiz) {
      for (const q of matchedQuiz.questions) {
        addPrompt(q.question);
      }
    }
  }

  return Array.from(seenMap.values()).slice(0, 120);
}

export interface TopicMasteryRecord {
  topic: string;
  acedCount: number;
  highestAcedDifficulty: DifficultyLevel | null;
  highestCorrectDifficulty: DifficultyLevel | null;
}

export function computeTopicMasteryHistory(
  previousAttempts: Attempt[]
): Map<string, TopicMasteryRecord> {
  const diffOrder: Record<DifficultyLevel, number> = { Easy: 1, Medium: 2, Hard: 3 };
  const history = new Map<string, TopicMasteryRecord>();

  const sortedAsc = [...previousAttempts].sort(
    (a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)
  );

  for (const att of sortedAsc) {
    if (!att.answers || att.answers.length === 0) continue;
    const perAttemptTopic = new Map<
      string,
      {
        topicLabel: string;
        total: number;
        correct: number;
        correctDiffs: DifficultyLevel[];
      }
    >();

    for (const ans of att.answers) {
      const label = (ans.topic || ans.chapter || att.params.topic || 'Core Concepts').trim();
      const key = label.toLowerCase();
      const bucket = perAttemptTopic.get(key) ?? {
        topicLabel: label,
        total: 0,
        correct: 0,
        correctDiffs: [],
      };
      bucket.total += 1;
      if (ans.correct) {
        bucket.correct += 1;
        bucket.correctDiffs.push(ans.difficulty || 'Medium');
      }
      perAttemptTopic.set(key, bucket);
    }

    for (const [key, bucket] of perAttemptTopic.entries()) {
      const existing = history.get(key) ?? {
        topic: bucket.topicLabel,
        acedCount: 0,
        highestAcedDifficulty: null,
        highestCorrectDifficulty: null,
      };
      const topicAcc = bucket.total > 0 ? (bucket.correct / bucket.total) * 100 : 0;
      const highestCorrectInAtt =
        bucket.correctDiffs.length > 0
          ? [...bucket.correctDiffs].sort((a, b) => diffOrder[b] - diffOrder[a])[0]
          : null;

      if (
        highestCorrectInAtt &&
        (!existing.highestCorrectDifficulty ||
          diffOrder[highestCorrectInAtt] > diffOrder[existing.highestCorrectDifficulty])
      ) {
        existing.highestCorrectDifficulty = highestCorrectInAtt;
      }

      // Topic is considered "aced" on this attempt when >= 80% (or all questions right)
      if (bucket.total > 0 && (bucket.correct === bucket.total || topicAcc >= 80)) {
        existing.acedCount += 1;
        const acedDiff = highestCorrectInAtt || 'Medium';
        if (
          !existing.highestAcedDifficulty ||
          diffOrder[acedDiff] > diffOrder[existing.highestAcedDifficulty]
        ) {
          existing.highestAcedDifficulty = acedDiff;
        }
      }
      history.set(key, existing);
    }
  }

  return history;
}

export function computeAdaptiveSectionTargets(
  previousAttempts: Attempt[],
  desiredTotalQuestions = 6
): AdaptiveSectionTarget[] {
  if (!previousAttempts || previousAttempts.length === 0) return [];

  const sortedDesc = [...previousAttempts].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
  const latest = sortedDesc[0];
  if (!latest || !latest.answers || latest.answers.length === 0) return [];

  const masteryHistory = computeTopicMasteryHistory(previousAttempts);
  const diffOrder: Record<DifficultyLevel, number> = { Easy: 1, Medium: 2, Hard: 3 };
  const bySection = new Map<
    string,
    {
      topic: string;
      wrongDiffs: DifficultyLevel[];
      correctDiffs: DifficultyLevel[];
      missedConcepts: string[];
    }
  >();

  for (const ans of latest.answers) {
    const sectionTopic = (ans.topic || ans.chapter || latest.params.topic || 'Core Concepts').trim();
    const bucket = bySection.get(sectionTopic) ?? {
      topic: sectionTopic,
      wrongDiffs: [],
      correctDiffs: [],
      missedConcepts: [],
    };
    if (ans.correct) {
      bucket.correctDiffs.push(ans.difficulty || 'Medium');
    } else {
      bucket.wrongDiffs.push(ans.difficulty || 'Medium');
      if (ans.questionText) {
        bucket.missedConcepts.push(ans.questionText.slice(0, 120));
      }
    }
    bySection.set(sectionTopic, bucket);
  }

  const rawTargets: AdaptiveSectionTarget[] = [];

  for (const [topic, bucket] of bySection.entries()) {
    const hist = masteryHistory.get(topic.trim().toLowerCase());
    const acedCount = hist?.acedCount ?? 0;

    if (bucket.wrongDiffs.length > 0) {
      // Keep SAME difficulty level for wrongly answered questions (non-repeating new questions)
      const sameDiff =
        bucket.wrongDiffs.sort((a, b) => diffOrder[a] - diffOrder[b])[
          Math.floor(bucket.wrongDiffs.length / 2)
        ] || 'Medium';
      rawTargets.push({
        topic,
        sectionLabel: `${topic} (Missed ${bucket.wrongDiffs.length})`,
        action: 'reinforce_same',
        previousDifficulty: sameDiff,
        targetDifficulty: sameDiff,
        questionCount: bucket.wrongDiffs.length,
        missedConcepts: bucket.missedConcepts.slice(0, 3),
        ...(acedCount > 0 ? { acedCount } : {}),
      });
    }

    if (bucket.correctDiffs.length > 0) {
      // Step up difficulty for sections answered correctly; accumulate mastery across prior aced attempts
      const latestHighestCorrect =
        [...bucket.correctDiffs].sort((a, b) => diffOrder[b] - diffOrder[a])[0] || 'Easy';
      let baselineDiff = latestHighestCorrect;
      if (
        hist?.highestAcedDifficulty &&
        diffOrder[hist.highestAcedDifficulty] > diffOrder[baselineDiff]
      ) {
        baselineDiff = hist.highestAcedDifficulty;
      }

      let targetDiff = stepUpDifficulty(baselineDiff);
      // If a topic was aced 2+ times before and still below Hard, guarantee escalation to Hard
      if (acedCount >= 2 && targetDiff !== 'Hard') {
        targetDiff = 'Hard';
      }

      const targetBloom =
        targetDiff === 'Hard'
          ? acedCount >= 2
            ? 'Evaluate'
            : 'Analyze'
          : targetDiff === 'Medium'
            ? 'Apply'
            : 'Understand';

      rawTargets.push({
        topic,
        sectionLabel:
          acedCount >= 2
            ? `${topic} (Aced ${acedCount}x — Escalated to ${targetDiff}/${targetBloom})`
            : `${topic} (Mastered ${bucket.correctDiffs.length})`,
        action: 'step_up',
        previousDifficulty: baselineDiff,
        targetDifficulty: targetDiff,
        questionCount: bucket.correctDiffs.length,
        acedCount,
        targetBloom,
      });
    }
  }

  // Also carry forward topics previously aced on earlier attempts even if absent from latest attempt
  for (const [topicLower, hist] of masteryHistory.entries()) {
    const alreadyCovered = Array.from(bySection.keys()).some(
      (k) => k.trim().toLowerCase() === topicLower
    );
    if (!alreadyCovered && hist.acedCount > 0) {
      const prevDiff = hist.highestAcedDifficulty || 'Easy';
      const targetDiff =
        hist.acedCount >= 2 ? 'Hard' : stepUpDifficulty(prevDiff);
      rawTargets.push({
        topic: hist.topic,
        sectionLabel: `${hist.topic} (Previously Aced ${hist.acedCount}x — ${prevDiff} -> ${targetDiff})`,
        action: 'step_up',
        previousDifficulty: prevDiff,
        targetDifficulty: targetDiff,
        questionCount: 1,
        acedCount: hist.acedCount,
        targetBloom: targetDiff === 'Hard' ? 'Evaluate' : 'Apply',
      });
    }
  }

  const totalRaw = rawTargets.reduce((s, t) => s + t.questionCount, 0);
  if (totalRaw === 0 || desiredTotalQuestions <= 0) return rawTargets;

  // Scale counts to match desiredTotalQuestions while keeping >= 1 per target when possible
  const scaled = rawTargets.map((t) => ({
    ...t,
    questionCount: Math.max(1, Math.round((t.questionCount / totalRaw) * desiredTotalQuestions)),
  }));

  let diff = scaled.reduce((s, t) => s + t.questionCount, 0) - desiredTotalQuestions;
  let guard = 0;
  while (diff !== 0 && guard < 20) {
    guard += 1;
    if (diff > 0) {
      const candidate = [...scaled].sort((a, b) => b.questionCount - a.questionCount)[0];
      if (!candidate || candidate.questionCount <= 1) break;
      candidate.questionCount -= 1;
      diff -= 1;
    } else {
      const candidate =
        scaled.find((t) => t.action === 'reinforce_same') || scaled[0];
      if (!candidate) break;
      candidate.questionCount += 1;
      diff += 1;
    }
  }

  return scaled;
}

export function dedupeNonRepeatingQuestions(
  generatedQuestions: QuizQuestion[],
  excludedPrompts: string[]
): QuizQuestion[] {
  const seen = new Set(excludedPrompts.map(normalizeQuestionStemKey).filter(Boolean));
  const out: QuizQuestion[] = [];
  for (const q of generatedQuestions) {
    const key = normalizeQuestionStemKey(q.question || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(q);
  }
  return out;
}

export function buildQuizFallbackSourceText(quiz: Quiz, studyDocs: StudyDoc[]): string {
  if (quiz.docId) {
    const matchedDoc = studyDocs.find((d) => d.id === quiz.docId);
    if (matchedDoc) {
      const built = buildTopicsSourceContent(matchedDoc, quiz.topicIds || []);
      if (built.combinedSourceText.trim().length > 80) {
        return built.combinedSourceText;
      }
      if (matchedDoc.fullSourceText && matchedDoc.fullSourceText.trim().length > 80) {
        return matchedDoc.fullSourceText;
      }
    }
  }

  const lines: string[] = [
    `Subject: ${quiz.params.subject}`,
    `Chapter: ${quiz.params.chapter}`,
    `Topic Focus: ${quiz.params.topic}`,
    'Core Concepts & Reference Notes:',
  ];

  for (const q of quiz.questions) {
    lines.push(`- Topic "${q.topic}" (${q.difficulty}, ${q.bloomLevel}): ${q.explanation}`);
    lines.push(`  Reference fact: ${q.question} -> ${q.correctAnswer}`);
  }

  return lines.join('\n');
}
