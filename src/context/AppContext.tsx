import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Query,
} from 'firebase/firestore';
import {
  auth,
  db,
  getSecondaryAppAndAuth,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../firebase';
import {
  createEmptyWorkspaceData,
  KVSR_INSTITUTE_DEFAULTS,
  type WorkspaceDataset,
} from '../data/seedData';
import {
  ALL_HAP_CHAPTER_NAMES,
  buildCanonicalHapSeedBundle,
  HAP_CHAPTER_SEEDS,
  HAP_SUBJECT_NAME,
} from '../data/hapCurriculum';
import type {
  Announcement,
  AppLanguage,
  Assignment,
  Attempt,
  AuditLog,
  Batch,
  BookmarkItem,
  FacultyReview,
  Flashcard,
  Institute,
  LeaderboardEntry,
  NotificationItem,
  QuestionBankItem,
  Quiz,
  QuizShare,
  StudyDoc,
  Submission,
  UserProfile,
} from '../types';
import {
  canChangeDisplayName,
  DEFAULT_STUDENT_PASSWORD,
  findNextUnusedStudentSeq,
  generateShareCode,
  generateStudentId,
  getLegacyKvsrDefaultPasswords,
  normalizeStudentIdInput,
  resolveRequestedStudentId,
  studentIdToSyntheticEmail,
} from '../utils/idGenerator';
import { parseStudentsCsv, type CsvStudentRow } from '../utils/csvAndExport';
import { clearFastCacheSnapshot, loadFastCacheSnapshot, saveFastCacheSnapshot } from '../utils/fastCache';
import {
  getWorkspaceAccessToken,
  readWorkspaceInParallel,
  setWorkspaceAccessToken,
  syncWorkspaceInParallel,
  WORKSPACE_SCOPES,
} from '../utils/googleSheetsFallback';
import {
  buildLeaderboardRecordForUser,
  computeAttemptXpGain,
  computeStudentLevelingSummary,
  computeUnlockedLevelBadges,
  isBattleWinAttempt,
} from '../utils/leveling';
import { buildStudyActivityMap, computeStreakInsights } from '../utils/streakCalendar';
import {
  csvRowsToCanonicalRoster,
  parseRosterFromPdfText,
  planRosterReconciliation,
  type CanonicalRosterEntry,
  type RosterReconciliationPlan,
} from '../utils/rosterVerify';
import {
  emailToStaffInviteId,
  formatTeacherDisplayName,
  isBootstrapAdminEmail,
  isPreauthorizedTeacherEmail,
  resolveGoogleStaffRoleChoice,
} from '../utils/staffAuth';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface StaffInviteDoc {
  id: string;
  email: string;
  fullName: string;
  instituteId: string;
  instituteAdminUid: string;
  batchIds: string[];
  createdBy: string;
  createdAt: string;
}

interface AppContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  authReady: boolean;
  currentUser: UserProfile | null;
  institute: Institute;
  users: UserProfile[];
  batches: Batch[];
  quizzes: Quiz[];
  attempts: Attempt[];
  assignments: Assignment[];
  submissions: Submission[];
  shares: QuizShare[];
  announcements: Announcement[];
  questionBank: QuestionBankItem[];
  flashcards: Flashcard[];
  auditLogs: AuditLog[];
  notifications: NotificationItem[];
  bookmarks: BookmarkItem[];
  studyDocs: StudyDoc[];
  leaderboardEntries: LeaderboardEntry[];
  staffInvites: StaffInviteDoc[];
  toasts: ToastMessage[];
  showTour: boolean;
  dismissTour: () => void;
  addToast: (type: ToastMessage['type'], text: string) => void;
  removeToast: (id: string) => void;
  // Auth actions
  loginWithGoogle: (expectedRole: 'admin' | 'teacher') => Promise<{ ok: boolean; error?: string }>;
  loginStudentWithPassword: (studentId: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginStaffWithEmail: (email: string, password: string, expectedRole: 'admin' | 'teacher') => Promise<{ ok: boolean; error?: string }>;
  sendStaffPasswordReset: (email: string) => Promise<{ ok: boolean; error?: string }>;
  registerInstitute: (payload: {
    instituteName: string;
    instituteCode: string;
    adminName: string;
    email: string;
    password: string;
    primaryColor: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  // Onboarding & Settings
  completeStudentOnboarding: (payload: {
    displayName: string;
    newPassword: string;
    avatarColor: string;
    preferredLanguage: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateStudentSettings: (payload: {
    displayName?: string;
    newPassword?: string;
    currentPassword?: string;
    avatarColor?: string;
    preferredLanguage?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  // Institute & Batch Admin tools
  createStudentAccount: (payload: {
    fullName: string;
    rollNo: string;
    batchId: string;
    studentId?: string;
    phone?: string;
    email?: string;
  }) => Promise<{ student?: UserProfile; error?: string }>;
  bulkCreateStudents: (
    rows: CsvStudentRow[],
    options?: { overrideUsers?: UserProfile[]; overrideBatches?: Batch[]; forceFirstLogin?: boolean }
  ) => Promise<{ created: UserProfile[]; skipped: number; blockedPersonalAuthIds: string[]; errors: string[] }>;
  syncKvsrRosterToDb: (pdfFile?: File) => Promise<{
    created: number;
    skipped: number;
    blockedPersonalAuthIds: string[];
    errors: string[];
  }>;
  clearAndResyncKvsrRosterToDb: (pdfFile?: File) => Promise<{
    cleared: number;
    created: number;
    skipped: number;
    blockedPersonalAuthIds: string[];
    errors: string[];
  }>;
  verifyKvsrRosterAgainstPdf: (pdfFile?: File) => Promise<{
    plan?: RosterReconciliationPlan;
    sourceLabel?: string;
    error?: string;
  }>;
  reconcileKvsrRosterWithPdf: (plan: RosterReconciliationPlan) => Promise<{
    added: number;
    updated: number;
    removed: number;
    blockedPersonalAuthIds: string[];
    errors: string[];
  }>;
  rosterSyncProgress: { active: boolean; current: number; total: number } | null;
  lastBlockedAuthAccounts: string[];
  clearLastBlockedAuthAccounts: () => void;
  resetStudentPassword: (studentUid: string) => Promise<string | null>;
  toggleStudentDisabled: (studentUid: string) => Promise<void>;
  moveStudentBatch: (studentUid: string, batchIds: string[]) => Promise<void>;
  deleteStudentAccount: (studentUid: string) => Promise<void>;
  createTeacherAccount: (payload: {
    fullName: string;
    email: string;
    password?: string;
    batchIds: string[];
  }) => Promise<{ teacher?: UserProfile; error?: string; warning?: string }>;
  createBatch: (payload: { name: string; subjects: string[]; chapters: string[]; teacherIds: string[] }) => Promise<Batch>;
  updateBatch: (batchId: string, patch: Partial<Batch>) => Promise<void>;
  updateInstituteSettings: (patch: Partial<Institute>) => Promise<void>;
  // Quizzes, Attempts, Shares, Flashcards, Bookmarks
  saveQuiz: (quiz: Quiz) => Promise<void>;
  recordAttempt: (attempt: Attempt) => Promise<void>;
  saveAttemptFacultyReview: (attemptId: string, review: FacultyReview) => Promise<void>;
  createQuizShare: (quiz: Quiz, visibility: QuizShare['visibility'], batchIds?: string[], studentIds?: string[]) => Promise<QuizShare>;
  recordShareAttempt: (shareId: string, scorePct: number) => Promise<void>;
  saveFlashcards: (cards: Flashcard[]) => Promise<void>;
  updateFlashcard: (cardId: string, patch: Partial<Flashcard>) => Promise<void>;
  toggleBookmark: (item: BookmarkItem) => Promise<void>;
  updateBookmarkNote: (id: string, note: string) => Promise<void>;
  // Assignments, Question Bank, Announcements, Notifications
  createAssignment: (assignment: Assignment) => Promise<void>;
  submitAssignment: (submission: Submission) => Promise<void>;
  updateSubmission: (submissionId: string, patch: Partial<Submission>) => Promise<void>;
  addQuestionToBank: (item: QuestionBankItem) => Promise<void>;
  createAnnouncement: (ann: Announcement) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  // Teacher-uploaded Study Docs & Topic Library
  saveStudyDoc: (studyDoc: StudyDoc) => Promise<void>;
  updateStudyDoc: (docId: string, patch: Partial<StudyDoc>) => Promise<void>;
  deleteStudyDoc: (docId: string) => Promise<void>;
  syncCurriculumToDb: (forceUpdate?: boolean) => Promise<{
    syncedDocs: number;
    syncedQuizzes: number;
    syncedAssignments: number;
  }>;
  // Parallel Google Docs & Google Sheets Workspace Sync
  hasWorkspaceToken: boolean;
  autoWorkspaceMirror: boolean;
  setAutoWorkspaceMirror: (enabled: boolean) => void;
  connectGoogleWorkspaceToken: () => Promise<{ ok: boolean; error?: string }>;
  syncWorkspaceParallelNow: () => Promise<{ sheetsOk: boolean; docsOk: boolean; error?: string }>;
  hydrateWorkspaceParallelNow: () => Promise<{
    ok: boolean;
    fromSheets: boolean;
    fromDocs: boolean;
    error?: string;
  }>;
}

export const KVSR_ROSTER_CSV_URL = '/assets/aistudio/KVSR-student-credentials_3113ac7a.csv';
export const KVSR_ROSTER_PDF_URL = '/assets/aistudio/KVSR-student-names-and-ids_c8de3067.pdf';

const THEME_STORAGE_KEY = 'kvsr_happy_learn_theme';
const MAIN_INSTITUTE_ID = KVSR_INSTITUTE_DEFAULTS.id;

const AppContext = createContext<AppContextValue | null>(null);

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function stripUserPii(user: UserProfile): Record<string, unknown> {
  const {
    defaultPassword: _dp,
    passwordChanged: _pc,
    email: _em,
    phone: _ph,
    ...publicFields
  } = user;
  return stripUndefinedDeep(publicFields);
}

function getNextStudentSequence(users: UserProfile[]): number {
  let maxSeq = 0;
  for (const u of users) {
    if (u.role !== 'student' || !u.studentId) continue;
    const match = /-(\d+)$/.exec(u.studentId.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) {
        maxSeq = n;
      }
    }
  }
  return Math.max(maxSeq, users.filter((u) => u.role === 'student').length) + 1;
}

function formatAuthError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is disabled in Firebase Console. Enable it under Authentication -> Sign-in method, or sign in with Google.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'Invalid credentials. Verify your ID/email and password.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this ID or email already exists.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return 'This domain is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Firebase Auth rate-limited rapid requests; wait a moment and retry.';
  }
  return raw.includes('auth/') ? fallback : raw || fallback;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableAuthError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('auth/too-many-requests') ||
    raw.includes('auth/network-request-failed') ||
    raw.includes('auth/internal-error')
  );
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });

  const [language, setLanguage] = useState<AppLanguage>('en');
  const [authReady, setAuthReady] = useState(false);
  const [data, setData] = useState<WorkspaceDataset>(() => createEmptyWorkspaceData());
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [showTour, setShowTour] = useState(false);
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [staffInvites, setStaffInvites] = useState<StaffInviteDoc[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [rosterSyncProgress, setRosterSyncProgress] = useState<{
    active: boolean;
    current: number;
    total: number;
  } | null>(null);
  const [lastBlockedAuthAccounts, setLastBlockedAuthAccounts] = useState<string[]>([]);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);
  const [autoWorkspaceMirror, setAutoWorkspaceMirror] = useState(false);

  const bootstrappingUidRef = useRef<string | null>(null);
  const lastSignInPasswordRef = useRef<string>('');
  const autoRosterSyncAttemptedRef = useRef<string | null>(null);
  const leaderboardInitUidRef = useRef<string | null>(null);
  const firestoreUsersLoadedRef = useRef(false);
  const [firestoreUsersReady, setFirestoreUsersReady] = useState(false);
  const sheetsFallbackAttemptedRef = useRef<string | null>(null);
  const lastSheetsSyncAtRef = useRef(0);

  // Apply Tailwind dark class cleanly on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Cache quizzes locally for offline PWA reading fallback
  useEffect(() => {
    if (data.quizzes.length === 0) return;
    try {
      localStorage.setItem('kvsr_happy_learn_offline_quizzes', JSON.stringify(data.quizzes));
    } catch {
      // ignore
    }
  }, [data.quizzes]);

  const addToast = (type: ToastMessage['type'], text: string) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  };

  const removeToast = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));
  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const loadAuthenticatedProfile = async (fbUser: FirebaseUser): Promise<{ profile: UserProfile | null; institute: Institute | null }> => {
    const userRef = doc(db, 'users', fbUser.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      return { profile: null, institute: null };
    }
    const rawProfile = snap.data() as UserProfile;
    const authEmail = fbUser.email && !fbUser.email.endsWith('@student.gyanmetric.local') ? fbUser.email.toLowerCase() : undefined;
    const profile: UserProfile = authEmail && !rawProfile.email ? { ...rawProfile, email: authEmail } : rawProfile;
    let inst: Institute | null = null;
    try {
      const instSnap = await getDoc(doc(db, 'institutes', profile.instituteId));
      if (instSnap.exists()) {
        inst = instSnap.data() as Institute;
      }
    } catch {
      // Keep default institute state if temporarily unreadable
    }
    return { profile, institute: inst };
  };

  // Test Firebase connectivity & listen to Firebase Auth session
  useEffect(() => {
    testConnection().catch(() => {});
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setWorkspaceAccessToken(null);
        setHasWorkspaceToken(false);
        setAutoWorkspaceMirror(false);
        firestoreUsersLoadedRef.current = false;
        setFirestoreUsersReady(false);
        sheetsFallbackAttemptedRef.current = null;
        setCurrentUserId(null);
        setData(createEmptyWorkspaceData());
        setLeaderboardEntries([]);
        setStaffInvites([]);
        setAuthReady(true);
        return;
      }

      if (bootstrappingUidRef.current === fbUser.uid) {
        return;
      }

      try {
        const { profile, institute: loadedInst } = await loadAuthenticatedProfile(fbUser);
        if (profile) {
          if (profile.disabled) {
            await signOut(auth).catch(() => {});
            setCurrentUserId(null);
            setData(createEmptyWorkspaceData());
            addToast('error', 'This account has been disabled by your college admin.');
            return;
          }
          if (profile.preferredLanguage === 'hi') setLanguage('hi');
          setData((prev) => ({
            ...prev,
            institute: loadedInst ?? prev.institute,
            users: prev.users.some((u) => u.uid === profile.uid)
              ? prev.users.map((u) => (u.uid === profile.uid ? profile : u))
              : [...prev.users, profile],
          }));
          setCurrentUserId(profile.uid);
        }
      } catch (err) {
        console.warn('Firebase profile lookup warning:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const currentUserRecord = useMemo(
    () => data.users.find((u) => u.uid === currentUserId) ?? null,
    [data.users, currentUserId]
  );

  // Derive live XP, Battle Wins, Streak, and Badges from persisted Firestore attempts
  const effectiveUsers = useMemo(() => {
    return data.users.map((u) => {
      if (u.role !== 'student') return u;
      const userAttempts = data.attempts.filter((a) => a.userId === u.uid);
      if (userAttempts.length === 0) return u;
      const totalXp = userAttempts.reduce((sum, a) => sum + computeAttemptXpGain(a), 0);
      const battleWins = userAttempts.filter((a) => isBattleWinAttempt(a)).length;
      const activityMap = buildStudyActivityMap(userAttempts, data.flashcards, u.uid);
      const streakInsights = computeStreakInsights(activityMap, 0);
      const summary = computeStudentLevelingSummary(totalXp, userAttempts, battleWins);
      let badges = Array.isArray(u.badges) ? u.badges : [];
      for (const att of userAttempts) {
        badges = computeUnlockedLevelBadges(badges, summary, att);
      }
      return {
        ...u,
        xp: summary.totalXp,
        battleWins: summary.battleWins,
        streak: streakInsights.currentStreak,
        badges,
      };
    });
  }, [data.users, data.attempts, data.flashcards]);

  const currentUser = useMemo(
    () => effectiveUsers.find((u) => u.uid === currentUserId) ?? null,
    [effectiveUsers, currentUserId]
  );

  // Attach real-time Firestore listeners once signed-in profile is resolved
  useEffect(() => {
    if (!currentUserRecord) return;
    const me = currentUserRecord;
    const unsubs: Array<() => void> = [];

    // 1. Instant local fast-cache hydration (<5ms) so Roster, Batches, Study Topics, Quizzes & Leaderboard load immediately
    const cacheScopeId = `${me.instituteId}_${me.uid}`;
    const cached = loadFastCacheSnapshot(cacheScopeId);
    if (cached) {
      setData((prev) => {
        const nextUsers = (() => {
          if (prev.users.length > 1 || cached.users.length === 0) return prev.users;
          const map = new Map<string, UserProfile>();
          for (const u of prev.users) map.set(u.uid, u);
          for (const u of cached.users) {
            if (me.role === 'admin' || u.uid === me.uid || (me.role === 'teacher' && (u.teacherIds || []).includes(me.uid))) {
              if (!map.has(u.uid)) map.set(u.uid, u);
            }
          }
          return Array.from(map.values());
        })();
        const nextBatches =
          prev.batches.length > 0
            ? prev.batches
            : cached.batches.filter(
                (b) =>
                  me.role === 'admin' ||
                  (me.role === 'teacher' && b.teacherIds.includes(me.uid)) ||
                  (me.role === 'student' && (b.studentIds || []).includes(me.uid))
              );
        const nextStudyDocs =
          prev.studyDocs.length > 0
            ? prev.studyDocs
            : cached.studyDocs.filter(
                (d) => me.role === 'admin' || d.published || d.uploadedBy === me.uid
              );
        const nextQuizzes =
          prev.quizzes.length > 0
            ? prev.quizzes
            : cached.quizzes.filter(
                (q) =>
                  me.role === 'admin' ||
                  q.ownerId === me.uid ||
                  q.visibility === 'public_link' ||
                  (q.allowedStudentIds || []).includes(me.uid) ||
                  (q.teacherIds || []).includes(me.uid)
              );
        const nextAssignments =
          prev.assignments.length > 0
            ? prev.assignments
            : cached.assignments.filter(
                (a) =>
                  me.role === 'admin' ||
                  a.createdBy === me.uid ||
                  (a.teacherIds || []).includes(me.uid) ||
                  (a.targetStudentIds || []).includes(me.uid)
              );
        return {
          ...prev,
          users: nextUsers,
          batches: nextBatches,
          studyDocs: nextStudyDocs,
          quizzes: nextQuizzes,
          assignments: nextAssignments,
        };
      });
      if (cached.leaderboardEntries.length > 0) {
        setLeaderboardEntries((prev) => (prev.length > 0 ? prev : cached.leaderboardEntries));
      }
    }

    const triggerEmergencyWorkspaceFallback = () => {
      const token = getWorkspaceAccessToken();
      if (!token || sheetsFallbackAttemptedRef.current === me.uid) return;
      sheetsFallbackAttemptedRef.current = me.uid;
      readWorkspaceInParallel(token, me.instituteId, me.instituteAdminUid)
        .then(({ data: recovered }) => {
          if (!recovered) return;
          setData((prev) => {
            const mergedUsers =
              prev.users.length > 1 || recovered.users.length === 0
                ? prev.users
                : [
                    me,
                    ...recovered.users.filter((u) => u.uid !== me.uid),
                  ];
            return {
              ...prev,
              users: mergedUsers,
              batches: prev.batches.length > 0 ? prev.batches : recovered.batches,
              studyDocs: prev.studyDocs.length > 0 ? prev.studyDocs : recovered.studyDocs,
              quizzes: prev.quizzes.length > 0 ? prev.quizzes : recovered.quizzes,
              assignments: prev.assignments.length > 0 ? prev.assignments : recovered.assignments,
            };
          });
          if (recovered.leaderboardEntries.length > 0) {
            setLeaderboardEntries((prev) =>
              prev.length > 0 ? prev : recovered.leaderboardEntries
            );
          }
        })
        .catch(() => {});
    };

    // Proactive read-only parallel fetch from Google Docs + Google Sheets when token is ready
    if (getWorkspaceAccessToken() && (me.role === 'admin' || me.role === 'teacher')) {
      triggerEmergencyWorkspaceFallback();
    }

    const listenCollection = <T,>(
      colName: string,
      qFilter: Query,
      updater: (items: T[]) => void
    ) => {
      const unsub = onSnapshot(
        qFilter,
        (snap) => {
          updater(snap.docs.map((d) => d.data() as T));
        },
        (err) => {
          console.error(`Firestore listener error on ${colName}:`, err);
          triggerEmergencyWorkspaceFallback();
          try {
            handleFirestoreError(err, OperationType.LIST, colName);
          } catch {
            // logged cleanly
          }
        }
      );
      unsubs.push(unsub);
    };

    const listenMergedCollection = <T extends { id: string }>(
      colName: string,
      queries: Array<{ key: string; q: Query }>,
      applyMerged: (items: T[]) => void
    ) => {
      const buckets = new Map<string, T[]>();
      const emit = () => {
        const mergedMap = new Map<string, T>();
        for (const list of buckets.values()) {
          for (const item of list) {
            mergedMap.set(item.id, item);
          }
        }
        applyMerged(Array.from(mergedMap.values()));
      };
      for (const entry of queries) {
        const unsub = onSnapshot(
          entry.q,
          (snap) => {
            buckets.set(entry.key, snap.docs.map((d) => d.data() as T));
            emit();
          },
          (err) => {
            console.error(`Firestore listener error on ${colName} (${entry.key}):`, err);
            triggerEmergencyWorkspaceFallback();
            try {
              handleFirestoreError(err, OperationType.LIST, colName);
            } catch {
              // logged cleanly
            }
          }
        );
        unsubs.push(unsub);
      }
    };

    // Institute settings live listener
    unsubs.push(
      onSnapshot(
        doc(db, 'institutes', me.instituteId),
        (snap) => {
          if (snap.exists()) {
            const inst = snap.data() as Institute;
            setData((p) => ({ ...p, institute: inst }));
          }
        },
        (err) => {
          console.error('Firestore institute listener error:', err);
          triggerEmergencyWorkspaceFallback();
        }
      )
    );

    if (me.role === 'admin') {
      const adminScopeUid = me.instituteAdminUid || me.uid;
      const isBootstrap = isBootstrapAdminEmail(me.email);
      listenCollection<UserProfile>(
        'users',
        isBootstrap
          ? query(collection(db, 'users'), where('instituteId', '==', me.instituteId))
          : query(collection(db, 'users'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => {
          firestoreUsersLoadedRef.current = true;
          setFirestoreUsersReady(true);
          setData((p) => {
            const prevEmailByUid = new Map<string, string>();
            for (const existingUser of p.users) {
              if (existingUser.email) prevEmailByUid.set(existingUser.uid, existingUser.email);
            }
            const nextUsers = items.map((u) =>
              !u.email && prevEmailByUid.has(u.uid) ? { ...u, email: prevEmailByUid.get(u.uid) } : u
            );
            return { ...p, users: nextUsers };
          });
          // Hydrate teacher email addresses from /private/pii so Admin Faculty Directory shows live Google emails
          const missingTeacherEmails = items.filter((u) => u.role === 'teacher' && !u.email).slice(0, 20);
          if (missingTeacherEmails.length > 0) {
            Promise.all(
              missingTeacherEmails.map(async (t) => {
                try {
                  const piiSnap = await getDoc(doc(db, 'users', t.uid, 'private', 'pii'));
                  const email = piiSnap.exists() ? (piiSnap.data() as { email?: string }).email : undefined;
                  return email ? { uid: t.uid, email } : null;
                } catch {
                  return null;
                }
              })
            )
              .then((resolved) => {
                const emailMap = new Map<string, string>();
                for (const item of resolved) {
                  if (item?.email) emailMap.set(item.uid, item.email);
                }
                if (emailMap.size === 0) return;
                setData((p) => ({
                  ...p,
                  users: p.users.map((u) => (emailMap.has(u.uid) ? { ...u, email: emailMap.get(u.uid) } : u)),
                }));
              })
              .catch(() => {});
          }
        }
      );
      listenCollection<StaffInviteDoc>(
        'staffInvites',
        query(collection(db, 'staffInvites'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setStaffInvites(items)
      );
      listenCollection<Batch>(
        'batches',
        query(collection(db, 'batches'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, batches: items }))
      );
      listenCollection<Quiz>(
        'quizzes',
        query(collection(db, 'quizzes'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, quizzes: items }))
      );
      listenCollection<Attempt>(
        'attempts',
        query(collection(db, 'attempts'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, attempts: items }))
      );
      listenCollection<Assignment>(
        'assignments',
        query(collection(db, 'assignments'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, assignments: items }))
      );
      listenCollection<Submission>(
        'submissions',
        query(collection(db, 'submissions'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, submissions: items }))
      );
      listenCollection<Announcement>(
        'announcements',
        query(collection(db, 'announcements'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, announcements: items }))
      );
      listenCollection<QuestionBankItem>(
        'questionBank',
        query(collection(db, 'questionBank'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, questionBank: items }))
      );
      listenCollection<StudyDoc>(
        'studyDocs',
        query(collection(db, 'studyDocs'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, studyDocs: items }))
      );
      listenCollection<AuditLog>(
        'auditLogs',
        query(collection(db, 'auditLogs'), where('instituteAdminUid', '==', adminScopeUid)),
        (items) => setData((p) => ({ ...p, auditLogs: items }))
      );
      listenCollection<NotificationItem>(
        'notifications',
        query(collection(db, 'notifications'), where('userId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, notifications: items }))
      );
    } else if (me.role === 'teacher') {
      const userBuckets = new Map<string, UserProfile[]>();
      const emitTeacherUsers = () => {
        setData((p) => {
          const map = new Map<string, UserProfile>();
          const selfFromState = p.users.find((u) => u.uid === me.uid) ?? me;
          map.set(selfFromState.uid, selfFromState);
          for (const list of userBuckets.values()) {
            for (const u of list) {
              const prevU = map.get(u.uid);
              map.set(u.uid, prevU?.email && !u.email ? { ...u, email: prevU.email } : u);
            }
          }
          return { ...p, users: Array.from(map.values()) };
        });
      };

      unsubs.push(
        onSnapshot(doc(db, 'users', me.uid), (snap) => {
          if (snap.exists()) {
            const selfProfile = snap.data() as UserProfile;
            userBuckets.set('self', [
              me.email && !selfProfile.email ? { ...selfProfile, email: me.email } : selfProfile,
            ]);
            emitTeacherUsers();
          }
        })
      );
      for (const entry of [
        { key: 'assigned', q: query(collection(db, 'users'), where('teacherIds', 'array-contains', me.uid)) },
        { key: 'inst_students', q: query(collection(db, 'users'), where('instituteId', '==', me.instituteId), where('role', '==', 'student')) },
        { key: 'inst_teachers', q: query(collection(db, 'users'), where('instituteId', '==', me.instituteId), where('role', '==', 'teacher')) },
      ]) {
        unsubs.push(
          onSnapshot(
            entry.q,
            (snap) => {
              userBuckets.set(entry.key, snap.docs.map((d) => d.data() as UserProfile));
              firestoreUsersLoadedRef.current = true;
              setFirestoreUsersReady(true);
              emitTeacherUsers();
            },
            (err) => {
              console.error(`Firestore listener error on users (${entry.key}):`, err);
            }
          )
        );
      }

      listenMergedCollection<Batch>(
        'batches',
        [
          { key: 'assigned', q: query(collection(db, 'batches'), where('teacherIds', 'array-contains', me.uid)) },
          { key: 'institute', q: query(collection(db, 'batches'), where('instituteId', '==', me.instituteId)) },
        ],
        (items) => setData((p) => ({ ...p, batches: items }))
      );
      listenMergedCollection<Quiz>(
        'quizzes',
        [
          { key: 'owner', q: query(collection(db, 'quizzes'), where('ownerId', '==', me.uid)) },
          { key: 'teacher', q: query(collection(db, 'quizzes'), where('teacherIds', 'array-contains', me.uid)) },
          { key: 'public', q: query(collection(db, 'quizzes'), where('instituteId', '==', me.instituteId), where('visibility', '==', 'public_link')) },
        ],
        (items) => setData((p) => ({ ...p, quizzes: items }))
      );
      listenMergedCollection<Attempt>(
        'attempts',
        [
          { key: 'teacher', q: query(collection(db, 'attempts'), where('teacherIds', 'array-contains', me.uid)) },
          { key: 'institute', q: query(collection(db, 'attempts'), where('instituteId', '==', me.instituteId)) },
        ],
        (items) => setData((p) => ({ ...p, attempts: items }))
      );
      listenMergedCollection<Assignment>(
        'assignments',
        [
          { key: 'creator', q: query(collection(db, 'assignments'), where('createdBy', '==', me.uid)) },
          { key: 'teacher', q: query(collection(db, 'assignments'), where('teacherIds', 'array-contains', me.uid)) },
          { key: 'institute', q: query(collection(db, 'assignments'), where('instituteId', '==', me.instituteId)) },
        ],
        (items) => setData((p) => ({ ...p, assignments: items }))
      );
      listenMergedCollection<Submission>(
        'submissions',
        [
          { key: 'teacher', q: query(collection(db, 'submissions'), where('teacherIds', 'array-contains', me.uid)) },
          { key: 'institute', q: query(collection(db, 'submissions'), where('instituteId', '==', me.instituteId)) },
        ],
        (items) => setData((p) => ({ ...p, submissions: items }))
      );
      listenMergedCollection<Announcement>(
        'announcements',
        [
          { key: 'author', q: query(collection(db, 'announcements'), where('authorId', '==', me.uid)) },
          { key: 'teacher', q: query(collection(db, 'announcements'), where('teacherIds', 'array-contains', me.uid)) },
        ],
        (items) => setData((p) => ({ ...p, announcements: items }))
      );
      listenCollection<QuestionBankItem>(
        'questionBank',
        query(collection(db, 'questionBank'), where('authorId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, questionBank: items }))
      );
      listenMergedCollection<StudyDoc>(
        'studyDocs',
        [
          { key: 'uploader', q: query(collection(db, 'studyDocs'), where('uploadedBy', '==', me.uid)) },
          { key: 'teacher', q: query(collection(db, 'studyDocs'), where('teacherIds', 'array-contains', me.uid)) },
          { key: 'published', q: query(collection(db, 'studyDocs'), where('instituteId', '==', me.instituteId), where('published', '==', true)) },
        ],
        (items) => setData((p) => ({ ...p, studyDocs: items }))
      );
      listenCollection<NotificationItem>(
        'notifications',
        query(collection(db, 'notifications'), where('userId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, notifications: items }))
      );
    } else if (me.role === 'student') {
      unsubs.push(
        onSnapshot(doc(db, 'users', me.uid), (snap) => {
          if (snap.exists()) {
            const selfProfile = snap.data() as UserProfile;
            setData((p) => ({
              ...p,
              users: p.users.some((u) => u.uid === selfProfile.uid)
                ? p.users.map((u) => (u.uid === selfProfile.uid ? selfProfile : u))
                : [selfProfile],
            }));
          }
        })
      );
      listenCollection<Batch>(
        'batches',
        query(collection(db, 'batches'), where('studentIds', 'array-contains', me.uid)),
        (items) => setData((p) => ({ ...p, batches: items }))
      );
      listenMergedCollection<Quiz>(
        'quizzes',
        [
          { key: 'owner', q: query(collection(db, 'quizzes'), where('ownerId', '==', me.uid)) },
          { key: 'assigned', q: query(collection(db, 'quizzes'), where('allowedStudentIds', 'array-contains', me.uid)) },
          { key: 'public', q: query(collection(db, 'quizzes'), where('instituteId', '==', me.instituteId), where('visibility', '==', 'public_link')) },
        ],
        (items) => setData((p) => ({ ...p, quizzes: items }))
      );
      listenCollection<Attempt>(
        'attempts',
        query(collection(db, 'attempts'), where('userId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, attempts: items }))
      );
      listenCollection<Assignment>(
        'assignments',
        query(collection(db, 'assignments'), where('targetStudentIds', 'array-contains', me.uid)),
        (items) => setData((p) => ({ ...p, assignments: items }))
      );
      listenCollection<Submission>(
        'submissions',
        query(collection(db, 'submissions'), where('userId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, submissions: items }))
      );
      listenCollection<Announcement>(
        'announcements',
        query(collection(db, 'announcements'), where('targetStudentIds', 'array-contains', me.uid)),
        (items) => setData((p) => ({ ...p, announcements: items }))
      );
      listenCollection<StudyDoc>(
        'studyDocs',
        query(collection(db, 'studyDocs'), where('instituteId', '==', me.instituteId), where('published', '==', true)),
        (items) => setData((p) => ({ ...p, studyDocs: items }))
      );
      listenCollection<NotificationItem>(
        'notifications',
        query(collection(db, 'notifications'), where('userId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, notifications: items }))
      );
    }

    // Public global leaderboard standings (non-PII) visible to all signed-in users
    listenCollection<LeaderboardEntry>(
      'leaderboard',
      query(collection(db, 'leaderboard'), where('isPublic', '==', true)),
      (items) => setLeaderboardEntries(items)
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [currentUserRecord?.uid, currentUserRecord?.role, currentUserRecord?.instituteId]);

  const autoHapSyncAttemptedRef = useRef<string | null>(null);

  const appendAuditLog = async (action: string, summary: string, targetId?: string) => {
    if (!currentUserRecord) return;
    const log: AuditLog = stripUndefinedDeep({
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid || currentUserRecord.instituteAdminUid,
      actorId: currentUserRecord.uid,
      actorName: (currentUserRecord.displayName || currentUserRecord.fullName).slice(0, 80),
      action,
      targetId,
      summary: summary.slice(0, 400),
      createdAt: new Date().toISOString(),
    });
    setData((prev) => ({ ...prev, auditLogs: [log, ...prev.auditLogs] }));
    if (currentUserRecord.role === 'admin' || currentUserRecord.role === 'teacher') {
      try {
        await setDoc(doc(db, 'auditLogs', log.id), log);
      } catch (err) {
        console.warn('Audit log write failed:', err);
      }
    }
  };

  const persistNotifications = async (notifs: NotificationItem[]) => {
    if (notifs.length === 0) return;
    await Promise.all(
      notifs.map((n) =>
        setDoc(doc(db, 'notifications', n.id), stripUndefinedDeep(n)).catch((err) => {
          console.warn(`Notification write failed (${n.id}):`, err);
        })
      )
    );
  };

  const resolveBatchTargets = (batchIds: string[]) => {
    const targetBatches = data.batches.filter((b) => batchIds.includes(b.id));
    const studentSet = new Set<string>();
    const teacherSet = new Set<string>();
    for (const b of targetBatches) {
      for (const sid of b.studentIds || []) studentSet.add(sid);
      for (const tid of b.teacherIds || []) teacherSet.add(tid);
    }
    for (const u of data.users) {
      if (u.role === 'student' && u.batchIds.some((bid) => batchIds.includes(bid))) {
        studentSet.add(u.uid);
      }
      if (u.role === 'teacher' && u.batchIds.some((bid) => batchIds.includes(bid))) {
        teacherSet.add(u.uid);
      }
    }
    return {
      studentIds: Array.from(studentSet),
      teacherIds: Array.from(teacherSet),
    };
  };

  const ensureTeacherBatchLinks = async (
    teacherUid: string,
    targetInstituteId: string,
    preferredBatchIds: string[] = []
  ): Promise<string[]> => {
    const linkedBatchIds = new Set<string>(preferredBatchIds);
    const candidateBatchIds = preferredBatchIds.length > 0 ? preferredBatchIds : ['batch_ibpharm_2026_27'];

    try {
      const instBatchesSnap = await getDocs(
        query(collection(db, 'batches'), where('instituteId', '==', targetInstituteId))
      ).catch(() => null);
      if (instBatchesSnap && !instBatchesSnap.empty) {
        for (const d of instBatchesSnap.docs) {
          const bData = d.data() as Batch;
          const bId = bData.id || d.id;
          if (preferredBatchIds.length === 0 || preferredBatchIds.includes(bId)) {
            linkedBatchIds.add(bId);
            if (!(bData.teacherIds || []).includes(teacherUid)) {
              const nextTeachers = Array.from(new Set([...(bData.teacherIds || []), teacherUid]));
              await updateDoc(doc(db, 'batches', bId), { teacherIds: nextTeachers }).catch(() => {});
            }
          }
        }
        return Array.from(linkedBatchIds);
      }
    } catch {
      // Fall back to direct batch doc lookup
    }

    for (const bid of candidateBatchIds) {
      try {
        const bSnap = await getDoc(doc(db, 'batches', bid));
        if (bSnap.exists()) {
          linkedBatchIds.add(bid);
          const bData = bSnap.data() as Batch;
          if (!(bData.teacherIds || []).includes(teacherUid)) {
            const nextTeachers = Array.from(new Set([...(bData.teacherIds || []), teacherUid]));
            await updateDoc(doc(db, 'batches', bid), { teacherIds: nextTeachers }).catch(() => {});
          }
        }
      } catch {
        // Non-blocking batch sync
      }
    }
    return Array.from(linkedBatchIds);
  };

  const loginWithGoogle = async (expectedRole: 'admin' | 'teacher'): Promise<{ ok: boolean; error?: string }> => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      for (const scope of WORKSPACE_SCOPES) {
        provider.addScope(scope);
      }
      const cred = await signInWithPopup(auth, provider);
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      if (oauthCred?.accessToken) {
        setWorkspaceAccessToken(oauthCred.accessToken);
        setHasWorkspaceToken(true);
      }
      const fbUser = cred.user;
      const emailLower = (fbUser.email || '').trim().toLowerCase();
      bootstrappingUidRef.current = fbUser.uid;

      try {
        const existingSnap = await getDoc(doc(db, 'users', fbUser.uid));
        if (existingSnap.exists()) {
          let profile = existingSnap.data() as UserProfile;
          if (profile.disabled) {
            await signOut(auth);
            return { ok: false, error: 'This account has been disabled by your college admin.' };
          }

          const plan = resolveGoogleStaffRoleChoice({
            email: emailLower,
            expectedRole,
            existingRole: profile.role,
          });
          if (!plan.allowed) {
            await signOut(auth);
            return { ok: false, error: plan.error || 'Google sign-in denied for this role.' };
          }

          if (plan.action === 'switch_to_teacher') {
            const linkedBatchIds = await ensureTeacherBatchLinks(
              fbUser.uid,
              profile.instituteId || MAIN_INSTITUTE_ID,
              profile.batchIds || []
            );
            const nextDisplayName = (profile.displayName || formatTeacherDisplayName(emailLower, fbUser.displayName)).slice(0, 30);
            await updateDoc(doc(db, 'users', fbUser.uid), {
              role: 'teacher',
              displayName: nextDisplayName,
              batchIds: linkedBatchIds,
              onboardingComplete: true,
            });
            profile = {
              ...profile,
              role: 'teacher',
              displayName: nextDisplayName,
              batchIds: linkedBatchIds,
              onboardingComplete: true,
            };
          } else if (plan.action === 'switch_to_admin') {
            const nextDisplayName = (profile.displayName || formatTeacherDisplayName(emailLower, fbUser.displayName)).slice(0, 30);
            await updateDoc(doc(db, 'users', fbUser.uid), {
              role: 'admin',
              displayName: nextDisplayName,
              batchIds: profile.batchIds || [],
              onboardingComplete: true,
            });
            profile = {
              ...profile,
              role: 'admin',
              displayName: nextDisplayName,
              onboardingComplete: true,
            };
          } else if (profile.role === 'teacher') {
            ensureTeacherBatchLinks(fbUser.uid, profile.instituteId || MAIN_INSTITUTE_ID, profile.batchIds || []).catch(() => {});
          }

          const instSnap = await getDoc(doc(db, 'institutes', profile.instituteId)).catch(() => null);
          const inst = instSnap && instSnap.exists() ? (instSnap.data() as Institute) : null;
          const hydratedProfile: UserProfile =
            emailLower && !profile.email ? { ...profile, email: emailLower } : profile;

          setData((prev) => ({
            ...prev,
            institute: inst ?? prev.institute,
            users: prev.users.some((u) => u.uid === hydratedProfile.uid)
              ? prev.users.map((u) => (u.uid === hydratedProfile.uid ? hydratedProfile : u))
              : [hydratedProfile, ...prev.users],
          }));
          setCurrentUserId(hydratedProfile.uid);
          return { ok: true };
        }

        const nowIso = new Date().toISOString();
        const invId = emailLower ? emailToStaffInviteId(emailLower) : '';
        let invite: StaffInviteDoc | null = null;
        if (invId) {
          try {
            const invSnap = await getDoc(doc(db, 'staffInvites', invId));
            if (invSnap.exists()) {
              invite = invSnap.data() as StaffInviteDoc;
            }
          } catch {
            // Invite optional when pre-authorized or bootstrap admin
          }
        }

        const plan = resolveGoogleStaffRoleChoice({
          email: emailLower,
          expectedRole,
          existingRole: null,
          hasStaffInvite: Boolean(invite),
        });

        if (!plan.allowed) {
          await signOut(auth);
          return { ok: false, error: plan.error || 'This Google account is not authorized.' };
        }

        if (plan.action === 'create_admin') {
          const mainInstSnap = await getDoc(doc(db, 'institutes', MAIN_INSTITUTE_ID)).catch(() => null);
          let activeInst: Institute;
          if (mainInstSnap && mainInstSnap.exists()) {
            activeInst = mainInstSnap.data() as Institute;
            await setDoc(doc(db, 'admins', fbUser.uid), { uid: fbUser.uid, createdAt: nowIso }).catch(() => {});
          } else {
            const existingInstQuery = await getDocs(
              query(collection(db, 'institutes'), where('adminUid', '==', fbUser.uid))
            );
            if (!existingInstQuery.empty) {
              activeInst = existingInstQuery.docs[0].data() as Institute;
              await setDoc(doc(db, 'admins', fbUser.uid), { uid: fbUser.uid, createdAt: nowIso }).catch(() => {});
            } else {
              activeInst = {
                ...KVSR_INSTITUTE_DEFAULTS,
                adminUid: fbUser.uid,
                createdAt: nowIso,
              };
              await setDoc(doc(db, 'admins', fbUser.uid), { uid: fbUser.uid, createdAt: nowIso });
              await setDoc(doc(db, 'institutes', activeInst.id), stripUndefinedDeep(activeInst));
            }
          }

          const rawName = (fbUser.displayName || 'KVSR College Admin').trim();
          const adminProfile: UserProfile = {
            uid: fbUser.uid,
            role: 'admin',
            instituteId: activeInst.id,
            instituteAdminUid: activeInst.adminUid,
            fullName: rawName.length >= 2 ? rawName.slice(0, 80) : 'KVSR College Admin',
            displayName: rawName.length >= 2 ? rawName.slice(0, 30) : 'KVSR Admin',
            email: emailLower,
            avatarColor: activeInst.primaryColor || '#1E40AF',
            preferredLanguage: 'en',
            onboardingComplete: true,
            disabled: false,
            batchIds: [],
            xp: 0,
            streak: 0,
            badges: [],
            createdAt: nowIso,
          };
          await setDoc(doc(db, 'users', fbUser.uid), stripUserPii(adminProfile));
          await setDoc(doc(db, 'users', fbUser.uid, 'private', 'pii'), {
            uid: fbUser.uid,
            instituteId: activeInst.id,
            instituteAdminUid: activeInst.adminUid,
            email: emailLower,
          });

          const existingBatches = await getDocs(
            query(collection(db, 'batches'), where('instituteAdminUid', '==', activeInst.adminUid))
          );
          let starterBatch: Batch | null = null;
          if (existingBatches.empty) {
            starterBatch = {
              id: 'batch_ibpharm_2026_27',
              instituteId: activeInst.id,
              instituteAdminUid: activeInst.adminUid,
              name: 'I B.Pharm (2026-27)',
              subjects: [
                'Human Anatomy & Physiology',
                'Pharmaceutical Analysis',
                'Pharmaceutics I',
                'Pharmaceutical Inorganic Chemistry',
              ],
              chapters: [
                'Cell & Tissue Organization',
                'Cardiovascular & Autonomic Physiology',
                'Acid-Base & Redox Titrations',
                'Dosage Forms & Posology',
              ],
              teacherIds: [],
              studentIds: [],
              createdAt: nowIso,
            };
            await setDoc(doc(db, 'batches', starterBatch.id), starterBatch);
          }

          setData((prev) => ({
            ...prev,
            institute: activeInst,
            users: [adminProfile],
            batches: starterBatch ? [starterBatch] : prev.batches,
          }));
          setCurrentUserId(fbUser.uid);
          addToast('success', 'Signed in as KVSR College Admin. Firestore workspace connected.');
          return { ok: true };
        }

        // Provision Google-authenticated Teacher (pre-authorized or invited via staffInvites)
        const targetInstId = invite?.instituteId || MAIN_INSTITUTE_ID;
        const instSnap = await getDoc(doc(db, 'institutes', targetInstId)).catch(() => null);
        const activeInst = instSnap && instSnap.exists() ? (instSnap.data() as Institute) : null;
        const targetAdminUid = invite?.instituteAdminUid || activeInst?.adminUid || 'kvsr_owner';
        const resolvedFullName = (invite?.fullName || formatTeacherDisplayName(emailLower, fbUser.displayName)).slice(0, 80);
        const defaultBatchIds = invite?.batchIds?.length ? invite.batchIds : ['batch_ibpharm_2026_27'];

        const teacherProfile: UserProfile = {
          uid: fbUser.uid,
          role: 'teacher',
          instituteId: targetInstId,
          instituteAdminUid: targetAdminUid,
          fullName: resolvedFullName,
          displayName: formatTeacherDisplayName(emailLower, fbUser.displayName).slice(0, 30),
          email: emailLower,
          avatarColor: '#0F766E',
          preferredLanguage: 'en',
          onboardingComplete: true,
          disabled: false,
          batchIds: defaultBatchIds,
          xp: 0,
          streak: 0,
          badges: [],
          ...(invite ? { inviteId: invId } : {}),
          createdAt: nowIso,
        };

        await setDoc(doc(db, 'users', fbUser.uid), stripUserPii(teacherProfile));
        await setDoc(doc(db, 'users', fbUser.uid, 'private', 'pii'), {
          uid: fbUser.uid,
          instituteId: targetInstId,
          instituteAdminUid: targetAdminUid,
          email: emailLower,
        });

        const linkedBatchIds = await ensureTeacherBatchLinks(
          fbUser.uid,
          targetInstId,
          invite?.batchIds || []
        );
        if (linkedBatchIds.length > 0 && linkedBatchIds.join(',') !== teacherProfile.batchIds.join(',')) {
          teacherProfile.batchIds = linkedBatchIds;
          await updateDoc(doc(db, 'users', fbUser.uid), { batchIds: linkedBatchIds }).catch(() => {});
        }

        if (invite && invId) {
          await deleteDoc(doc(db, 'staffInvites', invId)).catch(() => {});
        }

        setData((prev) => ({
          ...prev,
          institute: activeInst ?? prev.institute,
          users: [teacherProfile],
        }));
        setCurrentUserId(fbUser.uid);
        addToast('success', `Welcome ${teacherProfile.fullName}! Your Google teacher workspace is ready.`);
        return { ok: true };
      } finally {
        bootstrappingUidRef.current = null;
        setAuthReady(true);
      }
    } catch (err) {
      bootstrappingUidRef.current = null;
      return { ok: false, error: formatAuthError(err, 'Google sign-in failed.') };
    }
  };

  const loginStudentWithPassword = async (
    studentId: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanId = normalizeStudentIdInput(studentId);
    if (!cleanId || !password) {
      return { ok: false, error: 'Enter your Student ID and password.' };
    }

    const syntheticEmail = studentIdToSyntheticEmail(cleanId);
    const trimmedPassword = password.trim();
    const primaryCandidates =
      trimmedPassword && trimmedPassword !== password ? [password, trimmedPassword] : [password];

    let credUser: FirebaseUser | null = null;
    let effectivePassword = password;
    let lastAuthError: unknown = null;

    for (const candidate of primaryCandidates) {
      try {
        const cred = await signInWithEmailAndPassword(auth, syntheticEmail, candidate);
        credUser = cred.user;
        effectivePassword = candidate;
        break;
      } catch (err) {
        lastAuthError = err;
      }
    }

    // Self-heal legacy KVSR default passwords (GyanDemo26 / Kvsr2378P..2481P) when logging in with WELCOME123
    if (!credUser && trimmedPassword === DEFAULT_STUDENT_PASSWORD) {
      const legacyCandidates = getLegacyKvsrDefaultPasswords(cleanId).filter(
        (pw) => pw !== DEFAULT_STUDENT_PASSWORD
      );
      for (const legacyPw of legacyCandidates) {
        try {
          const cred = await signInWithEmailAndPassword(auth, syntheticEmail, legacyPw);
          await updatePassword(cred.user, DEFAULT_STUDENT_PASSWORD).catch(() => {});
          credUser = cred.user;
          effectivePassword = DEFAULT_STUDENT_PASSWORD;
          break;
        } catch {
          // Try next legacy password
        }
      }
    }

    if (!credUser) {
      const rawErr = lastAuthError instanceof Error ? lastAuthError.message : String(lastAuthError || '');
      if (
        rawErr.includes('auth/invalid-credential') ||
        rawErr.includes('auth/wrong-password') ||
        rawErr.includes('auth/user-not-found')
      ) {
        if (
          trimmedPassword.toLowerCase() === DEFAULT_STUDENT_PASSWORD.toLowerCase() &&
          trimmedPassword !== DEFAULT_STUDENT_PASSWORD
        ) {
          return {
            ok: false,
            error: `Passwords are case-sensitive. Enter all-caps ${DEFAULT_STUDENT_PASSWORD}.`,
          };
        }
        if (trimmedPassword === DEFAULT_STUDENT_PASSWORD) {
          return {
            ok: false,
            error: `Cannot sign in as ${cleanId} with ${DEFAULT_STUDENT_PASSWORD}. Ensure your College Admin has signed in with Google once to sync the roster (or if ${cleanId} set a personal password earlier, remove ${syntheticEmail} in Firebase Console → Authentication → Users and click Sync 105 KVSR Roster).`,
          };
        }
        return {
          ok: false,
          error: `Invalid credentials for ${cleanId}. Verify your Student ID and password (default first-login password is ${DEFAULT_STUDENT_PASSWORD}).`,
        };
      }
      return { ok: false, error: formatAuthError(lastAuthError, 'Invalid Student ID or password.') };
    }

    try {
      const snap = await getDoc(doc(db, 'users', credUser.uid));
      if (!snap.exists()) {
        await signOut(auth);
        return {
          ok: false,
          error:
            'Your account is not synced to the active database yet. Ask your College Admin to sign in with Google once to sync the 105-student roster.',
        };
      }
      const profile = snap.data() as UserProfile;
      if (profile.role !== 'student') {
        await signOut(auth);
        return { ok: false, error: 'Use Faculty / Staff Login for staff accounts.' };
      }
      if (profile.disabled) {
        await signOut(auth);
        return { ok: false, error: 'This student account has been disabled by your college admin.' };
      }
      lastSignInPasswordRef.current = effectivePassword;
      const instSnap = await getDoc(doc(db, 'institutes', profile.instituteId));
      setData((prev) => ({
        ...prev,
        institute: instSnap.exists() ? (instSnap.data() as Institute) : prev.institute,
        users: prev.users.some((u) => u.uid === profile.uid)
          ? prev.users.map((u) => (u.uid === profile.uid ? profile : u))
          : [...prev.users, profile],
      }));
      setCurrentUserId(profile.uid);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatAuthError(err, 'Invalid Student ID or password.') };
    }
  };

  const loginStaffWithEmail = async (
    email: string,
    password: string,
    expectedRole: 'admin' | 'teacher'
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: 'Email and password are required.' };
    }
    if (isBootstrapAdminEmail(cleanEmail) || isPreauthorizedTeacherEmail(cleanEmail)) {
      return {
        ok: false,
        error: `${cleanEmail} uses Google Auth. Select your role above and click "Continue with Google".`,
      };
    }

    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const snap = await getDoc(doc(db, 'users', cred.user.uid));
      if (!snap.exists()) {
        await signOut(auth);
        return { ok: false, error: 'Staff profile not found in Firestore.' };
      }
      const profile = snap.data() as UserProfile;
      if (profile.disabled) {
        await signOut(auth);
        return { ok: false, error: 'This account is currently disabled.' };
      }
      if (profile.role !== expectedRole) {
        await signOut(auth);
        return { ok: false, error: `This account is registered as ${profile.role}, not ${expectedRole}.` };
      }
      const instSnap = await getDoc(doc(db, 'institutes', profile.instituteId));
      setData((prev) => ({
        ...prev,
        institute: instSnap.exists() ? (instSnap.data() as Institute) : prev.institute,
        users: prev.users.some((u) => u.uid === profile.uid)
          ? prev.users.map((u) => (u.uid === profile.uid ? profile : u))
          : [...prev.users, profile],
      }));
      setCurrentUserId(profile.uid);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatAuthError(err, 'Invalid email or password.') };
    }
  };

  const sendStaffPasswordReset = async (email: string): Promise<{ ok: boolean; error?: string }> => {
    const cleanEmail = email.trim();
    if (!cleanEmail.includes('@')) {
      return { ok: false, error: 'Enter a valid email address.' };
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: formatAuthError(err, 'Could not send reset email. Verify the address or sign in with Google.'),
      };
    }
  };

  const registerInstitute = async (payload: {
    instituteName: string;
    instituteCode: string;
    adminName: string;
    email: string;
    password: string;
    primaryColor: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const code = payload.instituteCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (payload.instituteName.trim().length < 2 || code.length < 2) {
      return { ok: false, error: 'Provide a valid institute name and 2-10 character code.' };
    }
    if (payload.password.length < 8) {
      return { ok: false, error: 'Password must be at least 8 characters.' };
    }

    const instId = `inst_${code.toLowerCase()}_${Date.now()}`;
    const nowIso = new Date().toISOString();

    try {
      const cred = await createUserWithEmailAndPassword(auth, payload.email.trim(), payload.password);
      const uid = cred.user.uid;
      const newInst: Institute = {
        id: instId,
        code,
        name: payload.instituteName.trim(),
        primaryColor: payload.primaryColor || '#1E40AF',
        accentColor: '#F59E0B',
        logoUrl: '',
        adminUid: uid,
        dailyAiLimitPerStudent: 10,
        allowedFileTypes: ['PDF', 'DOCX', 'TXT', 'PNG', 'JPG'],
        minPasswordLength: 8,
        createdAt: nowIso,
      };
      const adminProfile: UserProfile = {
        uid,
        role: 'admin',
        instituteId: instId,
        instituteAdminUid: uid,
        fullName: payload.adminName.trim(),
        displayName: payload.adminName.trim().slice(0, 30),
        avatarColor: payload.primaryColor || '#1E40AF',
        preferredLanguage: 'en',
        onboardingComplete: true,
        disabled: false,
        batchIds: [],
        xp: 0,
        streak: 0,
        badges: [],
        createdAt: nowIso,
      };
      await setDoc(doc(db, 'admins', uid), { uid, createdAt: nowIso });
      await setDoc(doc(db, 'institutes', instId), stripUndefinedDeep(newInst));
      await setDoc(doc(db, 'users', uid), stripUserPii(adminProfile));
      await setDoc(doc(db, 'users', uid, 'private', 'pii'), {
        uid,
        instituteId: instId,
        instituteAdminUid: uid,
        email: payload.email.trim().toLowerCase(),
      });
      setData((prev) => ({ ...prev, institute: newInst, users: [adminProfile] }));
      setCurrentUserId(uid);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatAuthError(err, 'Institute registration failed.') };
    }
  };

  const logout = async () => {
    lastSignInPasswordRef.current = '';
    setWorkspaceAccessToken(null);
    setHasWorkspaceToken(false);
    setAutoWorkspaceMirror(false);
    firestoreUsersLoadedRef.current = false;
    sheetsFallbackAttemptedRef.current = null;
    await signOut(auth).catch(() => {});
    setCurrentUserId(null);
    setData(createEmptyWorkspaceData());
    setLeaderboardEntries([]);
    setShowTour(false);
  };

  const completeStudentOnboarding = async (payload: {
    displayName: string;
    newPassword: string;
    avatarColor: string;
    preferredLanguage: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUserRecord) return { ok: false, error: 'Not authenticated.' };

    if (auth.currentUser) {
      try {
        await updatePassword(auth.currentUser, payload.newPassword);
        lastSignInPasswordRef.current = '';
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('requires-recent-login') && auth.currentUser.email && lastSignInPasswordRef.current) {
          try {
            const cred = EmailAuthProvider.credential(auth.currentUser.email, lastSignInPasswordRef.current);
            await reauthenticateWithCredential(auth.currentUser, cred);
            await updatePassword(auth.currentUser, payload.newPassword);
            lastSignInPasswordRef.current = '';
          } catch (reauthErr) {
            return {
              ok: false,
              error: formatAuthError(reauthErr, 'Password update failed during reauthentication.'),
            };
          }
        } else {
          return {
            ok: false,
            error: formatAuthError(err, 'Password update failed.'),
          };
        }
      }
    }

    const updated: UserProfile = {
      ...currentUserRecord,
      displayName: payload.displayName.trim(),
      avatarColor: payload.avatarColor,
      preferredLanguage: payload.preferredLanguage,
      onboardingComplete: true,
      passwordChanged: true,
      defaultPassword: '',
      lastDisplayNameChangeAt: new Date().toISOString(),
    };

    try {
      await updateDoc(doc(db, 'users', currentUserRecord.uid), {
        displayName: updated.displayName,
        avatarColor: updated.avatarColor,
        preferredLanguage: updated.preferredLanguage,
        onboardingComplete: true,
        lastDisplayNameChangeAt: updated.lastDisplayNameChangeAt,
      });
      if (updated.role === 'student') {
        const lbEntry = stripUndefinedDeep(
          buildLeaderboardRecordForUser(updated, data.attempts, data.institute.code)
        );
        await setDoc(doc(db, 'leaderboard', updated.uid), lbEntry).catch((err) => {
          console.warn('Leaderboard init skipped:', err);
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${currentUserRecord.uid}`);
    }

    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === currentUserRecord.uid ? updated : u)),
    }));
    if (payload.preferredLanguage === 'hi') setLanguage('hi');
    setShowTour(true);
    addToast('success', 'Welcome to KVSR HAPpy LEARN! Your profile is now active.');
    return { ok: true };
  };

  const updateStudentSettings = async (payload: {
    displayName?: string;
    newPassword?: string;
    currentPassword?: string;
    avatarColor?: string;
    preferredLanguage?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUserRecord) return { ok: false, error: 'Not signed in.' };

    let nextLastChanged = currentUserRecord.lastDisplayNameChangeAt;
    if (payload.displayName && payload.displayName.trim() !== currentUserRecord.displayName) {
      const check = canChangeDisplayName(currentUserRecord.lastDisplayNameChangeAt);
      if (!check.allowed) {
        return { ok: false, error: `Display name can be edited once every 7 days (${check.daysLeft}d remaining).` };
      }
      nextLastChanged = new Date().toISOString();
    }

    if (payload.newPassword) {
      if (!auth.currentUser || !auth.currentUser.email || !payload.currentPassword) {
        return { ok: false, error: 'Enter your current password to set a new password.' };
      }
      try {
        const cred = EmailAuthProvider.credential(auth.currentUser.email, payload.currentPassword);
        await reauthenticateWithCredential(auth.currentUser, cred);
        await updatePassword(auth.currentUser, payload.newPassword);
      } catch (err) {
        return { ok: false, error: formatAuthError(err, 'Password change failed.') };
      }
    }

    const updated: UserProfile = {
      ...currentUserRecord,
      displayName: payload.displayName ? payload.displayName.trim() : currentUserRecord.displayName,
      avatarColor: payload.avatarColor ?? currentUserRecord.avatarColor,
      preferredLanguage: payload.preferredLanguage ?? currentUserRecord.preferredLanguage,
      lastDisplayNameChangeAt: nextLastChanged,
    };

    try {
      await updateDoc(
        doc(db, 'users', currentUserRecord.uid),
        stripUndefinedDeep({
          displayName: updated.displayName,
          avatarColor: updated.avatarColor,
          preferredLanguage: updated.preferredLanguage,
          lastDisplayNameChangeAt: updated.lastDisplayNameChangeAt,
        })
      );
      if (updated.role === 'student') {
        const lbEntry = stripUndefinedDeep(
          buildLeaderboardRecordForUser(updated, data.attempts, data.institute.code)
        );
        await setDoc(doc(db, 'leaderboard', updated.uid), lbEntry).catch((err) => {
          console.warn('Leaderboard update failed:', err);
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${currentUserRecord.uid}`);
    }

    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === currentUserRecord.uid ? updated : u)),
    }));
    if (payload.preferredLanguage === 'hi' || payload.preferredLanguage === 'en') {
      setLanguage(payload.preferredLanguage);
    }
    return { ok: true };
  };

  const syncNewStudentsToBatchResources = async (
    batchId: string,
    newStudentUids: string[],
    batchOverride?: Batch
  ) => {
    if (!batchId || newStudentUids.length === 0) return;
    let batch = batchOverride || data.batches.find((b) => b.id === batchId);
    try {
      const liveBatchSnap = await getDoc(doc(db, 'batches', batchId));
      if (liveBatchSnap.exists()) {
        batch = liveBatchSnap.data() as Batch;
      }
    } catch {
      // use fallback batch
    }
    if (batch) {
      const nextStudentIds = Array.from(new Set([...(batch.studentIds || []), ...newStudentUids])).slice(0, 500);
      await updateDoc(doc(db, 'batches', batchId), { studentIds: nextStudentIds }).catch((err) => {
        console.warn(`Batch studentIds sync failed (${batchId}):`, err);
      });
    }

    const adminUid = data.institute.adminUid || currentUserRecord?.instituteAdminUid;
    let allAssignments = data.assignments;
    let allQuizzes = data.quizzes;
    let allAnns = data.announcements;
    if (adminUid && currentUserRecord?.role === 'admin') {
      try {
        const [aSnap, qSnap, annSnap] = await Promise.all([
          getDocs(query(collection(db, 'assignments'), where('instituteAdminUid', '==', adminUid))),
          getDocs(query(collection(db, 'quizzes'), where('instituteAdminUid', '==', adminUid))),
          getDocs(query(collection(db, 'announcements'), where('instituteAdminUid', '==', adminUid))),
        ]);
        if (!aSnap.empty) allAssignments = aSnap.docs.map((d) => d.data() as Assignment);
        if (!qSnap.empty) allQuizzes = qSnap.docs.map((d) => d.data() as Quiz);
        if (!annSnap.empty) allAnns = annSnap.docs.map((d) => d.data() as Announcement);
      } catch {
        // fallback to in-memory state
      }
    }

    const batchAssignments = allAssignments.filter((a) => a.batchIds.includes(batchId));
    const batchQuizzes = allQuizzes.filter((q) => (q.allowedBatchIds || []).includes(batchId));
    const batchAnns = allAnns.filter((a) => !a.batchId || a.batchId === batchId);

    const updateOps: Array<() => Promise<void>> = [];
    for (const assign of batchAssignments) {
      const nextTargets = Array.from(new Set([...(assign.targetStudentIds || []), ...newStudentUids])).slice(0, 500);
      updateOps.push(() =>
        updateDoc(doc(db, 'assignments', assign.id), { targetStudentIds: nextTargets }).catch(() => {})
      );
    }
    for (const q of batchQuizzes) {
      const nextAllowed = Array.from(new Set([...(q.allowedStudentIds || []), ...newStudentUids])).slice(0, 500);
      updateOps.push(() =>
        updateDoc(doc(db, 'quizzes', q.id), { allowedStudentIds: nextAllowed }).catch(() => {})
      );
    }
    for (const ann of batchAnns) {
      const nextTargets = Array.from(new Set([...(ann.targetStudentIds || []), ...newStudentUids])).slice(0, 500);
      updateOps.push(() =>
        updateDoc(doc(db, 'announcements', ann.id), { targetStudentIds: nextTargets }).catch(() => {})
      );
    }
    for (let i = 0; i < updateOps.length; i += 20) {
      await Promise.all(updateOps.slice(i, i + 20).map((fn) => fn()));
    }
  };

  const createStudentAccount = async (payload: {
    fullName: string;
    rollNo: string;
    batchId: string;
    studentId?: string;
    phone?: string;
    email?: string;
  }): Promise<{ student?: UserProfile; error?: string }> => {
    if (!currentUserRecord || (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher')) {
      return { error: 'Only institute staff can create students.' };
    }
    const year = new Date().getFullYear();
    const resolved = resolveRequestedStudentId({
      instCode: data.institute.code,
      year,
      requestedStudentId: payload.studentId,
      rollNo: payload.rollNo,
      existingStudents: data.users,
      defaultNextSeq: getNextStudentSequence(data.users),
    });
    if (resolved.conflictError) {
      return { error: resolved.conflictError };
    }

    const defaultPassword = DEFAULT_STUDENT_PASSWORD;
    const batch = data.batches.find((b) => b.id === payload.batchId);
    const nowIso = new Date().toISOString();
    const activeUids = new Set(data.users.map((u) => u.uid));

    const { secondaryAuth, cleanup } = getSecondaryAppAndAuth();
    let uid = '';
    let studentId = resolved.studentId;
    let seq = resolved.seq;
    const maxAttempts = resolved.isExplicitId ? 1 : 30;

    try {
      for (let step = 0; step < maxAttempts; step += 1) {
        if (!resolved.isExplicitId) {
          seq = findNextUnusedStudentSeq(
            data.users,
            data.institute.code,
            year,
            step === 0 ? resolved.seq : seq + 1
          );
          studentId = generateStudentId(data.institute.code, year, seq);
        }
        const syntheticEmail = studentIdToSyntheticEmail(studentId);

        try {
          const cred = await createUserWithEmailAndPassword(secondaryAuth, syntheticEmail, defaultPassword);
          uid = cred.user.uid;
          break;
        } catch (err) {
          const raw = err instanceof Error ? err.message : String(err);
          if (!raw.includes('auth/email-already-in-use')) {
            return { error: formatAuthError(err, 'Failed to create Firebase Auth student account.') };
          }

          // Auth email already exists — try recovering an orphaned account using WELCOME123 or legacy default password
          const passwordCandidates = Array.from(
            new Set([defaultPassword, ...getLegacyKvsrDefaultPasswords(studentId)])
          );
          let recoveredUid = '';
          for (const pw of passwordCandidates) {
            try {
              const signCred = await signInWithEmailAndPassword(secondaryAuth, syntheticEmail, pw);
              if (pw !== defaultPassword) {
                await updatePassword(signCred.user, defaultPassword);
              }
              recoveredUid = signCred.user.uid;
              break;
            } catch {
              // continue trying candidate password
            }
          }
          await signOut(secondaryAuth).catch(() => {});

          if (recoveredUid && !activeUids.has(recoveredUid)) {
            uid = recoveredUid;
            break;
          }

          if (resolved.isExplicitId) {
            return {
              error: `Student ID ${studentId} (${syntheticEmail}) already has a personal password in Firebase Auth (Starter Tier cannot auto-overwrite it). Delete that Auth account in Firebase Console -> Authentication -> Users, or leave Student ID blank to auto-assign a new ID.`,
            };
          }
        }
      }

      if (!uid) {
        return {
          error: 'Could not find a free Student ID slot automatically. Enter an unused Student ID or check Firebase Auth users.',
        };
      }
    } finally {
      await cleanup();
    }

    const newStudent: UserProfile = {
      uid,
      role: 'student',
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      studentId,
      rollNo: (payload.rollNo.trim() || `R-${seq}`).slice(0, 32),
      fullName: payload.fullName.trim().slice(0, 80),
      avatarColor: '#1E40AF',
      preferredLanguage: 'en',
      onboardingComplete: false,
      disabled: false,
      batchIds: payload.batchId ? [payload.batchId] : [],
      teacherIds: batch?.teacherIds ?? [],
      xp: 0,
      streak: 0,
      badges: [],
      defaultPassword,
      passwordChanged: false,
      email: payload.email?.trim() || undefined,
      phone: payload.phone?.trim() || undefined,
      createdAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'users', uid), stripUserPii(newStudent));
      await setDoc(doc(db, 'users', uid, 'private', 'pii'), {
        uid,
        instituteId: data.institute.id,
        instituteAdminUid: data.institute.adminUid,
        email: payload.email?.trim() || '',
        phone: payload.phone?.trim() || '',
      });
      if (payload.batchId) {
        await syncNewStudentsToBatchResources(payload.batchId, [uid]);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }

    setData((prev) => ({
      ...prev,
      users: [...prev.users, newStudent],
      batches: payload.batchId
        ? prev.batches.map((b) =>
            b.id === payload.batchId
              ? { ...b, studentIds: Array.from(new Set([...(b.studentIds || []), uid])) }
              : b
          )
        : prev.batches,
    }));
    await appendAuditLog('STUDENT_CREATED', `Created student ${newStudent.fullName} (${studentId})`, uid);
    return { student: newStudent };
  };

  const bulkCreateStudents = async (
    rows: CsvStudentRow[],
    options?: { overrideUsers?: UserProfile[]; overrideBatches?: Batch[]; forceFirstLogin?: boolean }
  ): Promise<{ created: UserProfile[]; skipped: number; blockedPersonalAuthIds: string[]; errors: string[] }> => {
    if (!currentUserRecord || (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher')) {
      return { created: [], skipped: 0, blockedPersonalAuthIds: [], errors: ['Only institute staff can bulk import students.'] };
    }

    const baseUsers = options?.overrideUsers ?? data.users;
    const baseBatches = options?.overrideBatches ?? data.batches;

    const nowIso = new Date().toISOString();
    const workingBatches = [...baseBatches];
    if (workingBatches.length === 0) {
      const starterBatch: Batch = {
        id: 'batch_ibpharm_2026_27',
        instituteId: data.institute.id,
        instituteAdminUid: data.institute.adminUid || currentUserRecord.instituteAdminUid,
        name: 'I B.Pharm (2026-27)',
        subjects: [HAP_SUBJECT_NAME],
        chapters: ALL_HAP_CHAPTER_NAMES,
        teacherIds: currentUserRecord.role === 'teacher' ? [currentUserRecord.uid] : [],
        studentIds: [],
        createdAt: nowIso,
      };
      await setDoc(doc(db, 'batches', starterBatch.id), stripUndefinedDeep(starterBatch));
      workingBatches.push(starterBatch);
      setData((prev) => ({ ...prev, batches: [starterBatch, ...prev.batches] }));
    }

    const existingByStudentId = new Map<string, UserProfile>();
    for (const u of baseUsers) {
      if (u.role === 'student' && u.studentId) {
        existingByStudentId.set(u.studentId.trim().toUpperCase(), u);
      }
    }

    const created: UserProfile[] = [];
    const errors: string[] = [];
    const blockedPersonalAuthIds: string[] = [];
    let skipped = 0;
    let nextSeq = getNextStudentSequence(baseUsers);
    const year = new Date().getFullYear();

    const { secondaryAuth, cleanup } = getSecondaryAppAndAuth();
    const byBatch = new Map<string, string[]>();
    const pendingDbWrites: Array<{ student: UserProfile; email?: string; phone?: string }> = [];

    setRosterSyncProgress({ active: true, current: 0, total: rows.length });

    try {
      interface PreparedRow {
        row: CsvStudentRow;
        batch: Batch | undefined;
        studentId: string;
        defaultPassword: string;
        syntheticEmail: string;
        rollNo: string;
      }

      const toProvision: PreparedRow[] = [];
      for (const row of rows) {
        if (!row.fullName) {
          errors.push('Skipped row with empty name.');
          continue;
        }
        const batch =
          workingBatches.find((b) => b.name.toLowerCase() === row.batchName.toLowerCase()) ??
          workingBatches[0];

        const requestedId = row.studentId ? row.studentId.trim().toUpperCase() : '';
        if (requestedId && existingByStudentId.has(requestedId)) {
          const existingStu = existingByStudentId.get(requestedId)!;
          skipped += 1;
          if (batch && !(batch.studentIds || []).includes(existingStu.uid)) {
            const list = byBatch.get(batch.id) || [];
            list.push(existingStu.uid);
            byBatch.set(batch.id, list);
          }
          continue;
        }

        const seqForRow = nextSeq++;
        const studentId = requestedId || generateStudentId(data.institute.code, year, seqForRow);
        const defaultPassword = row.defaultPassword || DEFAULT_STUDENT_PASSWORD;
        toProvision.push({
          row,
          batch,
          studentId,
          defaultPassword,
          syntheticEmail: studentIdToSyntheticEmail(studentId),
          rollNo: (row.rollNo || `R-${seqForRow}`).slice(0, 32),
        });
      }

      const enqueueStudentProfile = (item: PreparedRow, uid: string) => {
        const isOnboardingActive = options?.forceFirstLogin ? false : item.row.onboardingComplete === true;
        const cleanFullName = item.row.fullName.trim().slice(0, 80);
        const student: UserProfile = {
          uid,
          role: 'student',
          instituteId: data.institute.id,
          instituteAdminUid: data.institute.adminUid,
          studentId: item.studentId,
          rollNo: item.rollNo,
          fullName: cleanFullName,
          ...(isOnboardingActive ? { displayName: cleanFullName.slice(0, 30) } : {}),
          avatarColor: '#1E40AF',
          preferredLanguage: 'en',
          onboardingComplete: isOnboardingActive,
          disabled: false,
          batchIds: item.batch ? [item.batch.id] : [],
          teacherIds: item.batch?.teacherIds ?? [],
          xp: 0,
          streak: 0,
          badges: [],
          defaultPassword: item.defaultPassword,
          passwordChanged: isOnboardingActive,
          email: item.row.email,
          phone: item.row.phone,
          createdAt: nowIso,
        };

        pendingDbWrites.push({ student, email: item.row.email, phone: item.row.phone });
        created.push(student);
        existingByStudentId.set(item.studentId, student);
        if (item.batch) {
          const list = byBatch.get(item.batch.id) || [];
          list.push(uid);
          byBatch.set(item.batch.id, list);
        }
      };

      const alreadyInAuthQueue: PreparedRow[] = [];

      const flushPendingDbWrites = async (forceAll = false) => {
        const minBatch = forceAll ? 1 : 15;
        while (pendingDbWrites.length >= minBatch) {
          const chunk = pendingDbWrites.splice(0, 80);
          const wb = writeBatch(db);
          for (const item of chunk) {
            wb.set(doc(db, 'users', item.student.uid), stripUserPii(item.student));
            wb.set(doc(db, 'users', item.student.uid, 'private', 'pii'), {
              uid: item.student.uid,
              instituteId: data.institute.id,
              instituteAdminUid: data.institute.adminUid,
              email: item.email?.trim() || '',
              phone: item.phone?.trim() || '',
            });
          }
          await wb.commit();
        }
      };

      // Pass 1: Paced Firebase Auth account creation with exponential backoff retries on rate limits
      const AUTH_CONCURRENCY = 2;
      let abortAuthDisabled = false;
      for (let i = 0; i < toProvision.length && !abortAuthDisabled; i += AUTH_CONCURRENCY) {
        const chunk = toProvision.slice(i, i + AUTH_CONCURRENCY);
        const results = await Promise.all(
          chunk.map(async (item) => {
            for (let attempt = 0; attempt < 3; attempt += 1) {
              try {
                const cred = await createUserWithEmailAndPassword(
                  secondaryAuth,
                  item.syntheticEmail,
                  item.defaultPassword
                );
                return { item, uid: cred.user.uid, existsInAuth: false, error: '' };
              } catch (err) {
                const raw = err instanceof Error ? err.message : String(err);
                if (raw.includes('auth/email-already-in-use')) {
                  return { item, uid: '', existsInAuth: true, error: '' };
                }
                if (isRetryableAuthError(err) && attempt < 2) {
                  await sleepMs(1100 * (attempt + 1));
                  continue;
                }
                return {
                  item,
                  uid: '',
                  existsInAuth: false,
                  error: formatAuthError(err, `Auth creation failed for ${item.row.fullName}`),
                };
              }
            }
            return {
              item,
              uid: '',
              existsInAuth: false,
              error: `Auth creation failed for ${item.row.fullName}`,
            };
          })
        );

        for (const res of results) {
          if (res.existsInAuth) {
            alreadyInAuthQueue.push(res.item);
            continue;
          }
          if (res.error || !res.uid) {
            if (res.error) {
              errors.push(`${res.item.row.fullName} (${res.item.studentId}): ${res.error}`);
              if (res.error.includes('Email/Password sign-in is disabled')) {
                abortAuthDisabled = true;
              }
            }
            continue;
          }
          enqueueStudentProfile(res.item, res.uid);
        }

        await flushPendingDbWrites(false);

        const processed = Math.min(skipped + i + chunk.length, rows.length);
        setRosterSyncProgress({ active: true, current: processed, total: rows.length });
        if (i + AUTH_CONCURRENCY < toProvision.length && !abortAuthDisabled) {
          await sleepMs(200);
        }
      }

      // Pass 2: Sequentially sign into any pre-existing Auth accounts using target or legacy CSV passwords
      // and upgrade their Auth password to WELCOME123, retrying rate limits cleanly
      for (let idx = 0; idx < alreadyInAuthQueue.length; idx += 1) {
        const item = alreadyInAuthQueue[idx];
        const candidates = Array.from(
          new Set([item.defaultPassword, ...getLegacyKvsrDefaultPasswords(item.studentId)])
        );
        let resolvedUid = '';
        let hitRateLimit = false;
        for (const pw of candidates) {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
              const signCred = await signInWithEmailAndPassword(
                secondaryAuth,
                item.syntheticEmail,
                pw
              );
              if (pw !== item.defaultPassword) {
                await updatePassword(signCred.user, item.defaultPassword);
              }
              resolvedUid = signCred.user.uid;
              break;
            } catch (err) {
              if (isRetryableAuthError(err)) {
                if (attempt < 2) {
                  await sleepMs(1000 * (attempt + 1));
                  continue;
                }
                hitRateLimit = true;
              }
              break;
            }
          }
          if (resolvedUid) break;
        }
        await signOut(secondaryAuth).catch(() => {});

        if (resolvedUid) {
          enqueueStudentProfile(item, resolvedUid);
          await flushPendingDbWrites(false);
        } else if (hitRateLimit) {
          errors.push(
            `${item.row.fullName} (${item.studentId}): Firebase Auth rate-limited sign-in check; wait a moment and sync again.`
          );
        } else {
          blockedPersonalAuthIds.push(`${item.studentId} (${item.syntheticEmail})`);
        }

        if (idx % 3 === 0 || idx === alreadyInAuthQueue.length - 1) {
          setRosterSyncProgress({
            active: true,
            current: Math.min(rows.length, skipped + created.length + idx + 1),
            total: rows.length,
          });
        }
        if (idx + 1 < alreadyInAuthQueue.length) {
          await sleepMs(120);
        }
      }

      await flushPendingDbWrites(true);
    } finally {
      setRosterSyncProgress(null);
      await cleanup();
    }

    for (const [bid, uids] of byBatch.entries()) {
      const targetBatch = workingBatches.find((b) => b.id === bid);
      await syncNewStudentsToBatchResources(bid, uids, targetBatch);
    }

    if (created.length > 0) {
      setData((prev) => {
        const existingUids = new Set(prev.users.map((u) => u.uid));
        const mergedNew = created.filter((u) => !existingUids.has(u.uid));
        return { ...prev, users: [...prev.users, ...mergedNew] };
      });
      await appendAuditLog(
        'STUDENTS_CSV_UPLOAD',
        `Provisioned ${created.length} student accounts (${DEFAULT_STUDENT_PASSWORD}, first login).`
      );
    }
    setLastBlockedAuthAccounts(blockedPersonalAuthIds);
    if (blockedPersonalAuthIds.length > 0) {
      errors.push(
        `${blockedPersonalAuthIds.length} student accounts already have a personal password in Firebase Authentication and must be deleted from Firebase Console → Authentication → Users before recreating with ${DEFAULT_STUDENT_PASSWORD}.`
      );
    }
    return { created, skipped, blockedPersonalAuthIds, errors };
  };

  const loadCanonicalPdfRoster = async (
    pdfFile?: File
  ): Promise<{ canonical: CanonicalRosterEntry[]; sourceLabel: string }> => {
    const csvRollById = new Map<string, string>();
    let csvFallback: CanonicalRosterEntry[] = [];
    try {
      const csvRes = await fetch(KVSR_ROSTER_CSV_URL);
      if (csvRes.ok) {
        csvFallback = csvRowsToCanonicalRoster(parseStudentsCsv(await csvRes.text()));
        for (const r of csvFallback) {
          csvRollById.set(r.studentId, r.rollNo);
        }
      }
    } catch {
      // ignore; PDF extraction runs below
    }

    if (pdfFile) {
      const { extractText } = await import('unpdf');
      const bytes = new Uint8Array(await pdfFile.arrayBuffer());
      const extracted = await extractText(bytes, { mergePages: true });
      const parsed = parseRosterFromPdfText(extracted.text).map((entry) => ({
        ...entry,
        rollNo: entry.rollNo.includes('(Adm')
          ? entry.rollNo
          : csvRollById.get(entry.studentId) || entry.rollNo,
      }));
      return { canonical: parsed, sourceLabel: pdfFile.name };
    }

    try {
      const pdfRes = await fetch(KVSR_ROSTER_PDF_URL);
      if (pdfRes.ok) {
        const { extractText } = await import('unpdf');
        const bytes = new Uint8Array(await pdfRes.arrayBuffer());
        const extracted = await extractText(bytes, { mergePages: true });
        const parsed = parseRosterFromPdfText(extracted.text).map((entry) => ({
          ...entry,
          rollNo: csvRollById.get(entry.studentId) || entry.rollNo,
        }));
        if (parsed.length > 0) {
          return { canonical: parsed, sourceLabel: 'Official KVSR PDF Directory (105 Students)' };
        }
      }
    } catch {
      // Fallback to CSV rows matching the PDF
    }

    return { canonical: csvFallback, sourceLabel: 'Official KVSR Roster' };
  };

  const syncKvsrRosterToDb = async (pdfFile?: File): Promise<{
    created: number;
    skipped: number;
    blockedPersonalAuthIds: string[];
    errors: string[];
  }> => {
    if (!currentUserRecord || (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher')) {
      return { created: 0, skipped: 0, blockedPersonalAuthIds: [], errors: ['Only institute staff can sync the student roster.'] };
    }
    try {
      const { canonical } = await loadCanonicalPdfRoster(pdfFile);
      if (canonical.length === 0) {
        return { created: 0, skipped: 0, blockedPersonalAuthIds: [], errors: ['No valid student entries found in the PDF.'] };
      }
      const rows: CsvStudentRow[] = canonical.map((entry) => ({
        fullName: entry.fullName,
        studentId: entry.studentId,
        defaultPassword: entry.defaultPassword || DEFAULT_STUDENT_PASSWORD,
        rollNo: entry.rollNo,
        batchName: entry.batchName,
      }));
      const result = await bulkCreateStudents(rows);
      return {
        created: result.created.length,
        skipped: result.skipped,
        blockedPersonalAuthIds: result.blockedPersonalAuthIds,
        errors: result.errors,
      };
    } catch (err) {
      return {
        created: 0,
        skipped: 0,
        blockedPersonalAuthIds: [],
        errors: [err instanceof Error ? err.message : 'Network error syncing KVSR PDF roster.'],
      };
    }
  };

  const clearAndResyncKvsrRosterToDb = async (pdfFile?: File): Promise<{
    cleared: number;
    created: number;
    skipped: number;
    blockedPersonalAuthIds: string[];
    errors: string[];
  }> => {
    if (!currentUserRecord || currentUserRecord.role !== 'admin') {
      return {
        cleared: 0,
        created: 0,
        skipped: 0,
        blockedPersonalAuthIds: [],
        errors: ['Only College Admin can clear all students and add from PDF.'],
      };
    }

    const adminUid = data.institute.adminUid || currentUserRecord.uid;
    try {
      const { canonical, sourceLabel } = await loadCanonicalPdfRoster(pdfFile);
      if (canonical.length === 0) {
        return {
          cleared: 0,
          created: 0,
          skipped: 0,
          blockedPersonalAuthIds: [],
          errors: ['No valid student entries could be extracted from the PDF.'],
        };
      }
      const rows: CsvStudentRow[] = canonical.map((entry) => ({
        fullName: entry.fullName,
        studentId: entry.studentId,
        defaultPassword: entry.defaultPassword || DEFAULT_STUDENT_PASSWORD,
        rollNo: entry.rollNo,
        batchName: entry.batchName,
      }));

      // 1. Collect all student UIDs currently stored in Firestore + local state
      const isBootstrap = isBootstrapAdminEmail(currentUserRecord.email);
      const usersSnap = await getDocs(
        isBootstrap
          ? query(collection(db, 'users'), where('instituteId', '==', data.institute.id))
          : query(collection(db, 'users'), where('instituteAdminUid', '==', adminUid))
      );
      const studentUids = new Set<string>();
      for (const d of usersSnap.docs) {
        const u = d.data() as UserProfile;
        if (u.role === 'student') studentUids.add(u.uid || d.id);
      }
      for (const u of data.users) {
        if (u.role === 'student') studentUids.add(u.uid);
      }
      const studentUidList = Array.from(studentUids);

      // 2. Delete all student profiles, private PII docs, and leaderboard docs in safe Firestore batches
      const deleteRefs = studentUidList.flatMap((uid) => [
        doc(db, 'users', uid),
        doc(db, 'users', uid, 'private', 'pii'),
        doc(db, 'leaderboard', uid),
      ]);
      for (let i = 0; i < deleteRefs.length; i += 150) {
        const chunk = deleteRefs.slice(i, i + 150);
        const wb = writeBatch(db);
        for (const ref of chunk) {
          wb.delete(ref);
        }
        await wb.commit();
      }

      // 3. Clear student UID references across batches, quizzes, assignments & announcements
      const [bSnap, qSnap, aSnap, annSnap] = await Promise.all([
        getDocs(query(collection(db, 'batches'), where('instituteAdminUid', '==', adminUid))),
        getDocs(query(collection(db, 'quizzes'), where('instituteAdminUid', '==', adminUid))),
        getDocs(query(collection(db, 'assignments'), where('instituteAdminUid', '==', adminUid))),
        getDocs(query(collection(db, 'announcements'), where('instituteAdminUid', '==', adminUid))),
      ]);

      const clearTasks: Array<() => Promise<void>> = [];
      for (const d of bSnap.docs) {
        clearTasks.push(() => updateDoc(d.ref, { studentIds: [] }).catch(() => {}));
      }
      for (const d of qSnap.docs) {
        clearTasks.push(() => updateDoc(d.ref, { allowedStudentIds: [] }).catch(() => {}));
      }
      for (const d of aSnap.docs) {
        clearTasks.push(() => updateDoc(d.ref, { targetStudentIds: [] }).catch(() => {}));
      }
      for (const d of annSnap.docs) {
        clearTasks.push(() => updateDoc(d.ref, { targetStudentIds: [] }).catch(() => {}));
      }
      for (let i = 0; i < clearTasks.length; i += 20) {
        await Promise.all(clearTasks.slice(i, i + 20).map((fn) => fn()));
      }

      clearFastCacheSnapshot(`${data.institute.id}_${currentUserRecord.uid}`);

      const staffOnlyUsers = data.users.filter((u) => u.role !== 'student');
      const clearedBatches = data.batches.map((b) => ({ ...b, studentIds: [] }));
      setData((prev) => ({
        ...prev,
        users: prev.users.filter((u) => u.role !== 'student'),
        batches: prev.batches.map((b) => ({ ...b, studentIds: [] })),
        quizzes: prev.quizzes.map((q) => ({ ...q, allowedStudentIds: [] })),
        assignments: prev.assignments.map((a) => ({ ...a, targetStudentIds: [] })),
        announcements: prev.announcements.map((an) => ({ ...an, targetStudentIds: [] })),
      }));
      setLeaderboardEntries((prev) => prev.filter((e) => !studentUids.has(e.uid)));

      // 4. Re-provision all students parsed from PDF with WELCOME123 & Pending First Login
      const provisionRes = await bulkCreateStudents(rows, {
        overrideUsers: staffOnlyUsers,
        overrideBatches: clearedBatches,
        forceFirstLogin: true,
      });

      await appendAuditLog(
        'KVSR_ROSTER_CLEARED_AND_RESYNCED',
        `Cleared ${studentUidList.length} students and provisioned ${provisionRes.created.length} accounts from ${sourceLabel} with ${DEFAULT_STUDENT_PASSWORD} (first login).`
      );

      return {
        cleared: studentUidList.length,
        created: provisionRes.created.length,
        skipped: provisionRes.skipped,
        blockedPersonalAuthIds: provisionRes.blockedPersonalAuthIds,
        errors: provisionRes.errors,
      };
    } catch (err) {
      return {
        cleared: 0,
        created: 0,
        skipped: 0,
        blockedPersonalAuthIds: [],
        errors: [err instanceof Error ? err.message : 'Failed clearing and adding students from PDF.'],
      };
    }
  };

  const verifyKvsrRosterAgainstPdf = async (
    pdfFile?: File
  ): Promise<{ plan?: RosterReconciliationPlan; sourceLabel?: string; error?: string }> => {
    if (!currentUserRecord || (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher')) {
      return { error: 'Only institute staff can verify the student roster.' };
    }

    const adminUid = data.institute.adminUid || currentUserRecord.instituteAdminUid || currentUserRecord.uid;
    try {
      const { canonical, sourceLabel } = await loadCanonicalPdfRoster(pdfFile);
      if (canonical.length === 0) {
        return { error: 'Could not extract any valid student IDs or roll numbers from the PDF.' };
      }

      const isBootstrap = isBootstrapAdminEmail(currentUserRecord.email);
      const usersSnap = await getDocs(
        isBootstrap
          ? query(collection(db, 'users'), where('instituteId', '==', data.institute.id))
          : query(collection(db, 'users'), where('instituteAdminUid', '==', adminUid))
      );
      const liveStudents = usersSnap.docs
        .map((d) => d.data() as UserProfile)
        .filter((u) => u.role === 'student');

      const plan = planRosterReconciliation(liveStudents, canonical);
      return { plan, sourceLabel };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : 'Failed verifying student roster against PDF.',
      };
    }
  };

  const reconcileKvsrRosterWithPdf = async (
    plan: RosterReconciliationPlan
  ): Promise<{
    added: number;
    updated: number;
    removed: number;
    blockedPersonalAuthIds: string[];
    errors: string[];
  }> => {
    if (!currentUserRecord || (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher')) {
      return {
        added: 0,
        updated: 0,
        removed: 0,
        blockedPersonalAuthIds: [],
        errors: ['Only institute staff can reconcile the student roster.'],
      };
    }

    const errors: string[] = [];
    let removed = 0;
    let updated = 0;
    const removedUidSet = new Set<string>();
    const adminUid = data.institute.adminUid || currentUserRecord.instituteAdminUid || currentUserRecord.uid;

    try {
      if (plan.extras.length > 0) {
        if (currentUserRecord.role !== 'admin') {
          errors.push(`${plan.extras.length} extra student account(s) require College Admin approval to remove.`);
        } else {
          const extraUids = plan.extras.map((e) => e.current.uid);
          const deleteRefs = extraUids.flatMap((uid) => [
            doc(db, 'users', uid),
            doc(db, 'users', uid, 'private', 'pii'),
            doc(db, 'leaderboard', uid),
          ]);
          for (let i = 0; i < deleteRefs.length; i += 150) {
            const chunk = deleteRefs.slice(i, i + 150);
            const wb = writeBatch(db);
            for (const ref of chunk) wb.delete(ref);
            await wb.commit();
          }
          for (const uid of extraUids) removedUidSet.add(uid);
          removed = extraUids.length;

          const stripTasks: Array<() => Promise<void>> = [];
          for (const b of data.batches) {
            if ((b.studentIds || []).some((id) => removedUidSet.has(id))) {
              stripTasks.push(() =>
                updateDoc(doc(db, 'batches', b.id), {
                  studentIds: (b.studentIds || []).filter((id) => !removedUidSet.has(id)),
                }).catch(() => {})
              );
            }
          }
          for (const q of data.quizzes) {
            if ((q.allowedStudentIds || []).some((id) => removedUidSet.has(id))) {
              stripTasks.push(() =>
                updateDoc(doc(db, 'quizzes', q.id), {
                  allowedStudentIds: (q.allowedStudentIds || []).filter((id) => !removedUidSet.has(id)),
                }).catch(() => {})
              );
            }
          }
          for (const a of data.assignments) {
            if ((a.targetStudentIds || []).some((id) => removedUidSet.has(id))) {
              stripTasks.push(() =>
                updateDoc(doc(db, 'assignments', a.id), {
                  targetStudentIds: (a.targetStudentIds || []).filter((id) => !removedUidSet.has(id)),
                }).catch(() => {})
              );
            }
          }
          for (const an of data.announcements) {
            if ((an.targetStudentIds || []).some((id) => removedUidSet.has(id))) {
              stripTasks.push(() =>
                updateDoc(doc(db, 'announcements', an.id), {
                  targetStudentIds: (an.targetStudentIds || []).filter((id) => !removedUidSet.has(id)),
                }).catch(() => {})
              );
            }
          }
          for (let i = 0; i < stripTasks.length; i += 20) {
            await Promise.all(stripTasks.slice(i, i + 20).map((fn) => fn()));
          }
        }
      }

      const updatedMap = new Map<string, { fullName: string; rollNo: string }>();
      for (let i = 0; i < plan.misplaced.length; i += 20) {
        const chunk = plan.misplaced.slice(i, i + 20);
        await Promise.all(
          chunk.map(async (item) => {
            try {
              await updateDoc(doc(db, 'users', item.current.uid), {
                fullName: item.expected.fullName,
                rollNo: item.expected.rollNo,
              });
              updatedMap.set(item.current.uid, {
                fullName: item.expected.fullName,
                rollNo: item.expected.rollNo,
              });
              updated += 1;
            } catch (err) {
              errors.push(
                `Failed updating ${item.expected.studentId}: ${err instanceof Error ? err.message : String(err)}`
              );
            }
          })
        );
      }

      const cleanedUsers = data.users
        .filter((u) => !removedUidSet.has(u.uid))
        .map((u) => {
          const patch = updatedMap.get(u.uid);
          return patch ? { ...u, fullName: patch.fullName, rollNo: patch.rollNo } : u;
        });

      const cleanedBatches = data.batches.map((b) => ({
        ...b,
        studentIds: (b.studentIds || []).filter((id) => !removedUidSet.has(id)),
      }));

      if (removed > 0 || updated > 0) {
        setData((prev) => ({
          ...prev,
          users: prev.users
            .filter((u) => !removedUidSet.has(u.uid))
            .map((u) => {
              const patch = updatedMap.get(u.uid);
              return patch ? { ...u, fullName: patch.fullName, rollNo: patch.rollNo } : u;
            }),
          batches: prev.batches.map((b) => ({
            ...b,
            studentIds: (b.studentIds || []).filter((id) => !removedUidSet.has(id)),
          })),
          quizzes: prev.quizzes.map((q) => ({
            ...q,
            allowedStudentIds: (q.allowedStudentIds || []).filter((id) => !removedUidSet.has(id)),
          })),
          assignments: prev.assignments.map((a) => ({
            ...a,
            targetStudentIds: (a.targetStudentIds || []).filter((id) => !removedUidSet.has(id)),
          })),
          announcements: prev.announcements.map((an) => ({
            ...an,
            targetStudentIds: (an.targetStudentIds || []).filter((id) => !removedUidSet.has(id)),
          })),
        }));
        if (removed > 0) {
          setLeaderboardEntries((prev) => prev.filter((e) => !removedUidSet.has(e.uid)));
        }
      }

      let added = 0;
      let blockedPersonalAuthIds: string[] = [];
      if (plan.missing.length > 0) {
        const missingRows: CsvStudentRow[] = plan.missing.map((m) => ({
          fullName: m.fullName,
          studentId: m.studentId,
          defaultPassword: m.defaultPassword || DEFAULT_STUDENT_PASSWORD,
          rollNo: m.rollNo,
          batchName: m.batchName,
        }));
        const prov = await bulkCreateStudents(missingRows, {
          overrideUsers: cleanedUsers,
          overrideBatches: cleanedBatches,
          forceFirstLogin: true,
        });
        added = prov.created.length;
        blockedPersonalAuthIds = prov.blockedPersonalAuthIds;
        errors.push(...prov.errors);
      }

      clearFastCacheSnapshot(`${data.institute.id}_${adminUid}`);
      await appendAuditLog(
        'KVSR_ROSTER_VERIFIED_RECONCILED',
        `PDF verification applied: added ${added}, updated ${updated}, removed ${removed}.`
      );

      return { added, updated, removed, blockedPersonalAuthIds, errors };
    } catch (err) {
      return {
        added: 0,
        updated,
        removed,
        blockedPersonalAuthIds: [],
        errors: [err instanceof Error ? err.message : 'Failed reconciling student roster with PDF.'],
      };
    }
  };

  const resetStudentPassword = async (studentUid: string): Promise<string | null> => {
    const newPw = DEFAULT_STUDENT_PASSWORD;
    const target = data.users.find((u) => u.uid === studentUid);
    let authUpdated = false;

    if (target?.studentId) {
      const syntheticEmail = studentIdToSyntheticEmail(target.studentId);
      const { secondaryAuth, cleanup } = getSecondaryAppAndAuth();
      try {
        for (const candidate of getLegacyKvsrDefaultPasswords(target.studentId)) {
          try {
            const cred = await signInWithEmailAndPassword(secondaryAuth, syntheticEmail, candidate);
            if (candidate !== newPw) {
              await updatePassword(cred.user, newPw);
            }
            authUpdated = true;
            break;
          } catch {
            // Try next candidate
          }
        }
        await signOut(secondaryAuth).catch(() => {});
      } finally {
        await cleanup();
      }
    }

    try {
      await updateDoc(doc(db, 'users', studentUid), { onboardingComplete: false });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${studentUid}`);
    }
    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.uid === studentUid
          ? { ...u, defaultPassword: newPw, passwordChanged: false, onboardingComplete: false }
          : u
      ),
    }));
    await appendAuditLog(
      'PASSWORD_RESET',
      `Re-enabled first-login onboarding (${newPw}) for student ${studentUid}`,
      studentUid
    );
    addToast(
      authUpdated ? 'success' : 'info',
      authUpdated
        ? `Reset ${target?.studentId} password to ${newPw} and enabled first-login onboarding.`
        : 'First-login onboarding re-enabled in Firestore. If the student set a personal passcode in Firebase Auth, remove their Auth user in Firebase Console to reset login password to WELCOME123.'
    );
    return newPw;
  };

  const toggleStudentDisabled = async (studentUid: string) => {
    const target = data.users.find((u) => u.uid === studentUid);
    if (!target) return;
    const nextDisabled = !target.disabled;
    try {
      await updateDoc(doc(db, 'users', studentUid), { disabled: nextDisabled });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${studentUid}`);
    }
    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === studentUid ? { ...u, disabled: nextDisabled } : u)),
    }));
    await appendAuditLog(
      nextDisabled ? 'STUDENT_DISABLED' : 'STUDENT_ENABLED',
      `${nextDisabled ? 'Disabled' : 'Enabled'} student ${target.fullName} (${target.studentId})`,
      studentUid
    );
  };

  const moveStudentBatch = async (studentUid: string, batchIds: string[]) => {
    const teacherIds = Array.from(
      new Set(
        data.batches
          .filter((b) => batchIds.includes(b.id))
          .flatMap((b) => b.teacherIds)
      )
    );
    try {
      await updateDoc(doc(db, 'users', studentUid), { batchIds, teacherIds });
      for (const bid of batchIds) {
        await syncNewStudentsToBatchResources(bid, [studentUid]);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${studentUid}`);
    }
    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === studentUid ? { ...u, batchIds, teacherIds } : u)),
    }));
    await appendAuditLog('STUDENT_BATCH_MOVED', `Updated batch assignments for student ${studentUid}`, studentUid);
  };

  const deleteStudentAccount = async (studentUid: string) => {
    const target = data.users.find((u) => u.uid === studentUid);
    try {
      await deleteDoc(doc(db, 'users', studentUid));
      await deleteDoc(doc(db, 'users', studentUid, 'private', 'pii')).catch(() => {});
      for (const b of data.batches.filter((b) => (b.studentIds || []).includes(studentUid))) {
        await updateDoc(doc(db, 'batches', b.id), {
          studentIds: (b.studentIds || []).filter((id) => id !== studentUid),
        }).catch(() => {});
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${studentUid}`);
    }
    setData((prev) => ({
      ...prev,
      users: prev.users.filter((u) => u.uid !== studentUid),
    }));
    await appendAuditLog('STUDENT_DELETED', `Removed student ${target?.fullName || studentUid}`, studentUid);
  };

  const createTeacherAccount = async (payload: {
    fullName: string;
    email: string;
    password?: string;
    batchIds: string[];
  }): Promise<{ teacher?: UserProfile; error?: string; warning?: string }> => {
    if (!currentUserRecord || currentUserRecord.role !== 'admin') {
      return { error: 'Only Institute Admins can create teacher accounts.' };
    }
    const cleanEmail = payload.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { error: 'Enter a valid faculty email address.' };
    }
    const nowIso = new Date().toISOString();
    const inviteId = emailToStaffInviteId(cleanEmail);
    const trimmedPassword = (payload.password || '').trim();

    let uid = '';
    let authPasswordEnabled = Boolean(trimmedPassword);

    if (trimmedPassword) {
      const { secondaryAuth, cleanup } = getSecondaryAppAndAuth();
      try {
        const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, trimmedPassword);
        uid = cred.user.uid;
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        if (raw.includes('auth/operation-not-allowed')) {
          authPasswordEnabled = false;
        } else {
          await cleanup();
          return { error: formatAuthError(err, 'Failed to create teacher account.') };
        }
      } finally {
        await cleanup();
      }
    }

    if (!authPasswordEnabled) {
      const inviteDoc: StaffInviteDoc = {
        id: inviteId,
        email: cleanEmail,
        fullName: (payload.fullName.trim() || formatTeacherDisplayName(cleanEmail)).slice(0, 80),
        instituteId: data.institute.id,
        instituteAdminUid: data.institute.adminUid,
        batchIds: payload.batchIds,
        createdBy: currentUserRecord.uid,
        createdAt: nowIso,
      };
      try {
        await setDoc(doc(db, 'staffInvites', inviteId), inviteDoc);
        setStaffInvites((prev) => {
          const filtered = prev.filter((inv) => inv.id !== inviteId);
          return [inviteDoc, ...filtered];
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `staffInvites/${inviteId}`);
      }
      await appendAuditLog('TEACHER_INVITED', `Enabled Google Sign-In invite for faculty ${cleanEmail}`, inviteId);
      return {
        warning: `Google Sign-In enabled for ${cleanEmail}. They can now select "Faculty / Teacher" and click "Continue with Google".`,
      };
    }

    const teacher: UserProfile = {
      uid,
      role: 'teacher',
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      fullName: payload.fullName.trim().slice(0, 80),
      displayName: payload.fullName.trim().slice(0, 30),
      email: cleanEmail,
      avatarColor: '#0F766E',
      preferredLanguage: 'en',
      onboardingComplete: true,
      disabled: false,
      batchIds: payload.batchIds,
      xp: 0,
      streak: 0,
      badges: [],
      createdAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'users', uid), stripUserPii(teacher));
      await setDoc(doc(db, 'users', uid, 'private', 'pii'), {
        uid,
        instituteId: data.institute.id,
        instituteAdminUid: data.institute.adminUid,
        email: cleanEmail,
      });
      for (const bid of payload.batchIds) {
        const targetBatch = data.batches.find((b) => b.id === bid);
        if (targetBatch) {
          const nextTeachers = Array.from(new Set([...targetBatch.teacherIds, uid]));
          await updateDoc(doc(db, 'batches', bid), { teacherIds: nextTeachers });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }

    setData((prev) => ({
      ...prev,
      users: [...prev.users, teacher],
      batches: prev.batches.map((b) =>
        payload.batchIds.includes(b.id)
          ? { ...b, teacherIds: Array.from(new Set([...b.teacherIds, uid])) }
          : b
      ),
    }));
    await appendAuditLog('TEACHER_CREATED', `Created teacher account for ${teacher.fullName}`, uid);
    return { teacher };
  };

  const createBatch = async (payload: {
    name: string;
    subjects: string[];
    chapters: string[];
    teacherIds: string[];
  }): Promise<Batch> => {
    const batch: Batch = {
      id: `batch_${Date.now()}`,
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      name: payload.name.trim(),
      subjects: payload.subjects,
      chapters: payload.chapters,
      teacherIds: payload.teacherIds,
      studentIds: [],
      createdAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'batches', batch.id), stripUndefinedDeep(batch));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `batches/${batch.id}`);
    }
    setData((prev) => ({ ...prev, batches: [...prev.batches, batch] }));
    await appendAuditLog('BATCH_CREATED', `Created batch ${batch.name}`, batch.id);
    return batch;
  };

  const updateBatch = async (batchId: string, patch: Partial<Batch>) => {
    try {
      await updateDoc(doc(db, 'batches', batchId), stripUndefinedDeep(patch));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `batches/${batchId}`);
    }
    setData((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batchId ? { ...b, ...patch } : b)),
    }));
  };

  const updateInstituteSettings = async (patch: Partial<Institute>) => {
    try {
      await updateDoc(doc(db, 'institutes', data.institute.id), stripUndefinedDeep(patch));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `institutes/${data.institute.id}`);
    }
    setData((prev) => ({ ...prev, institute: { ...prev.institute, ...patch } }));
    await appendAuditLog('INSTITUTE_SETTINGS_UPDATED', 'Updated institute branding and security policies.');
  };

  const saveQuiz = async (quiz: Quiz) => {
    const batchTargets = quiz.allowedBatchIds?.length ? resolveBatchTargets(quiz.allowedBatchIds) : null;
    const enrichedQuiz: Quiz = stripUndefinedDeep({
      ...quiz,
      title: quiz.title.slice(0, 160),
      teacherIds: quiz.teacherIds?.length
        ? quiz.teacherIds
        : batchTargets?.teacherIds ?? (currentUserRecord?.role === 'teacher' ? [currentUserRecord.uid] : []),
      allowedStudentIds: quiz.allowedStudentIds?.length
        ? quiz.allowedStudentIds
        : batchTargets?.studentIds,
    });
    try {
      await setDoc(doc(db, 'quizzes', enrichedQuiz.id), enrichedQuiz);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `quizzes/${enrichedQuiz.id}`);
    }
    setData((prev) => {
      const exists = prev.quizzes.some((q) => q.id === enrichedQuiz.id);
      return {
        ...prev,
        quizzes: exists ? prev.quizzes.map((q) => (q.id === enrichedQuiz.id ? enrichedQuiz : q)) : [enrichedQuiz, ...prev.quizzes],
      };
    });
  };

  const recordAttempt = async (attempt: Attempt) => {
    const xpGain = computeAttemptXpGain(attempt);
    const enrichedAttempt: Attempt = stripUndefinedDeep({
      ...attempt,
      quizTitle: (attempt.quizTitle || 'Quiz').slice(0, 160),
      timeTakenSec: Math.max(0, Math.round(attempt.timeTakenSec)),
      xpEarned: typeof attempt.xpEarned === 'number' ? Math.round(attempt.xpEarned) : xpGain,
      teacherIds:
        attempt.teacherIds && attempt.teacherIds.length > 0
          ? attempt.teacherIds
          : currentUserRecord?.teacherIds || [],
    });

    try {
      await setDoc(doc(db, 'attempts', enrichedAttempt.id), enrichedAttempt);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attempts/${enrichedAttempt.id}`);
    }

    const nextAttempts = [enrichedAttempt, ...data.attempts];
    setData((prev) => ({ ...prev, attempts: nextAttempts }));

    const targetUser = effectiveUsers.find((u) => u.uid === enrichedAttempt.userId);
    if (targetUser && targetUser.role === 'student') {
      const wonBattle = isBattleWinAttempt(enrichedAttempt);
      const prevSummary = computeStudentLevelingSummary(
        0,
        data.attempts.filter((a) => a.userId === targetUser.uid),
        targetUser.battleWins ?? 0
      );
      const nextSummary = computeStudentLevelingSummary(
        0,
        nextAttempts.filter((a) => a.userId === targetUser.uid),
        (targetUser.battleWins ?? 0) + (wonBattle ? 1 : 0)
      );
      const bestPerformanceDelta = Math.max(0, nextSummary.totalXp - prevSummary.totalXp);
      const updatedTargetUser: UserProfile = {
        ...targetUser,
        xp: Math.max(targetUser.xp + bestPerformanceDelta, nextSummary.totalXp),
        battleWins: (targetUser.battleWins ?? 0) + (wonBattle ? 1 : 0),
      };
      const lbEntry = stripUndefinedDeep(
        buildLeaderboardRecordForUser(updatedTargetUser, nextAttempts, data.institute.code)
      );
      await setDoc(doc(db, 'leaderboard', targetUser.uid), lbEntry).catch((err) => {
        console.warn('Leaderboard sync failed:', err);
      });
    }
  };

  const saveAttemptFacultyReview = async (attemptId: string, review: FacultyReview) => {
    const targetAttempt = data.attempts.find((a) => a.id === attemptId);
    const cleanReview = stripUndefinedDeep(review);
    try {
      await updateDoc(doc(db, 'attempts', attemptId), { facultyReview: cleanReview });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `attempts/${attemptId}`);
    }

    const notif: NotificationItem | null = targetAttempt
      ? {
          id: `notif_rev_${Date.now()}`,
          instituteId: data.institute.id,
          instituteAdminUid: data.institute.adminUid,
          userId: targetAttempt.userId,
          title: `Respected Faculty Review: ${targetAttempt.quizTitle || 'Quiz Attempt'}`.slice(0, 140),
          message: `${review.reviewerName} rated your attempt "${review.rating}": ${review.comment.slice(0, 120)}`,
          read: false,
          createdAt: new Date().toISOString(),
        }
      : null;

    if (notif) {
      await persistNotifications([notif]);
    }

    setData((prev) => ({
      ...prev,
      attempts: prev.attempts.map((a) => (a.id === attemptId ? { ...a, facultyReview: cleanReview } : a)),
      notifications: notif ? [notif, ...prev.notifications] : prev.notifications,
    }));
    await appendAuditLog(
      'FACULTY_REVIEW_SAVED',
      `Saved ${review.rating} faculty review on attempt ${attemptId}`,
      attemptId
    );
  };

  const createQuizShare = async (
    quiz: Quiz,
    visibility: QuizShare['visibility'],
    batchIds?: string[],
    studentIds?: string[]
  ): Promise<QuizShare> => {
    const code = quiz.shareCode || generateShareCode(6);
    const updatedQuiz: Quiz = {
      ...quiz,
      visibility,
      shareCode: code,
      allowedBatchIds: batchIds,
      allowedStudentIds: studentIds,
    };
    await saveQuiz(updatedQuiz);

    const existingShare = data.shares.find((s) => s.quizId === quiz.id);
    if (existingShare) {
      const patched = { ...existingShare, visibility, allowedBatchIds: batchIds, allowedStudentIds: studentIds };
      setData((prev) => ({
        ...prev,
        shares: prev.shares.map((s) => (s.id === existingShare.id ? patched : s)),
      }));
      return patched;
    }

    const share: QuizShare = stripUndefinedDeep({
      id: `share_${Date.now()}`,
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      quizId: quiz.id,
      quizTitle: quiz.title.slice(0, 160),
      ownerId: currentUserRecord?.uid || quiz.ownerId,
      code,
      visibility,
      allowedBatchIds: batchIds,
      allowedStudentIds: studentIds,
      attemptCount: 0,
      avgScore: 0,
      attemptors: [],
      createdAt: new Date().toISOString(),
    });
    try {
      await setDoc(doc(db, 'shares', share.id), share);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shares/${share.id}`);
    }
    setData((prev) => ({ ...prev, shares: [share, ...prev.shares] }));
    return share;
  };

  const recordShareAttempt = async (shareId: string, scorePct: number) => {
    if (!currentUserRecord) return;
    const existing = data.shares.find((s) => s.id === shareId);
    if (!existing) return;
    const count = existing.attemptCount + 1;
    const avg = Math.round(((existing.avgScore * existing.attemptCount) + scorePct) / count);
    try {
      await updateDoc(doc(db, 'shares', shareId), { attemptCount: count, avgScore: avg });
    } catch (err) {
      console.warn('Share stats update skipped:', err);
    }
    setData((prev) => ({
      ...prev,
      shares: prev.shares.map((s) =>
        s.id === shareId
          ? {
              ...s,
              attemptCount: count,
              avgScore: avg,
              attemptors: [
                {
                  userId: currentUserRecord.uid,
                  displayName: currentUserRecord.displayName || currentUserRecord.fullName,
                  score: scorePct,
                  attemptedAt: new Date().toISOString(),
                },
                ...s.attemptors,
              ],
            }
          : s
      ),
    }));
  };

  const saveFlashcards = async (cards: Flashcard[]) => {
    setData((prev) => ({ ...prev, flashcards: [...cards, ...prev.flashcards] }));
    for (const c of cards) {
      await setDoc(doc(db, 'flashcards', c.id), stripUndefinedDeep(c)).catch(() => {});
    }
  };

  const updateFlashcard = async (cardId: string, patch: Partial<Flashcard>) => {
    setData((prev) => ({
      ...prev,
      flashcards: prev.flashcards.map((c) => (c.id === cardId ? { ...c, ...patch } : c)),
    }));
    await updateDoc(doc(db, 'flashcards', cardId), stripUndefinedDeep(patch)).catch(() => {});
  };

  const toggleBookmark = async (item: BookmarkItem) => {
    setData((prev) => {
      const exists = prev.bookmarks.some((b) => b.question.id === item.question.id && b.userId === item.userId);
      return {
        ...prev,
        bookmarks: exists
          ? prev.bookmarks.filter((b) => !(b.question.id === item.question.id && b.userId === item.userId))
          : [item, ...prev.bookmarks],
      };
    });
  };

  const updateBookmarkNote = async (id: string, note: string) => {
    setData((prev) => ({
      ...prev,
      bookmarks: prev.bookmarks.map((b) => (b.id === id ? { ...b, note } : b)),
    }));
  };

  const createAssignment = async (assignment: Assignment) => {
    const targets = resolveBatchTargets(assignment.batchIds);
    const enrichedAssignment: Assignment = stripUndefinedDeep({
      ...assignment,
      title: assignment.title.slice(0, 160),
      teacherIds: Array.from(new Set([...(assignment.teacherIds || []), ...targets.teacherIds, assignment.createdBy])),
      targetStudentIds: Array.from(new Set([...(assignment.targetStudentIds || []), ...targets.studentIds])),
    });

    try {
      await setDoc(doc(db, 'assignments', enrichedAssignment.id), enrichedAssignment);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `assignments/${enrichedAssignment.id}`);
    }

    const newNotifs: NotificationItem[] = (enrichedAssignment.targetStudentIds || []).map((stuUid) => ({
      id: `notif_${Date.now()}_${stuUid.slice(0, 12)}`,
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      userId: stuUid,
      title: `New Assignment: ${enrichedAssignment.title}`.slice(0, 140),
      message: enrichedAssignment.noDeadline
        ? `No last date (Unlimited adaptive attempts) · Time limit: ${enrichedAssignment.timeLimitMin} min.`
        : `Due ${new Date(enrichedAssignment.dueAt).toLocaleDateString()}. Time limit: ${enrichedAssignment.timeLimitMin} min.`,
      read: false,
      createdAt: new Date().toISOString(),
    }));
    await persistNotifications(newNotifs);

    setData((prev) => ({
      ...prev,
      assignments: [enrichedAssignment, ...prev.assignments],
      notifications: [...newNotifs, ...prev.notifications],
    }));
    await appendAuditLog('ASSIGNMENT_CREATED', `Created assignment "${enrichedAssignment.title}"`, enrichedAssignment.id);
  };

  const submitAssignment = async (submission: Submission) => {
    const enrichedSubmission: Submission = stripUndefinedDeep({
      ...submission,
      timeTakenSec: Math.max(0, Math.round(submission.timeTakenSec)),
      teacherIds:
        submission.teacherIds && submission.teacherIds.length > 0
          ? submission.teacherIds
          : currentUserRecord?.teacherIds || [],
    });
    try {
      await setDoc(doc(db, 'submissions', enrichedSubmission.id), enrichedSubmission);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `submissions/${enrichedSubmission.id}`);
    }
    setData((prev) => {
      const exists = prev.submissions.some((s) => s.id === enrichedSubmission.id);
      return {
        ...prev,
        submissions: exists
          ? prev.submissions.map((s) => (s.id === enrichedSubmission.id ? enrichedSubmission : s))
          : [enrichedSubmission, ...prev.submissions],
      };
    });
  };

  const updateSubmission = async (submissionId: string, patch: Partial<Submission>) => {
    const cleanPatch = stripUndefinedDeep(patch);
    try {
      await updateDoc(doc(db, 'submissions', submissionId), cleanPatch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `submissions/${submissionId}`);
    }
    setData((prev) => ({
      ...prev,
      submissions: prev.submissions.map((s) => (s.id === submissionId ? { ...s, ...cleanPatch } : s)),
    }));
  };

  const addQuestionToBank = async (item: QuestionBankItem) => {
    const cleanItem = stripUndefinedDeep(item);
    try {
      await setDoc(doc(db, 'questionBank', cleanItem.id), cleanItem);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `questionBank/${cleanItem.id}`);
    }
    setData((prev) => ({ ...prev, questionBank: [cleanItem, ...prev.questionBank] }));
  };

  const createAnnouncement = async (ann: Announcement) => {
    const batchIds = ann.batchId ? [ann.batchId] : data.batches.map((b) => b.id);
    const targets = resolveBatchTargets(batchIds);
    const enrichedAnn: Announcement = stripUndefinedDeep({
      ...ann,
      title: ann.title.slice(0, 140),
      body: ann.body.slice(0, 2000),
      authorName: ann.authorName.slice(0, 80),
      teacherIds: Array.from(new Set([...(ann.teacherIds || []), ...targets.teacherIds, ann.authorId])),
      targetStudentIds: Array.from(new Set([...(ann.targetStudentIds || []), ...targets.studentIds])),
    });
    try {
      await setDoc(doc(db, 'announcements', enrichedAnn.id), enrichedAnn);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `announcements/${enrichedAnn.id}`);
    }

    const notifs: NotificationItem[] = (enrichedAnn.targetStudentIds || []).map((stuUid) => ({
      id: `notif_ann_${Date.now()}_${stuUid.slice(0, 12)}`,
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      userId: stuUid,
      title: enrichedAnn.title,
      message: enrichedAnn.body.slice(0, 120),
      read: false,
      createdAt: enrichedAnn.createdAt,
    }));
    await persistNotifications(notifs);

    setData((prev) => ({
      ...prev,
      announcements: [enrichedAnn, ...prev.announcements],
      notifications: [...notifs, ...prev.notifications],
    }));
  };

  const markNotificationRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (err) {
      console.warn(`markNotificationRead failed (${id}):`, err);
    }
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  };

  const saveStudyDoc = async (studyDoc: StudyDoc) => {
    const exists = data.studyDocs.some((d) => d.id === studyDoc.id);
    const targetBatchIds = studyDoc.batchIds.length > 0 ? studyDoc.batchIds : data.batches.map((b) => b.id);
    const targets = resolveBatchTargets(targetBatchIds);

    const enrichedDoc: StudyDoc = stripUndefinedDeep({
      ...studyDoc,
      title: studyDoc.title.slice(0, 160),
      fileName: studyDoc.fileName.slice(0, 160),
      uploadedByName: studyDoc.uploadedByName.slice(0, 80),
      teacherIds: Array.from(new Set([...(studyDoc.teacherIds || []), ...targets.teacherIds, studyDoc.uploadedBy])),
      fullSourceText: studyDoc.fullSourceText ? studyDoc.fullSourceText.slice(0, 150000) : undefined,
    });

    try {
      await setDoc(doc(db, 'studyDocs', enrichedDoc.id), enrichedDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `studyDocs/${enrichedDoc.id}`);
    }

    const createdNotifs: NotificationItem[] =
      !exists && enrichedDoc.published
        ? targets.studentIds.map((stuUid) => ({
            id: `notif_doc_${Date.now()}_${stuUid.slice(0, 12)}`,
            instituteId: data.institute.id,
            instituteAdminUid: data.institute.adminUid,
            userId: stuUid,
            title: `New Topics Ready: ${enrichedDoc.title}`.slice(0, 140),
            message: `${enrichedDoc.topics.length} topics in ${enrichedDoc.subject} are open for study & evaluation.`,
            read: false,
            createdAt: new Date().toISOString(),
          }))
        : [];
    await persistNotifications(createdNotifs);

    setData((prev) => ({
      ...prev,
      studyDocs: exists
        ? prev.studyDocs.map((d) => (d.id === enrichedDoc.id ? enrichedDoc : d))
        : [enrichedDoc, ...prev.studyDocs],
      notifications: [...createdNotifs, ...prev.notifications],
    }));
    await appendAuditLog(
      'STUDY_DOC_SAVED',
      `Saved topic-wise document "${enrichedDoc.title}" (${enrichedDoc.topics.length} topics)`,
      enrichedDoc.id
    );
  };

  const updateStudyDoc = async (docId: string, patch: Partial<StudyDoc>) => {
    const updatedAt = new Date().toISOString();
    const cleanPatch = stripUndefinedDeep({ ...patch, updatedAt });
    try {
      await updateDoc(doc(db, 'studyDocs', docId), cleanPatch);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `studyDocs/${docId}`);
    }
    setData((prev) => ({
      ...prev,
      studyDocs: prev.studyDocs.map((d) => (d.id === docId ? { ...d, ...cleanPatch } : d)),
    }));
  };

  const deleteStudyDoc = async (docId: string) => {
    const target = data.studyDocs.find((d) => d.id === docId);
    try {
      await deleteDoc(doc(db, 'studyDocs', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `studyDocs/${docId}`);
    }
    setData((prev) => ({
      ...prev,
      studyDocs: prev.studyDocs.filter((d) => d.id !== docId),
    }));
    await appendAuditLog('STUDY_DOC_DELETED', `Deleted study document ${target?.title || docId}`, docId);
  };

  const syncCurriculumToDb = async (
    forceUpdate = false
  ): Promise<{ syncedDocs: number; syncedQuizzes: number; syncedAssignments: number }> => {
    if (!currentUserRecord || (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher')) {
      return { syncedDocs: 0, syncedQuizzes: 0, syncedAssignments: 0 };
    }

    const nowIso = new Date().toISOString();
    let activeBatches = [...data.batches];
    if (activeBatches.length === 0) {
      const starterBatch: Batch = {
        id: 'batch_ibpharm_2026_27',
        instituteId: data.institute.id,
        instituteAdminUid: data.institute.adminUid || currentUserRecord.instituteAdminUid,
        name: 'I B.Pharm (2026-27)',
        subjects: [HAP_SUBJECT_NAME],
        chapters: ALL_HAP_CHAPTER_NAMES,
        teacherIds: currentUserRecord.role === 'teacher' ? [currentUserRecord.uid] : [],
        studentIds: data.users.filter((u) => u.role === 'student').map((u) => u.uid),
        createdAt: nowIso,
      };
      await setDoc(doc(db, 'batches', starterBatch.id), stripUndefinedDeep(starterBatch));
      activeBatches = [starterBatch];
    }

    const batchIds = activeBatches.map((b) => b.id);
    const targets = resolveBatchTargets(batchIds);
    const bundle = buildCanonicalHapSeedBundle({
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid || currentUserRecord.instituteAdminUid,
      staffUid: currentUserRecord.uid,
      staffName: currentUserRecord.displayName || currentUserRecord.fullName || 'KVSR HAP Faculty',
      batchIds,
      teacherIds: targets.teacherIds,
      studentIds: targets.studentIds,
      createdAt: nowIso,
    });

    const existingDocIds = new Set(data.studyDocs.map((d) => d.id));
    const existingQuizIds = new Set(data.quizzes.map((q) => q.id));
    const existingAssignIds = new Set(data.assignments.map((a) => a.id));

    const docsToWrite = bundle.studyDocs.filter((d) => forceUpdate || !existingDocIds.has(d.id));
    const quizzesToWrite = bundle.quizzes.filter((q) => forceUpdate || !existingQuizIds.has(q.id));
    const assignsToWrite = bundle.assignments.filter((a) => forceUpdate || !existingAssignIds.has(a.id));

    // Keep batches enriched with HAP subject + all 6 chapter names
    for (const b of activeBatches) {
      const nextSubjects = Array.from(new Set([...(b.subjects || []), HAP_SUBJECT_NAME])).slice(0, 50);
      const nextChapters = Array.from(new Set([...(b.chapters || []), ...ALL_HAP_CHAPTER_NAMES])).slice(0, 200);
      if (
        nextSubjects.length !== (b.subjects || []).length ||
        nextChapters.length !== (b.chapters || []).length
      ) {
        await updateDoc(doc(db, 'batches', b.id), {
          subjects: nextSubjects,
          chapters: nextChapters,
        }).catch(() => {});
      }
    }

    type WriteOp = { col: 'studyDocs' | 'quizzes' | 'assignments'; id: string; payload: Record<string, unknown> };
    const ops: WriteOp[] = [];

    for (const sd of docsToWrite) {
      const existing = data.studyDocs.find((x) => x.id === sd.id);
      if (existing) {
        ops.push({
          col: 'studyDocs',
          id: sd.id,
          payload: stripUndefinedDeep({
            ...sd,
            uploadedBy: existing.uploadedBy,
            createdAt: existing.createdAt,
            batchIds: Array.from(new Set([...existing.batchIds, ...batchIds])).slice(0, 30),
          }),
        });
      } else {
        ops.push({
          col: 'studyDocs',
          id: sd.id,
          payload: stripUndefinedDeep(sd as unknown as Record<string, unknown>),
        });
      }
    }

    for (const q of quizzesToWrite) {
      const existing = data.quizzes.find((x) => x.id === q.id);
      if (existing) {
        await updateDoc(doc(db, 'quizzes', q.id), {
          allowedBatchIds: Array.from(new Set([...(existing.allowedBatchIds || []), ...batchIds])).slice(0, 30),
          allowedStudentIds: Array.from(new Set([...(existing.allowedStudentIds || []), ...targets.studentIds])).slice(0, 500),
          teacherIds: Array.from(new Set([...(existing.teacherIds || []), ...targets.teacherIds])).slice(0, 50),
        }).catch(() => {});
      } else {
        ops.push({
          col: 'quizzes',
          id: q.id,
          payload: stripUndefinedDeep(q as unknown as Record<string, unknown>),
        });
      }
    }

    for (const a of assignsToWrite) {
      const existing = data.assignments.find((x) => x.id === a.id);
      if (existing) {
        await updateDoc(doc(db, 'assignments', a.id), {
          targetStudentIds: Array.from(new Set([...(existing.targetStudentIds || []), ...targets.studentIds])).slice(0, 500),
          teacherIds: Array.from(new Set([...(existing.teacherIds || []), ...targets.teacherIds])).slice(0, 50),
          noDeadline: true,
        }).catch(() => {});
      } else {
        ops.push({
          col: 'assignments',
          id: a.id,
          payload: stripUndefinedDeep(a as unknown as Record<string, unknown>),
        });
      }
    }

    // Commit new documents in safe Firestore chunks (< 150 ops each)
    for (let i = 0; i < ops.length; i += 150) {
      const chunk = ops.slice(i, i + 150);
      const wb = writeBatch(db);
      for (const op of chunk) {
        wb.set(doc(db, op.col, op.id), op.payload);
      }
      await wb.commit();
    }

    setData((prev) => {
      const mergeById = <T extends { id: string }>(cur: T[], incoming: T[]): T[] => {
        const map = new Map<string, T>();
        for (const item of cur) map.set(item.id, item);
        for (const item of incoming) {
          if (!map.has(item.id) || forceUpdate) map.set(item.id, item);
        }
        return Array.from(map.values());
      };
      return {
        ...prev,
        batches: activeBatches.map((b) => ({
          ...b,
          subjects: Array.from(new Set([...(b.subjects || []), HAP_SUBJECT_NAME])).slice(0, 50),
          chapters: Array.from(new Set([...(b.chapters || []), ...ALL_HAP_CHAPTER_NAMES])).slice(0, 200),
        })),
        studyDocs: mergeById(prev.studyDocs, bundle.studyDocs),
        quizzes: mergeById(prev.quizzes, bundle.quizzes),
        assignments: mergeById(prev.assignments, bundle.assignments),
      };
    });

    if (docsToWrite.length > 0 || quizzesToWrite.length > 0 || assignsToWrite.length > 0) {
      await appendAuditLog(
        'HAP_CURRICULUM_SYNCED',
        `Synced ${docsToWrite.length} HAP chapters, ${quizzesToWrite.length} quizzes, and ${assignsToWrite.length} open no-deadline assignments to Firestore.`
      );
    }

    return {
      syncedDocs: docsToWrite.length,
      syncedQuizzes: quizzesToWrite.length,
      syncedAssignments: assignsToWrite.length,
    };
  };

  // Auto-populate missing canonical 6-PDF HAP chapters, quizzes & open no-deadline assignments for staff once signed in
  useEffect(() => {
    if (!authReady || !currentUserRecord) return;
    if (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher') return;
    if (autoHapSyncAttemptedRef.current === currentUserRecord.uid) return;

    const existingIds = new Set(data.studyDocs.map((d) => d.id));
    const missingAnyChapter = HAP_CHAPTER_SEEDS.some((c) => !existingIds.has(c.docId));
    if (!missingAnyChapter) return;

    const timer = window.setTimeout(() => {
      if (autoHapSyncAttemptedRef.current === currentUserRecord.uid) return;
      autoHapSyncAttemptedRef.current = currentUserRecord.uid;
      syncCurriculumToDb(false).catch((err) => {
        console.warn('Auto HAP curriculum sync skipped:', err);
      });
    }, 900);

    return () => window.clearTimeout(timer);
  }, [authReady, currentUserRecord?.uid, currentUserRecord?.role, data.studyDocs.length, data.batches.length]);

  // Auto-sync canonical 105-student KVSR CSV roster once when Admin signs in and students are missing
  useEffect(() => {
    if (!authReady || !currentUserRecord || currentUserRecord.role !== 'admin' || !firestoreUsersReady) return;
    if (autoRosterSyncAttemptedRef.current === currentUserRecord.uid) return;

    const timer = window.setTimeout(() => {
      if (autoRosterSyncAttemptedRef.current === currentUserRecord.uid) return;
      if (!firestoreUsersLoadedRef.current) return;
      const uniqueKvsrIds = new Set(
        data.users
          .filter((u) => u.role === 'student' && (u.studentId || '').startsWith('KVSR-2026-'))
          .map((u) => (u.studentId || '').trim().toUpperCase())
      );
      if (uniqueKvsrIds.size >= 105) {
        autoRosterSyncAttemptedRef.current = currentUserRecord.uid;
        return;
      }
      autoRosterSyncAttemptedRef.current = currentUserRecord.uid;
      syncKvsrRosterToDb()
        .then((res) => {
          if (res.created > 0) {
            addToast(
              'success',
              `Synced ${res.created} KVSR student accounts (${DEFAULT_STUDENT_PASSWORD}, first login).`
            );
          }
          if (res.blockedPersonalAuthIds.length > 0) {
            addToast(
              'info',
              `${res.blockedPersonalAuthIds.length} student(s) still have an earlier personal password in Firebase Auth. Open Admissions & Roster for details.`
            );
          } else if (res.errors.length > 0) {
            addToast('error', res.errors[0]);
          }
        })
        .catch((err) => {
          console.warn('Auto KVSR roster sync skipped:', err);
        });
    }, 500);

    return () => window.clearTimeout(timer);
  }, [authReady, firestoreUsersReady, currentUserRecord?.uid, currentUserRecord?.role, data.users.length]);

  // Persist instant local fast-cache & (when explicitly enabled) parallel Google Docs + Sheets mirror
  useEffect(() => {
    if (!authReady || !currentUserRecord) return;
    if (
      data.users.length === 0 &&
      data.batches.length === 0 &&
      data.studyDocs.length === 0 &&
      data.quizzes.length === 0
    ) {
      return;
    }

    const cacheTimer = window.setTimeout(() => {
      const cacheScopeId = `${data.institute.id}_${currentUserRecord.uid}`;
      const roleSafeUsers =
        currentUserRecord.role === 'student'
          ? [currentUserRecord]
          : effectiveUsers;

      saveFastCacheSnapshot(cacheScopeId, {
        users: roleSafeUsers,
        batches: data.batches,
        studyDocs: data.studyDocs,
        quizzes: data.quizzes,
        assignments: data.assignments,
        leaderboardEntries,
      });

      if (!autoWorkspaceMirror) return;
      if (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher') return;
      const token = getWorkspaceAccessToken();
      if (!token) return;
      const now = Date.now();
      if (now - lastSheetsSyncAtRef.current < 15000) return;
      lastSheetsSyncAtRef.current = now;
      syncWorkspaceInParallel(token, {
        instituteId: data.institute.id,
        instituteAdminUid: data.institute.adminUid || currentUserRecord.instituteAdminUid || currentUserRecord.uid,
        users: effectiveUsers,
        batches: data.batches,
        studyDocs: data.studyDocs,
        quizzes: data.quizzes,
        assignments: data.assignments,
        leaderboardEntries,
      }).catch(() => {});
    }, 500);

    return () => window.clearTimeout(cacheTimer);
  }, [
    authReady,
    autoWorkspaceMirror,
    currentUserRecord?.uid,
    currentUserRecord?.role,
    data.institute.id,
    data.institute.adminUid,
    effectiveUsers,
    data.batches,
    data.studyDocs,
    data.quizzes,
    data.assignments,
    leaderboardEntries,
  ]);

  const connectGoogleWorkspaceToken = async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'consent' });
      for (const scope of WORKSPACE_SCOPES) {
        provider.addScope(scope);
      }
      const cred = await signInWithPopup(auth, provider);
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      if (!oauthCred?.accessToken) {
        return { ok: false, error: 'Google did not return a Workspace access token.' };
      }
      setWorkspaceAccessToken(oauthCred.accessToken);
      setHasWorkspaceToken(true);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: formatAuthError(err, 'Failed to authorize Google Docs & Sheets.') };
    }
  };

  const syncWorkspaceParallelNow = async (): Promise<{
    sheetsOk: boolean;
    docsOk: boolean;
    error?: string;
  }> => {
    if (!currentUserRecord || (currentUserRecord.role !== 'admin' && currentUserRecord.role !== 'teacher')) {
      return { sheetsOk: false, docsOk: false, error: 'Only college staff can sync Google Docs & Sheets.' };
    }
    const token = getWorkspaceAccessToken();
    if (!token) {
      return {
        sheetsOk: false,
        docsOk: false,
        error: 'Authorize with Google first to sync Google Docs and Google Sheets.',
      };
    }
    lastSheetsSyncAtRef.current = Date.now();
    const res = await syncWorkspaceInParallel(token, {
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid || currentUserRecord.instituteAdminUid || currentUserRecord.uid,
      users: effectiveUsers,
      batches: data.batches,
      studyDocs: data.studyDocs,
      quizzes: data.quizzes,
      assignments: data.assignments,
      leaderboardEntries,
    });
    return {
      sheetsOk: res.sheetsOk,
      docsOk: res.docsOk,
      error: !res.sheetsOk && !res.docsOk ? 'Google Docs & Sheets sync failed. Re-authorize Google access.' : undefined,
    };
  };

  const hydrateWorkspaceParallelNow = async (): Promise<{
    ok: boolean;
    fromSheets: boolean;
    fromDocs: boolean;
    error?: string;
  }> => {
    if (!currentUserRecord) {
      return { ok: false, fromSheets: false, fromDocs: false, error: 'Sign in first.' };
    }
    const token = getWorkspaceAccessToken();
    if (!token) {
      return {
        ok: false,
        fromSheets: false,
        fromDocs: false,
        error: 'Authorize with Google first to read from Google Docs and Google Sheets.',
      };
    }
    const res = await readWorkspaceInParallel(
      token,
      currentUserRecord.instituteId,
      currentUserRecord.instituteAdminUid
    );
    if (!res.data) {
      return {
        ok: false,
        fromSheets: res.fromSheets,
        fromDocs: res.fromDocs,
        error: 'No saved Google Docs or Google Sheets mirror was found yet.',
      };
    }
    const recovered = res.data;
    setData((prev) => {
      const mergeByKey = <T,>(cur: T[], incoming: T[], keyFn: (x: T) => string): T[] => {
        const map = new Map<string, T>();
        for (const item of incoming) map.set(keyFn(item), item);
        for (const item of cur) map.set(keyFn(item), item);
        return Array.from(map.values());
      };
      return {
        ...prev,
        users: mergeByKey(prev.users, recovered.users, (u) => u.uid),
        batches: mergeByKey(prev.batches, recovered.batches, (b) => b.id),
        studyDocs: mergeByKey(prev.studyDocs, recovered.studyDocs, (d) => d.id),
        quizzes: mergeByKey(prev.quizzes, recovered.quizzes, (q) => q.id),
        assignments: mergeByKey(prev.assignments, recovered.assignments, (a) => a.id),
      };
    });
    if (recovered.leaderboardEntries.length > 0) {
      setLeaderboardEntries((prev) => {
        const map = new Map<string, LeaderboardEntry>();
        for (const item of recovered.leaderboardEntries) map.set(item.uid, item);
        for (const item of prev) map.set(item.uid, item);
        return Array.from(map.values());
      });
    }
    return { ok: true, fromSheets: res.fromSheets, fromDocs: res.fromDocs };
  };

  // Ensure Active roster students initialize their own leaderboard entry when signed in
  useEffect(() => {
    if (!authReady || !currentUserRecord) return;
    if (currentUserRecord.role !== 'student' || !currentUserRecord.onboardingComplete) return;
    if (leaderboardInitUidRef.current === currentUserRecord.uid) return;
    const alreadyOnBoard = leaderboardEntries.some((e) => e.uid === currentUserRecord.uid);
    if (alreadyOnBoard) {
      leaderboardInitUidRef.current = currentUserRecord.uid;
      return;
    }
    leaderboardInitUidRef.current = currentUserRecord.uid;
    const lbEntry = stripUndefinedDeep(
      buildLeaderboardRecordForUser(currentUserRecord, data.attempts, data.institute.code)
    );
    setDoc(doc(db, 'leaderboard', currentUserRecord.uid), lbEntry).catch(() => {});
  }, [authReady, currentUserRecord?.uid, currentUserRecord?.onboardingComplete, leaderboardEntries.length]);

  const value: AppContextValue = {
    theme,
    toggleTheme,
    language,
    setLanguage,
    authReady,
    currentUser,
    institute: data.institute,
    users: effectiveUsers,
    batches: data.batches,
    quizzes: data.quizzes,
    attempts: data.attempts,
    assignments: data.assignments,
    submissions: data.submissions,
    shares: data.shares,
    announcements: data.announcements,
    questionBank: data.questionBank,
    flashcards: data.flashcards,
    auditLogs: data.auditLogs,
    notifications: data.notifications,
    bookmarks: data.bookmarks,
    studyDocs: data.studyDocs,
    leaderboardEntries,
    staffInvites,
    toasts,
    showTour,
    dismissTour: () => setShowTour(false),
    addToast,
    removeToast,
    loginWithGoogle,
    loginStudentWithPassword,
    loginStaffWithEmail,
    sendStaffPasswordReset,
    registerInstitute,
    logout,
    completeStudentOnboarding,
    updateStudentSettings,
    createStudentAccount,
    bulkCreateStudents,
    syncKvsrRosterToDb,
    clearAndResyncKvsrRosterToDb,
    verifyKvsrRosterAgainstPdf,
    reconcileKvsrRosterWithPdf,
    rosterSyncProgress,
    lastBlockedAuthAccounts,
    clearLastBlockedAuthAccounts: () => setLastBlockedAuthAccounts([]),
    resetStudentPassword,
    toggleStudentDisabled,
    moveStudentBatch,
    deleteStudentAccount,
    createTeacherAccount,
    createBatch,
    updateBatch,
    updateInstituteSettings,
    saveQuiz,
    recordAttempt,
    saveAttemptFacultyReview,
    createQuizShare,
    recordShareAttempt,
    saveFlashcards,
    updateFlashcard,
    toggleBookmark,
    updateBookmarkNote,
    createAssignment,
    submitAssignment,
    updateSubmission,
    addQuestionToBank,
    createAnnouncement,
    markNotificationRead,
    saveStudyDoc,
    updateStudyDoc,
    deleteStudyDoc,
    syncCurriculumToDb,
    hasWorkspaceToken,
    autoWorkspaceMirror,
    setAutoWorkspaceMirror,
    connectGoogleWorkspaceToken,
    syncWorkspaceParallelNow,
    hydrateWorkspaceParallelNow,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
