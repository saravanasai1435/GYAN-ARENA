import type {
  Announcement,
  Assignment,
  Attempt,
  AuditLog,
  Batch,
  BookmarkItem,
  Flashcard,
  Institute,
  NotificationItem,
  QuestionBankItem,
  Quiz,
  QuizShare,
  StudyDoc,
  Submission,
  UserProfile,
} from '../types';

export interface WorkspaceDataset {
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
}

export type SeedDataset = WorkspaceDataset;

export const KVSR_INSTITUTE_DEFAULTS: Omit<Institute, 'adminUid' | 'createdAt'> = {
  id: 'inst_kvsr_main',
  code: 'KVSR',
  name: 'K.V.S.R. Siddhartha College of Pharmaceutical Sciences, Vijayawada',
  primaryColor: '#1E40AF',
  accentColor: '#F59E0B',
  logoUrl: '',
  dailyAiLimitPerStudent: 10,
  allowedFileTypes: ['PDF', 'DOCX', 'TXT', 'PNG', 'JPG'],
  minPasswordLength: 8,
};

export function createEmptyWorkspaceData(): WorkspaceDataset {
  return {
    institute: {
      ...KVSR_INSTITUTE_DEFAULTS,
      adminUid: '',
      createdAt: new Date().toISOString(),
    },
    users: [],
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
  };
}
