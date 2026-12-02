import type {
  Assignment,
  Batch,
  LeaderboardEntry,
  Quiz,
  StudyDoc,
  UserProfile,
} from '../types';

export interface FastCacheSnapshot {
  version: 1;
  instituteId: string;
  updatedAt: string;
  users: UserProfile[];
  batches: Batch[];
  studyDocs: StudyDoc[];
  quizzes: Quiz[];
  assignments: Assignment[];
  leaderboardEntries: LeaderboardEntry[];
}

const CACHE_PREFIX = 'kvsr_fast_cache_v1_';

function sanitizeNonPiiUser(u: UserProfile): UserProfile {
  const {
    defaultPassword: _dp,
    passwordChanged: _pc,
    email: _em,
    phone: _ph,
    ...safe
  } = u;
  return safe;
}

export function getFastCacheKey(instituteId: string): string {
  return `${CACHE_PREFIX}${instituteId.trim() || 'default'}`;
}

export function saveFastCacheSnapshot(
  instituteId: string,
  payload: {
    users: UserProfile[];
    batches: Batch[];
    studyDocs: StudyDoc[];
    quizzes: Quiz[];
    assignments: Assignment[];
    leaderboardEntries: LeaderboardEntry[];
  },
  storage?: Pick<Storage, 'setItem'>
): boolean {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return false;

  try {
    const snapshot: FastCacheSnapshot = {
      version: 1,
      instituteId,
      updatedAt: new Date().toISOString(),
      users: payload.users.map(sanitizeNonPiiUser),
      batches: payload.batches,
      studyDocs: payload.studyDocs,
      quizzes: payload.quizzes,
      assignments: payload.assignments,
      leaderboardEntries: payload.leaderboardEntries,
    };
    targetStorage.setItem(getFastCacheKey(instituteId), JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function loadFastCacheSnapshot(
  instituteId: string,
  storage?: Pick<Storage, 'getItem'>
): FastCacheSnapshot | null {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return null;

  try {
    const raw = targetStorage.getItem(getFastCacheKey(instituteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FastCacheSnapshot>;
    if (!parsed || parsed.version !== 1 || parsed.instituteId !== instituteId) {
      return null;
    }
    return {
      version: 1,
      instituteId,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      users: Array.isArray(parsed.users) ? parsed.users : [],
      batches: Array.isArray(parsed.batches) ? parsed.batches : [],
      studyDocs: Array.isArray(parsed.studyDocs) ? parsed.studyDocs : [],
      quizzes: Array.isArray(parsed.quizzes) ? parsed.quizzes : [],
      assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
      leaderboardEntries: Array.isArray(parsed.leaderboardEntries)
        ? parsed.leaderboardEntries
        : [],
    };
  } catch {
    return null;
  }
}

export function clearFastCacheSnapshot(
  instituteId: string,
  storage?: Pick<Storage, 'removeItem'>
): void {
  const targetStorage =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!targetStorage) return;
  try {
    targetStorage.removeItem(getFastCacheKey(instituteId));
  } catch {
    // ignore storage errors
  }
}
