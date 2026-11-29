import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reauthenticateWithCredential,
  EmailAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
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
} from 'firebase/firestore';
import {
  auth,
  db,
  getSecondaryAppAndAuth,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../firebase';
import { createDemoSeedData, type SeedDataset } from '../data/seedData';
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
  generateSafePassword,
  generateShareCode,
  generateStudentId,
  studentIdToSyntheticEmail,
} from '../utils/idGenerator';
import type { CsvStudentRow } from '../utils/csvAndExport';
import {
  buildLeaderboardRecordForUser,
  computeAttemptXpGain,
  computeStudentLevelingSummary,
  computeUnlockedLevelBadges,
  isBattleWinAttempt,
} from '../utils/leveling';
import { buildStudyActivityMap, computeStreakInsights } from '../utils/streakCalendar';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface AppContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  authMode: 'demo' | 'firebase';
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
  toasts: ToastMessage[];
  showTour: boolean;
  dismissTour: () => void;
  addToast: (type: ToastMessage['type'], text: string) => void;
  removeToast: (id: string) => void;
  // Auth actions
  loginDemoUser: (userIdOrStudentId: string) => { ok: boolean; error?: string };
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
    phone?: string;
    email?: string;
  }) => Promise<{ student?: UserProfile; error?: string }>;
  bulkCreateStudents: (rows: CsvStudentRow[]) => Promise<{ created: UserProfile[]; errors: string[] }>;
  resetStudentPassword: (studentUid: string) => Promise<string | null>;
  toggleStudentDisabled: (studentUid: string) => Promise<void>;
  moveStudentBatch: (studentUid: string, batchIds: string[]) => Promise<void>;
  deleteStudentAccount: (studentUid: string) => Promise<void>;
  createTeacherAccount: (payload: {
    fullName: string;
    email: string;
    password: string;
    batchIds: string[];
  }) => Promise<{ teacher?: UserProfile; error?: string }>;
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
}

const DEMO_STORAGE_KEY = 'kvsr_happy_learn_demo_v4';
const THEME_STORAGE_KEY = 'kvsr_happy_learn_theme';
const SESSION_USER_KEY = 'kvsr_happy_learn_demo_user';

const AppContext = createContext<AppContextValue | null>(null);

function loadInitialDemoData(): SeedDataset {
  const fresh = createDemoSeedData();
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SeedDataset>;
      if (parsed && parsed.institute && Array.isArray(parsed.users)) {
        return {
          ...fresh,
          ...parsed,
          studyDocs: Array.isArray(parsed.studyDocs) && parsed.studyDocs.length > 0 ? parsed.studyDocs : fresh.studyDocs,
        } as SeedDataset;
      }
    }
  } catch {
    // fallback to fresh seed
  }
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // ignore storage quota errors
  }
  return fresh;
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
  const [authMode, setAuthMode] = useState<'demo' | 'firebase'>('demo');
  const [authReady, setAuthReady] = useState(false);
  const [data, setData] = useState<SeedDataset>(() => loadInitialDemoData());
  const [currentUserId, setCurrentUserId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return 'student_2';
      }
      return localStorage.getItem(SESSION_USER_KEY);
    } catch {
      return null;
    }
  });
  const [showTour, setShowTour] = useState(false);
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  // Persist demo dataset & offline quiz/flashcard cache
  useEffect(() => {
    if (authMode === 'demo') {
      try {
        localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(data));
      } catch {
        // ignore
      }
    }
    try {
      localStorage.setItem('kvsr_happy_learn_offline_quizzes', JSON.stringify(data.quizzes));
    } catch {
      // ignore
    }
  }, [data, authMode]);

  useEffect(() => {
    try {
      if (currentUserId) {
        localStorage.setItem(SESSION_USER_KEY, currentUserId);
      } else {
        localStorage.removeItem(SESSION_USER_KEY);
      }
    } catch {
      // ignore
    }
  }, [currentUserId]);

  // Test Firebase connectivity and listen for real Firebase auth sessions
  useEffect(() => {
    testConnection().catch(() => {});
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setAuthReady(true);
        return;
      }
      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          const profile = snap.data() as UserProfile;
          setAuthMode('firebase');
          setCurrentUserId(profile.uid);
          if (profile.preferredLanguage === 'hi') setLanguage('hi');

          const instSnap = await getDoc(doc(db, 'institutes', profile.instituteId));
          if (instSnap.exists()) {
            const inst = instSnap.data() as Institute;
            setData((prev) => ({
              ...prev,
              institute: inst,
              users: prev.users.some((u) => u.uid === profile.uid)
                ? prev.users.map((u) => (u.uid === profile.uid ? profile : u))
                : [...prev.users, profile],
            }));
          }
        }
      } catch (err) {
        console.warn('Firebase profile lookup fallback:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Attach real-time Firestore listeners only when authenticated in Firebase mode
  useEffect(() => {
    if (authMode !== 'firebase' || !currentUserId) return;
    const me = data.users.find((u) => u.uid === currentUserId);
    if (!me) return;

    const unsubs: Array<() => void> = [];

    const listenCollection = <T,>(
      colName: string,
      qFilter: ReturnType<typeof query>,
      updater: (items: T[]) => void
    ) => {
      const unsub = onSnapshot(
        qFilter,
        (snap) => {
          updater(snap.docs.map((d) => d.data() as T));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, colName);
        }
      );
      unsubs.push(unsub);
    };

    if (me.role === 'admin') {
      listenCollection<UserProfile>(
        'users',
        query(collection(db, 'users'), where('instituteAdminUid', '==', me.uid)),
        (items) => setData((p) => ({ ...p, users: items }))
      );
      listenCollection<Attempt>(
        'attempts',
        query(collection(db, 'attempts'), where('instituteAdminUid', '==', me.uid)),
        (items) => setData((p) => ({ ...p, attempts: items }))
      );
      listenCollection<Batch>(
        'batches',
        query(collection(db, 'batches'), where('instituteAdminUid', '==', me.uid)),
        (items) => setData((p) => ({ ...p, batches: items }))
      );
      listenCollection<Assignment>(
        'assignments',
        query(collection(db, 'assignments'), where('instituteAdminUid', '==', me.uid)),
        (items) => setData((p) => ({ ...p, assignments: items }))
      );
      listenCollection<Submission>(
        'submissions',
        query(collection(db, 'submissions'), where('instituteAdminUid', '==', me.uid)),
        (items) => setData((p) => ({ ...p, submissions: items }))
      );
      listenCollection<AuditLog>(
        'auditLogs',
        query(collection(db, 'auditLogs'), where('instituteAdminUid', '==', me.uid)),
        (items) => setData((p) => ({ ...p, auditLogs: items }))
      );
      listenCollection<StudyDoc>(
        'studyDocs',
        query(collection(db, 'studyDocs'), where('instituteAdminUid', '==', me.uid)),
        (items) => setData((p) => ({ ...p, studyDocs: items }))
      );
    } else if (me.role === 'teacher') {
      listenCollection<UserProfile>(
        'users',
        query(collection(db, 'users'), where('teacherIds', 'array-contains', me.uid)),
        (items) => setData((p) => ({ ...p, users: items }))
      );
      listenCollection<Attempt>(
        'attempts',
        query(collection(db, 'attempts'), where('teacherIds', 'array-contains', me.uid)),
        (items) => setData((p) => ({ ...p, attempts: items }))
      );
      listenCollection<Batch>(
        'batches',
        query(collection(db, 'batches'), where('teacherIds', 'array-contains', me.uid)),
        (items) => setData((p) => ({ ...p, batches: items }))
      );
      listenCollection<Assignment>(
        'assignments',
        query(collection(db, 'assignments'), where('createdBy', '==', me.uid)),
        (items) => setData((p) => ({ ...p, assignments: items }))
      );
      listenCollection<Submission>(
        'submissions',
        query(collection(db, 'submissions'), where('teacherIds', 'array-contains', me.uid)),
        (items) => setData((p) => ({ ...p, submissions: items }))
      );
      listenCollection<StudyDoc>(
        'studyDocs',
        query(collection(db, 'studyDocs'), where('uploadedBy', '==', me.uid)),
        (items) => setData((p) => ({ ...p, studyDocs: items }))
      );
    } else if (me.role === 'student') {
      listenCollection<Attempt>(
        'attempts',
        query(collection(db, 'attempts'), where('userId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, attempts: items }))
      );
      listenCollection<NotificationItem>(
        'notifications',
        query(collection(db, 'notifications'), where('userId', '==', me.uid)),
        (items) => setData((p) => ({ ...p, notifications: items }))
      );
      listenCollection<StudyDoc>(
        'studyDocs',
        query(collection(db, 'studyDocs'), where('instituteId', '==', me.instituteId), where('published', '==', true)),
        (items) => setData((p) => ({ ...p, studyDocs: items }))
      );
    }

    // Public global leaderboard standings (non-PII) visible to signed-in users
    listenCollection<LeaderboardEntry>(
      'leaderboard',
      query(collection(db, 'leaderboard'), where('isPublic', '==', true)),
      (items) => setLeaderboardEntries(items)
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authMode, currentUserId]);

  const addToast = (type: ToastMessage['type'], text: string) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const removeToast = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));
  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const currentUser = useMemo(
    () => data.users.find((u) => u.uid === currentUserId) ?? null,
    [data.users, currentUserId]
  );

  const appendAuditLog = async (action: string, summary: string, targetId?: string) => {
    if (!currentUser) return;
    const log: AuditLog = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      actorId: currentUser.uid,
      actorName: currentUser.displayName || currentUser.fullName,
      action,
      targetId,
      summary,
      createdAt: new Date().toISOString(),
    };
    setData((prev) => ({ ...prev, auditLogs: [log, ...prev.auditLogs] }));
    if (authMode === 'firebase') {
      try {
        await setDoc(doc(db, 'auditLogs', log.id), log);
      } catch {
        // non-blocking audit sync
      }
    }
  };

  const loginDemoUser = (userIdOrStudentId: string): { ok: boolean; error?: string } => {
    const found = data.users.find(
      (u) =>
        u.uid === userIdOrStudentId ||
        (u.studentId && u.studentId.toLowerCase() === userIdOrStudentId.trim().toLowerCase())
    );
    if (!found) {
      return { ok: false, error: 'Account not found in workspace.' };
    }
    if (found.disabled) {
      return { ok: false, error: 'This account has been disabled by your institute admin.' };
    }
    setAuthMode('demo');
    setCurrentUserId(found.uid);
    if (found.preferredLanguage === 'hi') setLanguage('hi');
    return { ok: true };
  };

  const loginStudentWithPassword = async (
    studentId: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanId = studentId.trim().toUpperCase();
    if (!cleanId || !password) {
      return { ok: false, error: 'Enter your Student ID and password.' };
    }

    // Check demo/local directory first if matching student exists locally with demo credentials
    const localMatch = data.users.find(
      (u) => u.role === 'student' && u.studentId?.toUpperCase() === cleanId
    );
    if (localMatch) {
      if (localMatch.disabled) {
        return { ok: false, error: 'This student account is currently disabled.' };
      }
      // Once onboarded & password changed, defaultPassword is cleared and replaced with stored password hash/check in demo mode
      if (localMatch.defaultPassword && !localMatch.passwordChanged && password === localMatch.defaultPassword) {
        setAuthMode('demo');
        setCurrentUserId(localMatch.uid);
        return { ok: true };
      }
      const savedDemoPw = localStorage.getItem(`gyan_demo_pw_${localMatch.uid}`);
      if (savedDemoPw && password === savedDemoPw) {
        setAuthMode('demo');
        setCurrentUserId(localMatch.uid);
        return { ok: true };
      }
    }

    // Attempt real Firebase Auth with synthetic email mapping
    try {
      const syntheticEmail = studentIdToSyntheticEmail(cleanId);
      const cred = await signInWithEmailAndPassword(auth, syntheticEmail, password);
      const snap = await getDoc(doc(db, 'users', cred.user.uid));
      if (!snap.exists()) {
        return { ok: false, error: 'Student profile not found in Firestore.' };
      }
      const profile = snap.data() as UserProfile;
      if (profile.disabled) {
        await signOut(auth);
        return { ok: false, error: 'This student account is disabled.' };
      }
      setAuthMode('firebase');
      setCurrentUserId(profile.uid);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Invalid Student ID or password.' };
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

    const demoStaff = data.users.find(
      (u) => u.email?.toLowerCase() === cleanEmail && u.role === expectedRole
    );
    if (demoStaff && password === 'GyanStaff2026') {
      setAuthMode('demo');
      setCurrentUserId(demoStaff.uid);
      return { ok: true };
    }

    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const snap = await getDoc(doc(db, 'users', cred.user.uid));
      if (!snap.exists()) {
        return { ok: false, error: 'Staff profile not found.' };
      }
      const profile = snap.data() as UserProfile;
      if (profile.role !== expectedRole) {
        return { ok: false, error: `This account is registered as ${profile.role}, not ${expectedRole}.` };
      }
      setAuthMode('firebase');
      setCurrentUserId(profile.uid);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      return { ok: false, error: msg.includes('auth/') ? 'Invalid email or password (or enable Email/Password in Firebase Auth).' : msg };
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
    } catch {
      // Demo-friendly confirmation if email belongs to seeded staff
      if (data.users.some((u) => u.email?.toLowerCase() === cleanEmail.toLowerCase())) {
        return { ok: true };
      }
      return { ok: false, error: 'Could not send reset email. Verify the address or Firebase Auth configuration.' };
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
        email: payload.email.trim(),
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
      await setDoc(doc(db, 'institutes', instId), newInst);
      await setDoc(doc(db, 'users', uid), adminProfile);
      await setDoc(doc(db, 'users', uid, 'private', 'pii'), {
        uid,
        instituteId: instId,
        instituteAdminUid: uid,
        email: payload.email.trim(),
      });
      setAuthMode('firebase');
      setData((prev) => ({ ...prev, institute: newInst, users: [adminProfile] }));
      setCurrentUserId(uid);
      return { ok: true };
    } catch {
      // Fallback: Provision locally in workspace if Firebase Email/Password provider isn't enabled yet
      const uid = `admin_${Date.now()}`;
      const newInst: Institute = {
        id: instId,
        code,
        name: payload.instituteName.trim(),
        primaryColor: payload.primaryColor || '#1E40AF',
        accentColor: '#F59E0B',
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
        email: payload.email.trim(),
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
      setAuthMode('demo');
      setData({
        ...createDemoSeedData(),
        institute: newInst,
        users: [adminProfile],
        batches: [],
        quizzes: [],
        attempts: [],
        assignments: [],
        submissions: [],
        shares: [],
        announcements: [],
        questionBank: [],
        flashcards: [],
        auditLogs: [],
        notifications: [],
        bookmarks: [],
        studyDocs: [],
      });
      setCurrentUserId(uid);
      return { ok: true };
    }
  };

  const logout = async () => {
    if (authMode === 'firebase') {
      await signOut(auth).catch(() => {});
    }
    setCurrentUserId(null);
    setShowTour(false);
  };

  const completeStudentOnboarding = async (payload: {
    displayName: string;
    newPassword: string;
    avatarColor: string;
    preferredLanguage: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Not authenticated.' };

    if (authMode === 'firebase' && auth.currentUser && auth.currentUser.email && currentUser.defaultPassword) {
      try {
        const cred = EmailAuthProvider.credential(auth.currentUser.email, currentUser.defaultPassword);
        await reauthenticateWithCredential(auth.currentUser, cred);
        await updatePassword(auth.currentUser, payload.newPassword);
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Password update failed during reauthentication.',
        };
      }
    }

    try {
      localStorage.setItem(`gyan_demo_pw_${currentUser.uid}`, payload.newPassword);
    } catch {
      // ignore
    }

    const updated: UserProfile = {
      ...currentUser,
      displayName: payload.displayName.trim(),
      avatarColor: payload.avatarColor,
      preferredLanguage: payload.preferredLanguage,
      onboardingComplete: true,
      passwordChanged: true,
      defaultPassword: '',
      lastDisplayNameChangeAt: new Date().toISOString(),
    };

    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === currentUser.uid ? updated : u)),
    }));
    if (payload.preferredLanguage === 'hi') setLanguage('hi');
    setShowTour(true);

    if (authMode === 'firebase') {
      try {
        await updateDoc(doc(db, 'users', currentUser.uid), {
          displayName: updated.displayName,
          avatarColor: updated.avatarColor,
          preferredLanguage: updated.preferredLanguage,
          onboardingComplete: true,
          lastDisplayNameChangeAt: updated.lastDisplayNameChangeAt,
        });
        if (updated.role === 'student') {
          const lbEntry = buildLeaderboardRecordForUser(updated, data.attempts, data.institute.code);
          await setDoc(doc(db, 'leaderboard', updated.uid), lbEntry).catch(() => {});
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
      }
    }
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
    if (!currentUser) return { ok: false, error: 'Not signed in.' };

    let nextLastChanged = currentUser.lastDisplayNameChangeAt;
    if (payload.displayName && payload.displayName.trim() !== currentUser.displayName) {
      const check = canChangeDisplayName(currentUser.lastDisplayNameChangeAt);
      if (!check.allowed) {
        return { ok: false, error: `Display name can be edited once every 7 days (${check.daysLeft}d remaining).` };
      }
      nextLastChanged = new Date().toISOString();
    }

    if (payload.newPassword) {
      if (authMode === 'firebase' && auth.currentUser && auth.currentUser.email && payload.currentPassword) {
        try {
          const cred = EmailAuthProvider.credential(auth.currentUser.email, payload.currentPassword);
          await reauthenticateWithCredential(auth.currentUser, cred);
          await updatePassword(auth.currentUser, payload.newPassword);
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : 'Password change failed.' };
        }
      }
      try {
        localStorage.setItem(`gyan_demo_pw_${currentUser.uid}`, payload.newPassword);
      } catch {
        // ignore
      }
    }

    const updated: UserProfile = {
      ...currentUser,
      displayName: payload.displayName ? payload.displayName.trim() : currentUser.displayName,
      avatarColor: payload.avatarColor ?? currentUser.avatarColor,
      preferredLanguage: payload.preferredLanguage ?? currentUser.preferredLanguage,
      lastDisplayNameChangeAt: nextLastChanged,
    };

    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === currentUser.uid ? updated : u)),
    }));
    if (payload.preferredLanguage === 'hi' || payload.preferredLanguage === 'en') {
      setLanguage(payload.preferredLanguage);
    }

    if (authMode === 'firebase') {
      try {
        await updateDoc(doc(db, 'users', currentUser.uid), {
          displayName: updated.displayName,
          avatarColor: updated.avatarColor,
          preferredLanguage: updated.preferredLanguage,
          lastDisplayNameChangeAt: updated.lastDisplayNameChangeAt,
        });
        if (updated.role === 'student') {
          const lbEntry = buildLeaderboardRecordForUser(updated, data.attempts, data.institute.code);
          await setDoc(doc(db, 'leaderboard', updated.uid), lbEntry).catch(() => {});
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
      }
    }
    return { ok: true };
  };

  const createStudentAccount = async (payload: {
    fullName: string;
    rollNo: string;
    batchId: string;
    phone?: string;
    email?: string;
  }): Promise<{ student?: UserProfile; error?: string }> => {
    if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'teacher')) {
      return { error: 'Only institute staff can create students.' };
    }
    const existingStudents = data.users.filter((u) => u.role === 'student');
    const seq = existingStudents.length + 1;
    const year = new Date().getFullYear();
    const studentId = generateStudentId(data.institute.code, year, seq);
    const defaultPassword = generateSafePassword(10);
    const batch = data.batches.find((b) => b.id === payload.batchId);
    const nowIso = new Date().toISOString();

    let uid = `student_${Date.now()}_${seq}`;
    if (authMode === 'firebase') {
      const { secondaryAuth, cleanup } = getSecondaryAppAndAuth();
      try {
        const syntheticEmail = studentIdToSyntheticEmail(studentId);
        const cred = await createUserWithEmailAndPassword(secondaryAuth, syntheticEmail, defaultPassword);
        uid = cred.user.uid;
      } catch (err) {
        await cleanup();
        return { error: err instanceof Error ? err.message : 'Failed to create Firebase Auth student user.' };
      } finally {
        await cleanup();
      }
    }

    const newStudent: UserProfile = {
      uid,
      role: 'student',
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      studentId,
      rollNo: payload.rollNo.trim() || `R-${seq}`,
      fullName: payload.fullName.trim(),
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

    if (authMode === 'firebase') {
      try {
        const { defaultPassword: _dp, passwordChanged: _pc, email: _em, phone: _ph, ...publicDoc } = newStudent;
        await setDoc(doc(db, 'users', uid), publicDoc);
        await setDoc(doc(db, 'users', uid, 'private', 'pii'), {
          uid,
          instituteId: data.institute.id,
          instituteAdminUid: data.institute.adminUid,
          email: payload.email?.trim() || '',
          phone: payload.phone?.trim() || '',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
      }
    }

    setData((prev) => ({ ...prev, users: [...prev.users, newStudent] }));
    await appendAuditLog('STUDENT_CREATED', `Created student ${newStudent.fullName} (${studentId})`, uid);
    return { student: newStudent };
  };

  const bulkCreateStudents = async (rows: CsvStudentRow[]): Promise<{ created: UserProfile[]; errors: string[] }> => {
    const created: UserProfile[] = [];
    const errors: string[] = [];
    let nextSeq = data.users.filter((u) => u.role === 'student').length + 1;
    const year = new Date().getFullYear();

    const newUsers: UserProfile[] = [];
    for (const row of rows) {
      if (!row.fullName) {
        errors.push('Skipped row with empty name.');
        continue;
      }
      const batch =
        data.batches.find((b) => b.name.toLowerCase() === row.batchName.toLowerCase()) ?? data.batches[0];
      const studentId = generateStudentId(data.institute.code, year, nextSeq++);
      const defaultPassword = generateSafePassword(10);
      const uid = `student_${Date.now()}_${nextSeq}`;
      const student: UserProfile = {
        uid,
        role: 'student',
        instituteId: data.institute.id,
        instituteAdminUid: data.institute.adminUid,
        studentId,
        rollNo: row.rollNo || `R-${nextSeq}`,
        fullName: row.fullName,
        avatarColor: '#1E40AF',
        preferredLanguage: 'en',
        onboardingComplete: false,
        disabled: false,
        batchIds: batch ? [batch.id] : [],
        teacherIds: batch?.teacherIds ?? [],
        xp: 0,
        streak: 0,
        badges: [],
        defaultPassword,
        passwordChanged: false,
        email: row.email,
        phone: row.phone,
        createdAt: new Date().toISOString(),
      };
      newUsers.push(student);
      created.push(student);
    }

    if (newUsers.length > 0) {
      setData((prev) => ({ ...prev, users: [...prev.users, ...newUsers] }));
      await appendAuditLog('STUDENTS_CSV_UPLOAD', `Bulk created ${newUsers.length} student accounts via CSV.`);
    }
    return { created, errors };
  };

  const resetStudentPassword = async (studentUid: string): Promise<string | null> => {
    const newPw = generateSafePassword(10);
    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.uid === studentUid
          ? { ...u, defaultPassword: newPw, passwordChanged: false, onboardingComplete: false }
          : u
      ),
    }));
    try {
      localStorage.removeItem(`gyan_demo_pw_${studentUid}`);
    } catch {
      // ignore
    }
    await appendAuditLog('PASSWORD_RESET', `Reset student password and re-enabled onboarding for ${studentUid}`, studentUid);
    return newPw;
  };

  const toggleStudentDisabled = async (studentUid: string) => {
    const target = data.users.find((u) => u.uid === studentUid);
    if (!target) return;
    const nextDisabled = !target.disabled;
    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === studentUid ? { ...u, disabled: nextDisabled } : u)),
    }));
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'users', studentUid), { disabled: nextDisabled }).catch(() => {});
    }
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
    setData((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === studentUid ? { ...u, batchIds, teacherIds } : u)),
    }));
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'users', studentUid), { batchIds, teacherIds }).catch(() => {});
    }
    await appendAuditLog('STUDENT_BATCH_MOVED', `Updated batch assignments for student ${studentUid}`, studentUid);
  };

  const deleteStudentAccount = async (studentUid: string) => {
    const target = data.users.find((u) => u.uid === studentUid);
    setData((prev) => ({
      ...prev,
      users: prev.users.filter((u) => u.uid !== studentUid),
    }));
    if (authMode === 'firebase') {
      await deleteDoc(doc(db, 'users', studentUid)).catch(() => {});
    }
    await appendAuditLog('STUDENT_DELETED', `Removed student ${target?.fullName || studentUid}`, studentUid);
  };

  const createTeacherAccount = async (payload: {
    fullName: string;
    email: string;
    password: string;
    batchIds: string[];
  }): Promise<{ teacher?: UserProfile; error?: string }> => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { error: 'Only Institute Admins can create teacher accounts.' };
    }
    let uid = `teacher_${Date.now()}`;
    if (authMode === 'firebase') {
      const { secondaryAuth, cleanup } = getSecondaryAppAndAuth();
      try {
        const cred = await createUserWithEmailAndPassword(secondaryAuth, payload.email.trim(), payload.password);
        uid = cred.user.uid;
      } catch (err) {
        await cleanup();
        return { error: err instanceof Error ? err.message : 'Failed to create Firebase teacher account.' };
      } finally {
        await cleanup();
      }
    }

    const teacher: UserProfile = {
      uid,
      role: 'teacher',
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      fullName: payload.fullName.trim(),
      displayName: payload.fullName.trim().slice(0, 30),
      email: payload.email.trim(),
      avatarColor: '#0F766E',
      preferredLanguage: 'en',
      onboardingComplete: true,
      disabled: false,
      batchIds: payload.batchIds,
      xp: 0,
      streak: 0,
      badges: [],
      createdAt: new Date().toISOString(),
    };

    setData((prev) => ({
      ...prev,
      users: [...prev.users, teacher],
      batches: prev.batches.map((b) =>
        payload.batchIds.includes(b.id) ? { ...b, teacherIds: Array.from(new Set([...b.teacherIds, uid])) } : b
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
      createdAt: new Date().toISOString(),
    };
    setData((prev) => ({ ...prev, batches: [...prev.batches, batch] }));
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'batches', batch.id), batch).catch(() => {});
    }
    await appendAuditLog('BATCH_CREATED', `Created batch ${batch.name}`, batch.id);
    return batch;
  };

  const updateBatch = async (batchId: string, patch: Partial<Batch>) => {
    setData((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batchId ? { ...b, ...patch } : b)),
    }));
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'batches', batchId), patch).catch(() => {});
    }
  };

  const updateInstituteSettings = async (patch: Partial<Institute>) => {
    setData((prev) => ({ ...prev, institute: { ...prev.institute, ...patch } }));
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'institutes', data.institute.id), patch).catch(() => {});
    }
    await appendAuditLog('INSTITUTE_SETTINGS_UPDATED', 'Updated institute branding and security policies.');
  };

  const saveQuiz = async (quiz: Quiz) => {
    setData((prev) => {
      const exists = prev.quizzes.some((q) => q.id === quiz.id);
      return {
        ...prev,
        quizzes: exists ? prev.quizzes.map((q) => (q.id === quiz.id ? quiz : q)) : [quiz, ...prev.quizzes],
      };
    });
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'quizzes', quiz.id), quiz).catch(() => {});
    }
  };

  const recordAttempt = async (attempt: Attempt) => {
    const xpGain = computeAttemptXpGain(attempt);
    const enrichedAttempt: Attempt =
      typeof attempt.xpEarned === 'number' ? attempt : { ...attempt, xpEarned: xpGain };
    const wonBattle = isBattleWinAttempt(enrichedAttempt);

    setData((prev) => {
      const nextAttempts = [enrichedAttempt, ...prev.attempts];
      const activityMap = buildStudyActivityMap(nextAttempts, prev.flashcards, enrichedAttempt.userId);
      const streakInsights = computeStreakInsights(activityMap, 0);
      return {
        ...prev,
        attempts: nextAttempts,
        users: prev.users.map((u) => {
          if (u.uid !== enrichedAttempt.userId) return u;
          const userAttempts = nextAttempts.filter((a) => a.userId === u.uid);
          const nextXp = u.xp + xpGain;
          const nextBattleWins = (u.battleWins ?? 0) + (wonBattle ? 1 : 0);
          const nextStreak = streakInsights.currentStreak;
          const summary = computeStudentLevelingSummary(nextXp, userAttempts, nextBattleWins);
          const badges = computeUnlockedLevelBadges(u.badges, summary, enrichedAttempt);
          return {
            ...u,
            xp: summary.totalXp,
            battleWins: summary.battleWins,
            streak: nextStreak,
            badges,
          };
        }),
      };
    });
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'attempts', enrichedAttempt.id), enrichedAttempt).catch((err) => {
        handleFirestoreError(err, OperationType.CREATE, `attempts/${enrichedAttempt.id}`);
      });
      const targetUser = data.users.find((u) => u.uid === enrichedAttempt.userId);
      if (targetUser && targetUser.role === 'student') {
        const nextAttempts = [enrichedAttempt, ...data.attempts];
        const updatedTargetUser: UserProfile = {
          ...targetUser,
          xp: targetUser.xp + xpGain,
          battleWins: (targetUser.battleWins ?? 0) + (wonBattle ? 1 : 0),
        };
        const lbEntry = buildLeaderboardRecordForUser(updatedTargetUser, nextAttempts, data.institute.code);
        await setDoc(doc(db, 'leaderboard', targetUser.uid), lbEntry).catch(() => {});
      }
    }
  };

  const saveAttemptFacultyReview = async (attemptId: string, review: FacultyReview) => {
    const targetAttempt = data.attempts.find((a) => a.id === attemptId);
    setData((prev) => {
      const nextAttempts = prev.attempts.map((a) =>
        a.id === attemptId ? { ...a, facultyReview: review } : a
      );
      const nextNotifs = targetAttempt
        ? [
            {
              id: `notif_rev_${Date.now()}`,
              instituteId: prev.institute.id,
              instituteAdminUid: prev.institute.adminUid,
              userId: targetAttempt.userId,
              title: `Respected Faculty Review: ${targetAttempt.quizTitle || 'Quiz Attempt'}`,
              message: `${review.reviewerName} rated your attempt "${review.rating}": ${review.comment.slice(0, 120)}`,
              read: false,
              createdAt: new Date().toISOString(),
            },
            ...prev.notifications,
          ]
        : prev.notifications;
      return {
        ...prev,
        attempts: nextAttempts,
        notifications: nextNotifs,
      };
    });
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'attempts', attemptId), { facultyReview: review }).catch((err) => {
        handleFirestoreError(err, OperationType.UPDATE, `attempts/${attemptId}`);
      });
    }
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

    const share: QuizShare = {
      id: `share_${Date.now()}`,
      instituteId: data.institute.id,
      instituteAdminUid: data.institute.adminUid,
      quizId: quiz.id,
      quizTitle: quiz.title,
      ownerId: currentUser?.uid || quiz.ownerId,
      code,
      visibility,
      allowedBatchIds: batchIds,
      allowedStudentIds: studentIds,
      attemptCount: 0,
      avgScore: 0,
      attemptors: [],
      createdAt: new Date().toISOString(),
    };
    setData((prev) => ({ ...prev, shares: [share, ...prev.shares] }));
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'shares', share.id), share).catch(() => {});
    }
    return share;
  };

  const recordShareAttempt = async (shareId: string, scorePct: number) => {
    if (!currentUser) return;
    setData((prev) => ({
      ...prev,
      shares: prev.shares.map((s) => {
        if (s.id !== shareId) return s;
        const count = s.attemptCount + 1;
        const avg = Math.round(((s.avgScore * s.attemptCount) + scorePct) / count);
        return {
          ...s,
          attemptCount: count,
          avgScore: avg,
          attemptors: [
            {
              userId: currentUser.uid,
              displayName: currentUser.displayName || currentUser.fullName,
              score: scorePct,
              attemptedAt: new Date().toISOString(),
            },
            ...s.attemptors,
          ],
        };
      }),
    }));
  };

  const saveFlashcards = async (cards: Flashcard[]) => {
    setData((prev) => ({ ...prev, flashcards: [...cards, ...prev.flashcards] }));
    if (authMode === 'firebase') {
      for (const c of cards) {
        await setDoc(doc(db, 'flashcards', c.id), c).catch(() => {});
      }
    }
  };

  const updateFlashcard = async (cardId: string, patch: Partial<Flashcard>) => {
    setData((prev) => {
      const nextCards = prev.flashcards.map((c) => (c.id === cardId ? { ...c, ...patch } : c));
      const reviewedCard = nextCards.find((c) => c.id === cardId);
      let nextUsers = prev.users;
      if (patch.lastReviewedAt && reviewedCard) {
        const activityMap = buildStudyActivityMap(prev.attempts, nextCards, reviewedCard.userId);
        const streakInsights = computeStreakInsights(activityMap, 0);
        nextUsers = prev.users.map((u) =>
          u.uid === reviewedCard.userId ? { ...u, streak: streakInsights.currentStreak } : u
        );
      }
      return {
        ...prev,
        flashcards: nextCards,
        users: nextUsers,
      };
    });
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'flashcards', cardId), patch).catch(() => {});
    }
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
    setData((prev) => {
      const targetStudents = prev.users.filter(
        (u) => u.role === 'student' && u.batchIds.some((bid) => assignment.batchIds.includes(bid))
      );
      const newNotifs: NotificationItem[] = targetStudents.map((stu) => ({
        id: `notif_${Date.now()}_${stu.uid}`,
        instituteId: prev.institute.id,
        instituteAdminUid: prev.institute.adminUid,
        userId: stu.uid,
        title: `New Assignment: ${assignment.title}`,
        message: `Due ${new Date(assignment.dueAt).toLocaleDateString()}. Time limit: ${assignment.timeLimitMin} min.`,
        read: false,
        createdAt: new Date().toISOString(),
      }));
      return {
        ...prev,
        assignments: [assignment, ...prev.assignments],
        notifications: [...newNotifs, ...prev.notifications],
      };
    });
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'assignments', assignment.id), assignment).catch(() => {});
    }
    await appendAuditLog('ASSIGNMENT_CREATED', `Created assignment "${assignment.title}"`, assignment.id);
  };

  const submitAssignment = async (submission: Submission) => {
    setData((prev) => {
      const exists = prev.submissions.some((s) => s.id === submission.id);
      return {
        ...prev,
        submissions: exists
          ? prev.submissions.map((s) => (s.id === submission.id ? submission : s))
          : [submission, ...prev.submissions],
      };
    });
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'submissions', submission.id), submission).catch(() => {});
    }
  };

  const updateSubmission = async (submissionId: string, patch: Partial<Submission>) => {
    setData((prev) => ({
      ...prev,
      submissions: prev.submissions.map((s) => (s.id === submissionId ? { ...s, ...patch } : s)),
    }));
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'submissions', submissionId), patch).catch(() => {});
    }
  };

  const addQuestionToBank = async (item: QuestionBankItem) => {
    setData((prev) => ({ ...prev, questionBank: [item, ...prev.questionBank] }));
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'questionBank', item.id), item).catch(() => {});
    }
  };

  const createAnnouncement = async (ann: Announcement) => {
    setData((prev) => {
      const targetUsers = prev.users.filter(
        (u) => u.role === 'student' && (!ann.batchId || u.batchIds.includes(ann.batchId))
      );
      const notifs: NotificationItem[] = targetUsers.map((u) => ({
        id: `notif_ann_${Date.now()}_${u.uid}`,
        instituteId: prev.institute.id,
        instituteAdminUid: prev.institute.adminUid,
        userId: u.uid,
        title: ann.title,
        message: ann.body.slice(0, 120),
        read: false,
        createdAt: ann.createdAt,
      }));
      return {
        ...prev,
        announcements: [ann, ...prev.announcements],
        notifications: [...notifs, ...prev.notifications],
      };
    });
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'announcements', ann.id), ann).catch(() => {});
    }
  };

  const markNotificationRead = async (id: string) => {
    setData((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  };

  const saveStudyDoc = async (studyDoc: StudyDoc) => {
    setData((prev) => {
      const exists = prev.studyDocs.some((d) => d.id === studyDoc.id);
      const nextDocs = exists
        ? prev.studyDocs.map((d) => (d.id === studyDoc.id ? studyDoc : d))
        : [studyDoc, ...prev.studyDocs];

      let nextNotifs = prev.notifications;
      if (!exists && studyDoc.published) {
        const targetStudents = prev.users.filter(
          (u) =>
            u.role === 'student' &&
            (studyDoc.batchIds.length === 0 || u.batchIds.some((bid) => studyDoc.batchIds.includes(bid)))
        );
        const createdNotifs: NotificationItem[] = targetStudents.map((stu) => ({
          id: `notif_doc_${Date.now()}_${stu.uid}`,
          instituteId: prev.institute.id,
          instituteAdminUid: prev.institute.adminUid,
          userId: stu.uid,
          title: `New Topics Ready: ${studyDoc.title}`,
          message: `${studyDoc.topics.length} AI-arranged topics in ${studyDoc.subject} are open for practice.`,
          read: false,
          createdAt: new Date().toISOString(),
        }));
        nextNotifs = [...createdNotifs, ...prev.notifications];
      }

      return {
        ...prev,
        studyDocs: nextDocs,
        notifications: nextNotifs,
      };
    });
    if (authMode === 'firebase') {
      await setDoc(doc(db, 'studyDocs', studyDoc.id), studyDoc).catch((err) => {
        handleFirestoreError(err, OperationType.CREATE, `studyDocs/${studyDoc.id}`);
      });
    }
    await appendAuditLog(
      'STUDY_DOC_SAVED',
      `Saved topic-wise document "${studyDoc.title}" (${studyDoc.topics.length} topics)`,
      studyDoc.id
    );
  };

  const updateStudyDoc = async (docId: string, patch: Partial<StudyDoc>) => {
    const updatedAt = new Date().toISOString();
    setData((prev) => ({
      ...prev,
      studyDocs: prev.studyDocs.map((d) => (d.id === docId ? { ...d, ...patch, updatedAt } : d)),
    }));
    if (authMode === 'firebase') {
      await updateDoc(doc(db, 'studyDocs', docId), { ...patch, updatedAt }).catch((err) => {
        handleFirestoreError(err, OperationType.UPDATE, `studyDocs/${docId}`);
      });
    }
  };

  const deleteStudyDoc = async (docId: string) => {
    const target = data.studyDocs.find((d) => d.id === docId);
    setData((prev) => ({
      ...prev,
      studyDocs: prev.studyDocs.filter((d) => d.id !== docId),
    }));
    if (authMode === 'firebase') {
      await deleteDoc(doc(db, 'studyDocs', docId)).catch((err) => {
        handleFirestoreError(err, OperationType.DELETE, `studyDocs/${docId}`);
      });
    }
    await appendAuditLog('STUDY_DOC_DELETED', `Deleted study document ${target?.title || docId}`, docId);
  };

  const value: AppContextValue = {
    theme,
    toggleTheme,
    language,
    setLanguage,
    authMode,
    authReady,
    currentUser,
    institute: data.institute,
    users: data.users,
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
    toasts,
    showTour,
    dismissTour: () => setShowTour(false),
    addToast,
    removeToast,
    loginDemoUser,
    loginStudentWithPassword,
    loginStaffWithEmail,
    sendStaffPasswordReset,
    registerInstitute,
    logout,
    completeStudentOnboarding,
    updateStudentSettings,
    createStudentAccount,
    bulkCreateStudents,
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
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
