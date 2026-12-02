import type { Attempt, Batch, LeaderboardEntry, UserProfile } from '../types';

export interface LevelTier {
  level: number;
  minXp: number;
  title: string;
}

export const LEVEL_TIERS: LevelTier[] = [
  { level: 1, minXp: 0, title: 'Initiate' },
  { level: 2, minXp: 150, title: 'Apprentice' },
  { level: 3, minXp: 350, title: 'Practitioner' },
  { level: 4, minXp: 650, title: 'Contender' },
  { level: 5, minXp: 1050, title: 'Scholar' },
  { level: 6, minXp: 1550, title: 'Adept' },
  { level: 7, minXp: 2200, title: 'Master' },
  { level: 8, minXp: 3000, title: 'Grandmaster' },
  { level: 9, minXp: 4000, title: 'Virtuoso' },
  { level: 10, minXp: 5200, title: 'Apex Laureate' },
];

export interface LevelProgress {
  level: number;
  title: string;
  totalXp: number;
  currentLevelMinXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpRequiredForLevel: number;
  xpToNextLevel: number;
  progressPercent: number;
}

export interface StudentLevelingSummary {
  totalXp: number;
  quizXp: number;
  battleXp: number;
  quizAttemptsCount: number;
  avgAccuracy: number;
  highAccuracyCount: number;
  battlePlayed: number;
  battleWins: number;
  levelProgress: LevelProgress;
}

export function getLevelThresholdXp(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  const preset = LEVEL_TIERS.find((t) => t.level === safeLevel);
  if (preset) return preset.minXp;
  const baseTen = LEVEL_TIERS[LEVEL_TIERS.length - 1].minXp;
  return baseTen + (safeLevel - LEVEL_TIERS.length) * 1400;
}

export function getLevelTitle(level: number): string {
  const safeLevel = Math.max(1, Math.floor(level));
  if (safeLevel >= LEVEL_TIERS.length) {
    return LEVEL_TIERS[LEVEL_TIERS.length - 1].title;
  }
  return LEVEL_TIERS.find((t) => t.level === safeLevel)?.title ?? 'Initiate';
}

export function isBattleWinAttempt(
  attempt: Pick<Attempt, 'source' | 'battleWon' | 'battleRank' | 'battlePlayersCount' | 'score'>
): boolean {
  if (attempt.source !== 'battle') return false;
  if (attempt.battleWon === true) return true;
  if (attempt.battleWon === false) return false;
  return attempt.battleRank === 1 && (attempt.battlePlayersCount ?? 0) >= 2 && attempt.score > 0;
}

export function computeAttemptXpGain(
  attempt: Pick<
    Attempt,
    'accuracy' | 'answers' | 'source' | 'battleRank' | 'battlePlayersCount' | 'battleWon' | 'xpEarned' | 'score'
  >
): number {
  if (typeof attempt.xpEarned === 'number' && Number.isFinite(attempt.xpEarned) && attempt.xpEarned >= 0) {
    return Math.round(attempt.xpEarned);
  }

  const questionCount = Math.max(1, attempt.answers?.length ?? 0);
  const accuracy = Math.max(0, Math.min(100, Number(attempt.accuracy) || 0));

  const effortXp = Math.max(10, questionCount * 4);
  const performanceXp = Math.round((accuracy / 100) * Math.max(20, questionCount * 8));
  const masteryBonus = accuracy === 100 ? 50 : accuracy >= 90 ? 25 : accuracy >= 75 ? 10 : 0;

  let battleBonus = 0;
  if (attempt.source === 'battle') {
    battleBonus += 20;
    const playersCount = attempt.battlePlayersCount ?? 0;
    if (isBattleWinAttempt(attempt)) {
      battleBonus += 150;
    } else if (attempt.battleRank === 2 && playersCount >= 2) {
      battleBonus += 60;
    } else if (attempt.battleRank === 3 && playersCount >= 3) {
      battleBonus += 30;
    }
  }

  return Math.max(10, Math.min(5000, effortXp + performanceXp + masteryBonus + battleBonus));
}

export function computeLevelProgress(rawXp: number): LevelProgress {
  const totalXp = Math.max(0, Math.round(Number.isFinite(rawXp) ? rawXp : 0));

  let level = 1;
  while (totalXp >= getLevelThresholdXp(level + 1)) {
    level += 1;
  }

  const currentLevelMinXp = getLevelThresholdXp(level);
  const nextLevelXp = getLevelThresholdXp(level + 1);
  const xpRequiredForLevel = Math.max(1, nextLevelXp - currentLevelMinXp);
  const xpIntoLevel = Math.max(0, totalXp - currentLevelMinXp);
  const xpToNextLevel = Math.max(0, nextLevelXp - totalXp);
  const progressPercent = Math.max(0, Math.min(100, Math.round((xpIntoLevel / xpRequiredForLevel) * 100)));

  return {
    level,
    title: getLevelTitle(level),
    totalXp,
    currentLevelMinXp,
    nextLevelXp,
    xpIntoLevel,
    xpRequiredForLevel,
    xpToNextLevel,
    progressPercent,
  };
}

export function getAttemptLeaderboardGroupKey(
  attempt: Pick<Attempt, 'quizId' | 'quizTitle' | 'docId' | 'topicIds' | 'source' | 'params'>
): string {
  if (attempt.docId && attempt.topicIds && attempt.topicIds.length > 0) {
    return `doc:${attempt.docId}:topics:${[...attempt.topicIds].sort().join(',')}`;
  }
  const cleanTitle = (attempt.quizTitle || '')
    .replace(/\s*\(Adaptive Attempt #\d+\)$/i, '')
    .trim()
    .toLowerCase();
  if (cleanTitle) {
    return `${attempt.source || 'quiz'}:title:${cleanTitle}`;
  }
  return `quiz:${attempt.quizId}`;
}

export function computeStudentLevelingSummary(
  recordedXp: number,
  attempts: Attempt[],
  recordedBattleWins = 0
): StudentLevelingSummary {
  let battleXp = 0;
  let battlePlayed = 0;
  let battleWinsFromAttempts = 0;
  let highAccuracyCount = 0;

  const bestNonBattleByKey = new Map<
    string,
    { xpGain: number; accuracy: number }
  >();
  const battleAccuracies: number[] = [];

  for (const att of attempts) {
    const gain = computeAttemptXpGain(att);
    const acc = Math.max(0, Math.min(100, Number(att.accuracy) || 0));

    if (att.source === 'battle') {
      battlePlayed += 1;
      battleXp += gain;
      battleAccuracies.push(acc);
      if (acc >= 80) highAccuracyCount += 1;
      if (isBattleWinAttempt(att)) {
        battleWinsFromAttempts += 1;
      }
    } else {
      const key = getAttemptLeaderboardGroupKey(att);
      const existing = bestNonBattleByKey.get(key);
      if (
        !existing ||
        acc > existing.accuracy ||
        (acc === existing.accuracy && gain > existing.xpGain)
      ) {
        bestNonBattleByKey.set(key, { xpGain: gain, accuracy: acc });
      }
    }
  }

  let quizXp = 0;
  const bestQuizAccuracies: number[] = [];
  for (const best of bestNonBattleByKey.values()) {
    quizXp += best.xpGain;
    bestQuizAccuracies.push(best.accuracy);
    if (best.accuracy >= 80) highAccuracyCount += 1;
  }

  const quizAttemptsCount = bestNonBattleByKey.size;
  const allLeaderboardAccuracies = [...bestQuizAccuracies, ...battleAccuracies];
  const accuracySum = allLeaderboardAccuracies.reduce((s, v) => s + v, 0);

  const derivedXp = quizXp + battleXp;
  const totalXp = Math.max(Math.max(0, Math.round(recordedXp || 0)), derivedXp);
  const battleWins = Math.max(Math.max(0, Math.round(recordedBattleWins || 0)), battleWinsFromAttempts);
  const avgAccuracy =
    allLeaderboardAccuracies.length > 0
      ? Math.round(accuracySum / allLeaderboardAccuracies.length)
      : 0;

  return {
    totalXp,
    quizXp,
    battleXp,
    quizAttemptsCount,
    avgAccuracy,
    highAccuracyCount,
    battlePlayed,
    battleWins,
    levelProgress: computeLevelProgress(totalXp),
  };
}

export function computeUnlockedLevelBadges(
  existingBadges: string[],
  summary: StudentLevelingSummary,
  latestAttempt?: Pick<Attempt, 'accuracy'>
): string[] {
  const badges = [...existingBadges];
  const ensure = (label: string) => {
    if (!badges.includes(label)) badges.push(label);
  };

  if (latestAttempt && latestAttempt.accuracy === 100) ensure('Perfect Score');
  if (summary.battleWins >= 1) ensure('First Victory');
  if (summary.battleWins >= 3) ensure('Arena Champion');
  if (summary.levelProgress.level >= 5) ensure('Level 5 Scholar');
  if (summary.totalXp >= 1000) ensure('Scholar 1K');

  return badges;
}

export type GlobalLeaderboardScope = 'global' | 'batch';

export interface GlobalLeaderboardEntry {
  uid: string;
  rank: number;
  displayName: string;
  studentId?: string;
  avatarColor: string;
  instituteId: string;
  instituteCode: string;
  batchIds: string[];
  batchLabel: string;
  totalXp: number;
  quizXp: number;
  battleXp: number;
  quizCount: number;
  battlePlayed: number;
  battleWins: number;
  avgAccuracy: number;
  level: number;
  levelTitle: string;
  isCurrentUser: boolean;
}

export interface GlobalLeaderboardOptions {
  currentUserId?: string | null;
  currentUserBatchIds?: string[];
  batches?: Batch[];
  instituteCode?: string;
  remoteEntries?: LeaderboardEntry[];
  scope?: GlobalLeaderboardScope;
  searchQuery?: string;
}

export interface GlobalLeaderboardResult {
  entries: GlobalLeaderboardEntry[];
  allRankedEntries: GlobalLeaderboardEntry[];
  topThree: GlobalLeaderboardEntry[];
  currentUserEntry: GlobalLeaderboardEntry | null;
  totalRankedStudents: number;
  activePerformersCount: number;
}

export function buildLeaderboardRecordForUser(
  user: UserProfile,
  attempts: Attempt[],
  instituteCode = ''
): LeaderboardEntry {
  const userAttempts = attempts.filter((a) => a.userId === user.uid);
  const summary = computeStudentLevelingSummary(user.xp, userAttempts, user.battleWins ?? 0);
  const rawName = (user.displayName || user.fullName || 'Scholar').trim();
  const displayName = rawName.length >= 2 ? rawName.slice(0, 30) : 'Scholar';
  return {
    uid: user.uid,
    instituteId: user.instituteId,
    instituteCode: instituteCode || undefined,
    displayName,
    avatarColor: user.avatarColor || '#1E40AF',
    batchIds: (user.batchIds || []).slice(0, 30),
    totalXp: summary.totalXp,
    quizXp: summary.quizXp,
    battleXp: summary.battleXp,
    quizCount: summary.quizAttemptsCount,
    battlePlayed: summary.battlePlayed,
    battleWins: summary.battleWins,
    avgAccuracy: summary.avgAccuracy,
    level: summary.levelProgress.level,
    levelTitle: summary.levelProgress.title,
    isPublic: true,
    updatedAt: new Date().toISOString(),
  };
}

export function buildGlobalLeaderboard(
  users: UserProfile[],
  attempts: Attempt[],
  options: GlobalLeaderboardOptions = {}
): GlobalLeaderboardResult {
  const {
    currentUserId = null,
    currentUserBatchIds = [],
    batches = [],
    instituteCode = '',
    remoteEntries = [],
    scope = 'global',
    searchQuery = '',
  } = options;

  const attemptsByUser = new Map<string, Attempt[]>();
  for (const att of attempts) {
    const list = attemptsByUser.get(att.userId);
    if (list) {
      list.push(att);
    } else {
      attemptsByUser.set(att.userId, [att]);
    }
  }

  const batchNameById = new Map<string, string>();
  for (const b of batches) {
    batchNameById.set(b.id, b.name);
  }

  const mergedByUid = new Map<string, Omit<GlobalLeaderboardEntry, 'rank'>>();

  for (const u of users) {
    if (u.role !== 'student' || u.disabled) continue;
    const userAttempts = attemptsByUser.get(u.uid) ?? [];
    const summary = computeStudentLevelingSummary(u.xp, userAttempts, u.battleWins ?? 0);
    const displayName = (u.displayName || u.fullName || u.studentId || 'Scholar').trim();
    const batchLabel =
      (u.batchIds || [])
        .map((bid) => batchNameById.get(bid))
        .filter((name): name is string => Boolean(name))
        .join(', ') || '';

    mergedByUid.set(u.uid, {
      uid: u.uid,
      displayName,
      studentId: u.studentId,
      avatarColor: u.avatarColor || '#1E40AF',
      instituteId: u.instituteId,
      instituteCode,
      batchIds: u.batchIds || [],
      batchLabel,
      totalXp: summary.totalXp,
      quizXp: summary.quizXp,
      battleXp: summary.battleXp,
      quizCount: summary.quizAttemptsCount,
      battlePlayed: summary.battlePlayed,
      battleWins: summary.battleWins,
      avgAccuracy: summary.avgAccuracy,
      level: summary.levelProgress.level,
      levelTitle: summary.levelProgress.title,
      isCurrentUser: u.uid === currentUserId,
    });
  }

  for (const remote of remoteEntries) {
    if (!remote || !remote.uid || !remote.isPublic) continue;
    const existing = mergedByUid.get(remote.uid);
    if (existing) {
      if (remote.totalXp > existing.totalXp) {
        const lvl = computeLevelProgress(remote.totalXp);
        mergedByUid.set(remote.uid, {
          ...existing,
          displayName: remote.displayName || existing.displayName,
          avatarColor: remote.avatarColor || existing.avatarColor,
          totalXp: remote.totalXp,
          quizXp: Math.max(existing.quizXp, remote.quizXp || 0),
          battleXp: Math.max(existing.battleXp, remote.battleXp || 0),
          quizCount: Math.max(existing.quizCount, remote.quizCount || 0),
          battlePlayed: Math.max(existing.battlePlayed, remote.battlePlayed || 0),
          battleWins: Math.max(existing.battleWins, remote.battleWins || 0),
          avgAccuracy: remote.avgAccuracy ?? existing.avgAccuracy,
          level: lvl.level,
          levelTitle: lvl.title,
        });
      }
      continue;
    }

    const lvl = computeLevelProgress(remote.totalXp);
    const batchLabel =
      (remote.batchIds || [])
        .map((bid) => batchNameById.get(bid))
        .filter((name): name is string => Boolean(name))
        .join(', ') || '';

    mergedByUid.set(remote.uid, {
      uid: remote.uid,
      displayName: remote.displayName || 'Scholar',
      avatarColor: remote.avatarColor || '#1E40AF',
      instituteId: remote.instituteId,
      instituteCode: remote.instituteCode || '',
      batchIds: remote.batchIds || [],
      batchLabel,
      totalXp: Math.max(0, Math.round(remote.totalXp || 0)),
      quizXp: Math.max(0, Math.round(remote.quizXp || 0)),
      battleXp: Math.max(0, Math.round(remote.battleXp || 0)),
      quizCount: Math.max(0, Math.round(remote.quizCount || 0)),
      battlePlayed: Math.max(0, Math.round(remote.battlePlayed || 0)),
      battleWins: Math.max(0, Math.round(remote.battleWins || 0)),
      avgAccuracy: Math.max(0, Math.min(100, Math.round(remote.avgAccuracy || 0))),
      level: lvl.level,
      levelTitle: lvl.title,
      isCurrentUser: remote.uid === currentUserId,
    });
  }

  let pool = Array.from(mergedByUid.values());
  if (scope === 'batch' && currentUserBatchIds.length > 0) {
    const batchSet = new Set(currentUserBatchIds);
    pool = pool.filter(
      (entry) => entry.isCurrentUser || entry.batchIds.some((bid) => batchSet.has(bid))
    );
  }

  pool.sort((a, b) => {
    if (b.totalXp !== a.totalXp) return b.totalXp - a.totalXp;
    if (b.battleWins !== a.battleWins) return b.battleWins - a.battleWins;
    if (b.avgAccuracy !== a.avgAccuracy) return b.avgAccuracy - a.avgAccuracy;
    const bCount = b.quizCount + b.battlePlayed;
    const aCount = a.quizCount + a.battlePlayed;
    if (bCount !== aCount) return bCount - aCount;
    return a.displayName.localeCompare(b.displayName);
  });

  const allRankedEntries: GlobalLeaderboardEntry[] = pool.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  const currentUserEntry =
    (currentUserId ? allRankedEntries.find((e) => e.uid === currentUserId) : null) ?? null;

  const q = searchQuery.trim().toLowerCase();
  const entries = q
    ? allRankedEntries.filter(
        (e) =>
          e.displayName.toLowerCase().includes(q) ||
          (e.studentId && e.studentId.toLowerCase().includes(q)) ||
          (e.instituteCode && e.instituteCode.toLowerCase().includes(q)) ||
          e.levelTitle.toLowerCase().includes(q)
      )
    : allRankedEntries;

  const activePerformersCount = allRankedEntries.filter((e) => e.totalXp > 0).length;

  return {
    entries,
    allRankedEntries,
    topThree: allRankedEntries.slice(0, 3),
    currentUserEntry,
    totalRankedStudents: allRankedEntries.length,
    activePerformersCount,
  };
}

