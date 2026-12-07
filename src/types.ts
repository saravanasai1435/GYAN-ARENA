export type UserRole = 'admin' | 'teacher' | 'student';
export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard';
export type QuizDifficultyParam = DifficultyLevel | 'Mixed';
export type QuestionType =
  | 'MCQ'
  | 'Integers'
  | 'True/False'
  | 'Fill in the blank'
  | 'Short answer'
  | 'Match the following';
export type QuestionStage = 'Understanding' | 'Applicative' | 'Capability';
export type QuizActivityType =
  | 'tab_switch'
  | 'window_blur'
  | 'fullscreen_enter'
  | 'fullscreen_exit'
  | 'copy_attempt';

export interface QuizActivityEvent {
  id: string;
  type: QuizActivityType;
  label: string;
  timestamp: string;
  questionIndex?: number;
  detail?: string;
}

export interface QuizActivitySummary {
  tabSwitches: number;
  windowBlurs: number;
  fullscreenExits: number;
  copyAttempts: number;
  totalFlaggedEvents: number;
  usedFullscreen: boolean;
}

export type BloomLevel = 'Remember' | 'Understand' | 'Apply' | 'Analyze' | 'Evaluate';
export type QuizVisibility = 'private' | 'public_link' | 'batch' | 'students';
export type QuizSource = 'self' | 'assignment' | 'battle' | 'shared' | 'doc_topic';
export type QuizMode = 'exam' | 'practice' | 'battle';
export type AppLanguage = 'en' | 'hi';

export interface Institute {
  id: string;
  code: string;
  name: string;
  primaryColor: string;
  accentColor: string;
  logoUrl?: string;
  adminUid: string;
  dailyAiLimitPerStudent: number;
  allowedFileTypes: string[];
  minPasswordLength: number;
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  role: UserRole;
  instituteId: string;
  instituteAdminUid: string;
  studentId?: string;
  rollNo?: string;
  fullName: string;
  displayName?: string;
  avatarColor?: string;
  preferredLanguage?: string;
  onboardingComplete: boolean;
  disabled: boolean;
  batchIds: string[];
  teacherIds?: string[];
  xp: number;
  streak: number;
  battleWins?: number;
  badges: string[];
  lastDisplayNameChangeAt?: string;
  createdAt: string;
  email?: string;
  phone?: string;
  defaultPassword?: string;
  passwordChanged?: boolean;
  inviteId?: string;
}

export interface Batch {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  name: string;
  subjects: string[];
  chapters: string[];
  teacherIds: string[];
  studentIds?: string[];
  createdAt: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  type: QuestionType;
  options: string[];
  matchPairs?: { left: string; right: string }[];
  correctAnswer: string;
  explanation: string;
  difficulty: DifficultyLevel;
  stage?: QuestionStage;
  bloomLevel: BloomLevel;
  subject: string;
  chapter: string;
  topic: string;
}

export interface QuizParams {
  numQuestions: number;
  difficulty: QuizDifficultyParam;
  questionTypes: QuestionType[];
  subject: string;
  chapter: string;
  topic: string;
  bloomLevel: BloomLevel;
  timerMode: 'per_question' | 'total' | 'none';
  timerSeconds: number;
  negativeMarking: boolean;
  negativeValue: number;
  language: string;
}

export interface Quiz {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  ownerId: string;
  title: string;
  visibility: QuizVisibility;
  shareCode?: string;
  allowedBatchIds?: string[];
  allowedStudentIds?: string[];
  teacherIds?: string[];
  docId?: string;
  topicIds?: string[];
  params: QuizParams;
  questions: QuizQuestion[];
  createdAt: string;
}

export interface AttemptAnswer {
  questionId: string;
  questionText?: string;
  selectedAnswer: string;
  correctAnswer?: string;
  correct: boolean;
  timeSpentSec: number;
  subject: string;
  chapter: string;
  topic: string;
  difficulty: DifficultyLevel;
  stage?: QuestionStage;
  bloomLevel: BloomLevel;
  type: QuestionType;
  manualPoints?: number;
  aiFeedback?: string;
}

export type ClanTier = 'STAR' | 'SPARK' | 'RUNNERS' | 'DULLERS';
export type FacultyReviewRating =
  | 'Needs Attention'
  | 'Satisfactory'
  | 'Good'
  | 'Commendable'
  | 'Outstanding';

export interface FacultyReview {
  reviewerUid: string;
  reviewerName: string;
  rating: FacultyReviewRating;
  comment: string;
  reviewedAt: string;
}

export interface AdaptiveSectionTarget {
  topic: string;
  sectionLabel: string;
  action: 'reinforce_same' | 'step_up';
  previousDifficulty: DifficultyLevel;
  targetDifficulty: DifficultyLevel;
  questionCount: number;
  missedConcepts?: string[];
  acedCount?: number;
  targetBloom?: BloomLevel;
}

export interface Attempt {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  userId: string;
  teacherIds?: string[];
  quizId: string;
  quizTitle: string;
  source: QuizSource;
  mode: QuizMode;
  docId?: string;
  docTitle?: string;
  topicIds?: string[];
  topicTitles?: string[];
  params: QuizParams;
  score: number;
  maxScore: number;
  accuracy: number;
  timeTakenSec: number;
  answers: AttemptAnswer[];
  activities?: QuizActivityEvent[];
  activitySummary?: QuizActivitySummary;
  readingTimeSec?: number;
  attemptNumber?: number;
  battleRank?: number;
  battlePlayersCount?: number;
  battleWon?: boolean;
  xpEarned?: number;
  facultyReview?: FacultyReview;
  createdAt: string;
}

export interface ChapterStat {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  userId: string;
  teacherIds?: string[];
  subject: string;
  chapter: string;
  attempted: number;
  correct: number;
  updatedAt: string;
}

export interface Assignment {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  createdBy: string;
  title: string;
  instructions: string;
  quizId: string;
  docId?: string;
  topicIds?: string[];
  topicTitles?: string[];
  batchIds: string[];
  teacherIds?: string[];
  targetStudentIds?: string[];
  startAt: string;
  dueAt: string;
  noDeadline?: boolean;
  timeLimitMin: number;
  attemptsAllowed: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  resultsVisibleMode: 'immediate' | 'after_due';
  maxViolations: number;
  createdAt: string;
}

export interface Submission {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  assignmentId: string;
  userId: string;
  teacherIds?: string[];
  score: number;
  maxScore: number;
  accuracy: number;
  timeTakenSec: number;
  status: 'submitted' | 'late' | 'graded' | 'retry_granted';
  violations: number;
  answers: AttemptAnswer[];
  activities?: QuizActivityEvent[];
  activitySummary?: QuizActivitySummary;
  extendedDueAt?: string;
  facultyReview?: FacultyReview;
  submittedAt: string;
}

export interface BattlePlayer {
  userId: string;
  displayName: string;
  avatarColor: string;
  score: number;
  connected: boolean;
  lastAnswerCorrect?: boolean | null;
  lastPointsEarned?: number;
}

export interface BattleRoom {
  id: string;
  code: string;
  instituteId: string;
  instituteAdminUid: string;
  hostId: string;
  quizId: string;
  quizTitle: string;
  maxPlayers: number;
  isClassBattle: boolean;
  batchId?: string;
  status: 'lobby' | 'active' | 'finished';
  currentQuestionIndex: number;
  questionStartedAt?: number;
  questionTimeLimitSec?: number;
  totalQuestions: number;
  createdAt: string;
}

export interface QuizShare {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  quizId: string;
  quizTitle: string;
  ownerId: string;
  code: string;
  visibility: QuizVisibility;
  allowedBatchIds?: string[];
  allowedStudentIds?: string[];
  attemptCount: number;
  avgScore: number;
  attemptors: { userId: string; displayName: string; score: number; attemptedAt: string }[];
  createdAt: string;
}

export interface Announcement {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  authorId: string;
  authorName: string;
  batchId?: string;
  teacherIds?: string[];
  targetStudentIds?: string[];
  title: string;
  body: string;
  createdAt: string;
}

export interface QuestionBankItem {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  authorId: string;
  subject: string;
  chapter: string;
  difficulty: DifficultyLevel;
  question: QuizQuestion;
  createdAt: string;
}

export interface Flashcard {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  userId: string;
  subject: string;
  chapter: string;
  front: string;
  back: string;
  box: 1 | 2 | 3 | 4 | 5;
  nextReviewAt: string;
  lastReviewedAt?: string;
}

export interface AuditLog {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  actorId: string;
  actorName: string;
  action: string;
  targetId?: string;
  summary: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  userId: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface BookmarkItem {
  id: string;
  userId: string;
  question: QuizQuestion;
  note: string;
  createdAt: string;
}

export interface StudyPlanDay {
  day: number;
  date: string;
  focusSubject: string;
  focusChapter: string;
  tasks: string[];
  recommendedQuizCount: number;
}

export interface DocTopic {
  id: string;
  chapterTitle?: string;
  title: string;
  summary: string;
  keyPoints: string[];
  sourceExcerpt: string;
  difficulty: DifficultyLevel;
  readMinutes?: number;
  quizMinutes?: number;
  order: number;
}

export interface StudyDoc {
  id: string;
  instituteId: string;
  instituteAdminUid: string;
  uploadedBy: string;
  uploadedByName: string;
  title: string;
  fileName: string;
  fileType: string;
  subject: string;
  chapter: string;
  batchIds: string[];
  teacherIds?: string[];
  published: boolean;
  topics: DocTopic[];
  fullSourceText?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface LeaderboardEntry {
  uid: string;
  instituteId: string;
  instituteCode?: string;
  displayName: string;
  avatarColor?: string;
  batchIds?: string[];
  totalXp: number;
  quizXp: number;
  battleXp: number;
  quizCount: number;
  battlePlayed: number;
  battleWins: number;
  avgAccuracy: number;
  level: number;
  levelTitle: string;
  isPublic: boolean;
  updatedAt: string;
}


