import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_STUDENT_PASSWORD,
  computeMissingSequenceIds,
  findNextUnusedStudentSeq,
  generateStudentId,
  generateSafePassword,
  getLegacyKvsrDefaultPasswords,
  normalizeStudentIdInput,
  resolveRequestedStudentId,
  studentIdToSyntheticEmail,
  validateDisplayName,
  getPasswordStrength,
  canChangeDisplayName,
} from './idGenerator';
import {
  scoreQuizAttempt,
  computeWeakTopics,
  detectPerformanceAlerts,
  calculateBattlePoints,
  normalizeIntegerAnswer,
  isQuestionAnswerCorrect,
  computeProgressiveStageCounts,
  enforceProgressiveQuestionOrder,
  computeStageBreakdown,
  computeBloomBreakdown,
  generateWhereToImproveAdvice,
  getShuffledMatchRightOptions,
  formatDurationCompact,
  summarizeQuizActivities,
} from './quizScoring';
import { scheduleNextLeitnerBox, getDueFlashcards } from './leitner';
import { parseStudentsCsv, exportRowsToCsv } from './csvAndExport';
import { buildStudentDirectoryDocxBytes } from './docxExport';
import {
  csvRowsToCanonicalRoster,
  parseRosterFromPdfText,
  planRosterReconciliation,
} from './rosterVerify';
import { createEmptyWorkspaceData } from '../data/seedData';
import {
  buildProviderOrder,
  DEFAULT_NVIDIA_TEXT_MODELS,
  DEFAULT_NVIDIA_VISION_MODELS,
  extractJsonObject,
  getActiveNvidiaTextModel,
  getActiveNvidiaVisionModel,
  isQuotaOrRateLimitError,
  normalizeQuestionType,
  runAiCompletionWithFallback,
  validateGeneratedQuestions,
} from '../server/aiService';
import {
  toLocalDateKey,
  buildStudyActivityMap,
  buildCalendarMonthGrid,
  computeStreakInsights,
} from './streakCalendar';
import {
  getAccessibleStudyDocs,
  buildTopicsSourceContent,
  getAttemptsForStudyDoc,
  summarizeTopicScores,
  normalizeParsedTopics,
  groupDocTopicsByChapter,
  extractPreviouslyAskedQuestions,
  computeStudentCurriculumProgress,
  computeAllStudentsTopicProgress,
} from './docTopics';
import {
  buildGlobalLeaderboard,
  buildLeaderboardRecordForUser,
  computeAttemptXpGain,
  computeLevelProgress,
  computeStudentLevelingSummary,
  computeUnlockedLevelBadges,
  isBattleWinAttempt,
} from './leveling';
import {
  buildAttemptPerformanceInsight,
  buildClanImprovementTips,
  buildClanStandings,
  buildSuggestedFacultyReviewDraft,
  classifyClanTier,
  collectExcludedQuestionPrompts,
  computeAdaptiveSectionTargets,
  dedupeNonRepeatingQuestions,
  getNextClanProgression,
  normalizeQuestionStemKey,
  stepUpDifficulty,
} from './clanAndAdaptive';
import { looksLikeHtmlResponse, parseJsonResponseSafe, toNetlifyFunctionFallbackUrl } from './safeJson';
import netlifyApiHandler from '../../netlify/functions/api';
import { handleCloudflareApiRequest } from '../server/cloudflareApi';
import workerEntry from '../worker';
import {
  ALL_HAP_CURATED_QUESTIONS,
  HAP_CHAPTER_SEEDS,
  NO_DEADLINE_ISO,
  buildCanonicalHapSeedBundle,
} from '../data/hapCurriculum';
import {
  buildAdaptiveHapRetakeQuestions,
  decideAdaptiveDifficulty,
  resolveNonRepeatingQuizQuestions,
} from './hapAdaptiveFallback';
import {
  clearFastCacheSnapshot,
  loadFastCacheSnapshot,
  saveFastCacheSnapshot,
} from './fastCache';
import {
  getWorkspaceAccessToken,
  mergeParallelWorkspaceData,
  parseSheetTablesToDataset,
  serializeDatasetToSheetTables,
  setWorkspaceAccessToken,
  syncWorkspaceInParallel,
  WORKSPACE_SCOPES,
} from './googleSheetsFallback';
import {
  buildGoogleDocMirrorText,
  clearGoogleDocsMirrorCache,
  extractPlainTextFromGoogleDocJson,
  getGoogleDocBodyEndIndex,
  parseGoogleDocMirrorText,
} from './googleDocsMirror';
import {
  BOOTSTRAP_ADMIN_EMAILS,
  PREAUTHORIZED_TEACHER_EMAILS,
  emailToStaffInviteId,
  formatTeacherDisplayName,
  isBootstrapAdminEmail,
  isPreauthorizedTeacherEmail,
  resolveGoogleStaffRoleChoice,
} from './staffAuth';
import type { Attempt, AttemptAnswer, Batch, Flashcard, LeaderboardEntry, Quiz, StudyDoc, UserProfile } from '../types';

test('generateStudentId formats INSTCODE-YYYY-0001 cleanly', () => {
  assert.equal(generateStudentId('nis', 2026, 1), 'NIS-2026-0001');
  assert.equal(generateStudentId('bph-01', 2026, 42), 'BPH01-2026-0042');
});

test('generateSafePassword creates 10-char password without ambiguous chars', () => {
  for (let i = 0; i < 20; i++) {
    const pw = generateSafePassword(10);
    assert.equal(pw.length, 10);
    assert.equal(/[0Ol1I]/.test(pw), false);
  }
});

test('studentIdToSyntheticEmail and normalizeStudentIdInput normalize ID variants deterministically', () => {
  assert.equal(studentIdToSyntheticEmail('NIS-2026-0001'), 'nis-2026-0001@students.quizforge.local');
  assert.equal(normalizeStudentIdInput(' kvsr-2026-1 '), 'KVSR-2026-0001');
  assert.equal(normalizeStudentIdInput('KVSR 2026 0001'), 'KVSR-2026-0001');
  assert.equal(normalizeStudentIdInput('KVSR20260042'), 'KVSR-2026-0042');
  assert.equal(normalizeStudentIdInput('Y26BPH140005'), 'KVSR-2026-0005');
  assert.equal(normalizeStudentIdInput('BPH01-2026-42'), 'BPH01-2026-0042');
  assert.equal(studentIdToSyntheticEmail('Y26BPH140005'), 'kvsr-2026-0005@students.quizforge.local');
});

test('computeMissingSequenceIds & resolveRequestedStudentId detect missing IDs and prevent ID collisions cleanly', () => {
  const roster = [
    { role: 'student', studentId: 'KVSR-2026-0002', fullName: 'Ram Tejeswar' },
    { role: 'student', studentId: 'KVSR-2026-0003', fullName: 'Sai Sri Harsha' },
    { role: 'student', studentId: 'KVSR-2026-0004', fullName: 'Tejasri' },
  ];

  // Missing 0001 and 0005 in a 5-student expected window
  assert.deepEqual(computeMissingSequenceIds(roster, 'KVSR', 2026, 5), [
    'KVSR-2026-0001',
    'KVSR-2026-0005',
  ]);

  // Sequence helper skips over used IDs
  assert.equal(findNextUnusedStudentSeq(roster, 'KVSR', 2026, 2), 5);

  // Entering official roll Y26BPH140001 restores missing KVSR-2026-0001 automatically
  const restored = resolveRequestedStudentId({
    instCode: 'KVSR',
    year: 2026,
    rollNo: 'Y26BPH140001',
    existingStudents: roster,
    defaultNextSeq: 5,
  });
  assert.equal(restored.studentId, 'KVSR-2026-0001');
  assert.equal(restored.isExplicitId, true);
  assert.equal(restored.conflictError, undefined);

  // Requesting an active ID returns a helpful conflict message
  const duplicate = resolveRequestedStudentId({
    instCode: 'KVSR',
    year: 2026,
    requestedStudentId: 'KVSR-2026-0004',
    rollNo: 'R-4',
    existingStudents: roster,
    defaultNextSeq: 5,
  });
  assert.ok(duplicate.conflictError?.includes('Tejasri'));

  // Leaving Student ID blank with custom roll auto-assigns next unused sequence
  const autoNext = resolveRequestedStudentId({
    instCode: 'KVSR',
    year: 2026,
    rollNo: 'R-221',
    existingStudents: roster,
    defaultNextSeq: 4,
  });
  assert.equal(autoNext.studentId, 'KVSR-2026-0005');
  assert.equal(autoNext.isExplicitId, false);
});

test('validateDisplayName enforces length and profanity filter', () => {
  assert.equal(validateDisplayName('A').valid, false);
  assert.equal(validateDisplayName('A'.repeat(31)).valid, false);
  assert.equal(validateDisplayName('badshitname').valid, false);
  assert.equal(validateDisplayName('Aarav_Sharma').valid, true);
});

test('getPasswordStrength requires >= 8 chars and different from default', () => {
  const same = getPasswordStrength('Abcd2345', 'Abcd2345');
  assert.equal(same.valid, false);
  const strong = getPasswordStrength('GyanArena#2026', 'Abcd2345');
  assert.equal(strong.valid, true);
  assert.equal(strong.label, 'Strong');
});

test('canChangeDisplayName enforces 7-day cooldown', () => {
  const now = Date.parse('2026-11-26T12:00:00Z');
  assert.equal(canChangeDisplayName('2026-11-24T12:00:00Z', now).allowed, false);
  assert.equal(canChangeDisplayName('2026-11-10T12:00:00Z', now).allowed, true);
});

test('scoreQuizAttempt applies negative marking and computes weak topics', () => {
  const quiz: Quiz = {
    id: 'q1',
    instituteId: 'inst1',
    instituteAdminUid: 'adm1',
    ownerId: 'u1',
    title: 'Pharmacology Quiz',
    visibility: 'private',
    params: {
      numQuestions: 2,
      difficulty: 'Medium',
      questionTypes: ['MCQ'],
      subject: 'Pharmacology',
      chapter: 'Ch 1',
      topic: 'Receptors',
      bloomLevel: 'Understand',
      timerMode: 'none',
      timerSeconds: 0,
      negativeMarking: true,
      negativeValue: 0.25,
      language: 'English',
    },
    questions: [
      {
        id: 'qu1',
        question: 'Q1',
        type: 'MCQ',
        options: ['A', 'B'],
        correctAnswer: 'A',
        explanation: 'Exp',
        difficulty: 'Easy',
        bloomLevel: 'Remember',
        subject: 'Pharmacology',
        chapter: 'Ch 1',
        topic: 'Receptors',
      },
      {
        id: 'qu2',
        question: 'Q2',
        type: 'MCQ',
        options: ['A', 'B'],
        correctAnswer: 'B',
        explanation: 'Exp',
        difficulty: 'Hard',
        bloomLevel: 'Analyze',
        subject: 'Pharmacology',
        chapter: 'Ch 2',
        topic: 'Kinetics',
      },
    ],
    createdAt: '2026-11-20T00:00:00Z',
  };

  const res = scoreQuizAttempt(quiz, {
    qu1: { answer: 'A', timeSpentSec: 12 },
    qu2: { answer: 'A', timeSpentSec: 18 },
  });
  assert.equal(res.score, 0.75);
  assert.equal(res.accuracy, 50);
  const weak = computeWeakTopics(res.answers, 70);
  assert.equal(weak.length, 1);
  assert.equal(weak[0].topic, 'Kinetics');
});

test('calculateBattlePoints awards base + speed bonus and supports 2x powerup', () => {
  assert.equal(calculateBattlePoints(false, 2000, 15000, true), 0);
  assert.equal(calculateBattlePoints(true, 0, 15000, false), 150);
  assert.equal(calculateBattlePoints(true, 0, 15000, true), 300);
});

test('Leitner scheduler advances box on correct and resets to 1 on wrong', () => {
  const now = Date.parse('2026-11-26T00:00:00Z');
  const next = scheduleNextLeitnerBox(2, true, now);
  assert.equal(next.box, 3);
  const reset = scheduleNextLeitnerBox(4, false, now);
  assert.equal(reset.box, 1);

  const cards: Flashcard[] = [
    { id: 'c1', instituteId: 'i1', instituteAdminUid: 'a1', userId: 'u1', subject: 'S', chapter: 'C', front: 'F', back: 'B', box: 1, nextReviewAt: '2026-11-25T00:00:00Z' },
    { id: 'c2', instituteId: 'i1', instituteAdminUid: 'a1', userId: 'u1', subject: 'S', chapter: 'C', front: 'F', back: 'B', box: 2, nextReviewAt: '2026-11-29T00:00:00Z' },
  ];
  assert.equal(getDueFlashcards(cards, now).length, 1);
});

test('detectPerformanceAlerts flags 15%+ score drop and 7+ days inactivity', () => {
  const now = Date.parse('2026-11-26T00:00:00Z');
  const baseParams: Quiz['params'] = {
    numQuestions: 10,
    difficulty: 'Medium',
    questionTypes: ['MCQ'],
    subject: 'Chemistry',
    chapter: 'Ch 1',
    topic: 'Bonds',
    bloomLevel: 'Apply',
    timerMode: 'none',
    timerSeconds: 0,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English',
  };
  const attempts: Attempt[] = [
    { id: 'a1', instituteId: 'i1', instituteAdminUid: 'adm', userId: 's1', quizId: 'q1', quizTitle: 'Q', source: 'self', mode: 'exam', params: baseParams, score: 5, maxScore: 10, accuracy: 50, timeTakenSec: 120, answers: [], createdAt: '2026-11-25T00:00:00Z' },
    { id: 'a2', instituteId: 'i1', instituteAdminUid: 'adm', userId: 's1', quizId: 'q1', quizTitle: 'Q', source: 'self', mode: 'exam', params: baseParams, score: 5, maxScore: 10, accuracy: 55, timeTakenSec: 120, answers: [], createdAt: '2026-11-24T00:00:00Z' },
    { id: 'a3', instituteId: 'i1', instituteAdminUid: 'adm', userId: 's1', quizId: 'q1', quizTitle: 'Q', source: 'self', mode: 'exam', params: baseParams, score: 9, maxScore: 10, accuracy: 90, timeTakenSec: 120, answers: [], createdAt: '2026-11-20T00:00:00Z' },
  ];
  const alerts = detectPerformanceAlerts(['s1', 's2'], attempts, now);
  assert.equal(alerts.some((a) => a.userId === 's1' && a.type === 'score_drop'), true);
  assert.equal(alerts.some((a) => a.userId === 's2' && a.type === 'inactive'), true);
});

test('CSV parser and exporter round-trip cleanly', () => {
  const parsed = parseStudentsCsv('Name,Roll,Batch,Phone,Email\nPriya Nair,R101,B.Pharm Y2,9876543210,priya@example.com');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].fullName, 'Priya Nair');
  const csv = exportRowsToCsv(['Name', 'ID'], [['Priya, Nair', 'NIS-2026-0001']]);
  assert.equal(csv.includes('"Priya, Nair"'), true);
});

test('streakCalendar aggregates daily activity, builds month grid, and computes streak insights', () => {
  const refDate = new Date(2026, 10, 26, 12, 0, 0); // Nov 26, 2026
  const baseParams: Quiz['params'] = {
    numQuestions: 4,
    difficulty: 'Medium',
    questionTypes: ['MCQ'],
    subject: 'Pharmacology',
    chapter: 'PK',
    topic: 'Clearance',
    bloomLevel: 'Apply',
    timerMode: 'none',
    timerSeconds: 0,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English',
  };
  const d26 = new Date(2026, 10, 26, 9, 0, 0).toISOString();
  const d25 = new Date(2026, 10, 25, 10, 0, 0).toISOString();
  const d24 = new Date(2026, 10, 24, 15, 0, 0).toISOString();

  const attempts: Attempt[] = [
    {
      id: 'att1',
      instituteId: 'i1',
      instituteAdminUid: 'adm',
      userId: 'u1',
      quizId: 'q1',
      quizTitle: 'Quiz 1',
      source: 'self',
      mode: 'practice',
      params: baseParams,
      score: 4,
      maxScore: 4,
      accuracy: 100,
      timeTakenSec: 60,
      answers: [
        { questionId: '1', selectedAnswer: 'a', correctAnswer: 'a', correct: true, timeSpentSec: 15, subject: 'Pharmacology', chapter: 'PK', topic: 'Clearance', difficulty: 'Medium', bloomLevel: 'Apply', type: 'MCQ' },
        { questionId: '2', selectedAnswer: 'a', correctAnswer: 'a', correct: true, timeSpentSec: 15, subject: 'Pharmacology', chapter: 'PK', topic: 'Clearance', difficulty: 'Medium', bloomLevel: 'Apply', type: 'MCQ' },
      ],
      createdAt: d26,
    },
    {
      id: 'att2',
      instituteId: 'i1',
      instituteAdminUid: 'adm',
      userId: 'u1',
      quizId: 'q2',
      quizTitle: 'Quiz 2',
      source: 'self',
      mode: 'exam',
      params: baseParams,
      score: 3,
      maxScore: 4,
      accuracy: 75,
      timeTakenSec: 80,
      answers: [
        { questionId: '1', selectedAnswer: 'a', correctAnswer: 'a', correct: true, timeSpentSec: 20, subject: 'Pharmacology', chapter: 'PK', topic: 'Clearance', difficulty: 'Medium', bloomLevel: 'Apply', type: 'MCQ' },
      ],
      createdAt: d25,
    },
  ];
  const flashcards: Flashcard[] = [
    {
      id: 'fc1',
      instituteId: 'i1',
      instituteAdminUid: 'adm',
      userId: 'u1',
      front: 'Q',
      back: 'A',
      subject: 'Pharmacology',
      chapter: 'PK',
      box: 2,
      nextReviewAt: d26,
      lastReviewedAt: d24,
    },
  ];

  const activityMap = buildStudyActivityMap(attempts, flashcards, 'u1');
  assert.equal(activityMap[toLocalDateKey(refDate)].quizzesCount, 1);
  assert.equal(activityMap[toLocalDateKey(refDate)].questionsAnswered, 2);
  assert.equal(activityMap['2026-11-24'].flashcardsCount, 1);

  const grid = buildCalendarMonthGrid(2026, 10, activityMap, refDate);
  assert.equal(grid.length, 35);
  const todayCell = grid.find((c) => c.dateKey === '2026-11-26');
  assert.equal(todayCell?.isToday, true);
  assert.equal(todayCell?.activity?.avgAccuracy, 100);

  const insights = computeStreakInsights(activityMap, 1, refDate);
  assert.equal(insights.currentStreak, 3);
  assert.equal(insights.studiedToday, true);
  assert.equal(insights.activeDaysLast30, 3);
});

test('docTopics filters accessible docs, builds topic content, and summarizes student scores', () => {
  const docs: StudyDoc[] = [
    {
      id: 'doc_1',
      instituteId: 'i1',
      instituteAdminUid: 'adm1',
      uploadedBy: 't1',
      uploadedByName: 'Prof. Meera',
      title: 'Pharmacology Unit 1',
      fileName: 'unit1.pdf',
      fileType: 'application/pdf',
      subject: 'Pharmacology',
      chapter: 'ANS',
      batchIds: ['b1'],
      published: true,
      topics: [
        {
          id: 'doc_1_t1',
          title: 'Muscarinic Receptors',
          summary: 'M1-M5 signaling pathways',
          keyPoints: ['M2 is Gi-coupled'],
          sourceExcerpt: 'M2 slows SA node firing.',
          difficulty: 'Easy',
          order: 1,
        },
        {
          id: 'doc_1_t2',
          title: 'Organophosphates',
          summary: 'Irreversible AChE inhibitors',
          keyPoints: ['Atropine + Pralidoxime'],
          sourceExcerpt: 'Give atropine first for bronchorrhea.',
          difficulty: 'Hard',
          order: 2,
        },
      ],
      createdAt: '2026-11-25T10:00:00Z',
    },
    {
      id: 'doc_2',
      instituteId: 'i1',
      instituteAdminUid: 'adm1',
      uploadedBy: 't1',
      uploadedByName: 'Prof. Meera',
      title: 'Draft Notes',
      fileName: 'draft.txt',
      fileType: 'text/plain',
      subject: 'Pharmaceutics',
      chapter: 'Tablets',
      batchIds: ['b1'],
      published: false,
      topics: [],
      createdAt: '2026-11-26T10:00:00Z',
    },
  ];

  // Staff sees all docs; student in b1 only sees published doc_1; student in b2 sees none
  assert.equal(getAccessibleStudyDocs(docs, 'teacher', []).length, 2);
  assert.equal(getAccessibleStudyDocs(docs, 'student', ['b1']).map((d) => d.id).join(','), 'doc_1');
  assert.equal(getAccessibleStudyDocs(docs, 'student', ['b2']).length, 0);

  const built = buildTopicsSourceContent(docs[0], ['doc_1_t2']);
  assert.equal(built.selectedTopics.length, 1);
  assert.equal(built.combinedTopicLabel, 'Organophosphates');
  assert.equal(built.combinedSourceText.includes('Atropine + Pralidoxime'), true);

  const baseParams: Quiz['params'] = {
    numQuestions: 5,
    difficulty: 'Mixed',
    questionTypes: ['MCQ'],
    subject: 'Pharmacology',
    chapter: 'ANS',
    topic: 'Muscarinic Receptors',
    bloomLevel: 'Understand',
    timerMode: 'none',
    timerSeconds: 0,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English',
  };
  const attempts: Attempt[] = [
    {
      id: 'att_d1',
      instituteId: 'i1',
      instituteAdminUid: 'adm1',
      userId: 's1',
      quizId: 'q1',
      quizTitle: 'Topic Quiz 1',
      source: 'doc_topic',
      mode: 'practice',
      docId: 'doc_1',
      topicIds: ['doc_1_t1'],
      topicTitles: ['Muscarinic Receptors'],
      params: baseParams,
      score: 4,
      maxScore: 5,
      accuracy: 80,
      timeTakenSec: 60,
      answers: [],
      createdAt: '2026-11-26T09:00:00Z',
    },
    {
      id: 'att_d2',
      instituteId: 'i1',
      instituteAdminUid: 'adm1',
      userId: 's2',
      quizId: 'q2',
      quizTitle: 'Topic Quiz 2',
      source: 'doc_topic',
      mode: 'exam',
      docId: 'doc_1',
      topicIds: ['doc_1_t1'],
      topicTitles: ['Muscarinic Receptors'],
      params: baseParams,
      score: 5,
      maxScore: 5,
      accuracy: 100,
      timeTakenSec: 45,
      answers: [],
      createdAt: '2026-11-26T11:00:00Z',
    },
  ];

  const docAttempts = getAttemptsForStudyDoc(attempts, docs[0], 'doc_1_t1');
  assert.equal(docAttempts.length, 2);
  assert.equal(docAttempts[0].id, 'att_d2');

  const summary = summarizeTopicScores(docs[0], attempts);
  assert.equal(summary[0].attemptCount, 2);
  assert.equal(summary[0].uniqueStudents, 2);
  assert.equal(summary[0].avgAccuracy, 90);
  assert.equal(summary[1].attemptCount, 0);

  const normalized = normalizeParsedTopics(
    [
      {
        title: 'Topic Alpha',
        summary: 'Short overview',
        keyPoints: ['Fact 1', ''],
        sourceExcerpt: 'Detailed text',
        difficulty: 'InvalidDiff',
      },
      { title: '', summary: 'Missing title ignored' },
    ],
    'doc_test'
  );
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].id, 'doc_test_t_1');
  assert.equal(normalized[0].difficulty, 'Medium');
  assert.deepEqual(normalized[0].keyPoints, ['Fact 1']);
});

test('Integers normalization and grading accepts valid integer forms and rejects non-integers', () => {
  assert.equal(normalizeIntegerAnswer(' 42 '), '42');
  assert.equal(normalizeIntegerAnswer('+15'), '15');
  assert.equal(normalizeIntegerAnswer('-7.0'), '-7');
  assert.equal(normalizeIntegerAnswer('1,200'), '1200');
  assert.equal(normalizeIntegerAnswer('-0'), '0');
  assert.equal(normalizeIntegerAnswer('42.5'), null);
  assert.equal(normalizeIntegerAnswer('forty two'), null);

  const intQ: Quiz['questions'][number] = {
    id: 'qi1',
    question: 'Calculate integer clearance rate in mL/min.',
    type: 'Integers',
    options: [],
    correctAnswer: '125',
    explanation: 'Clearance = 125 mL/min.',
    difficulty: 'Medium',
    stage: 'Applicative',
    bloomLevel: 'Apply',
    subject: 'Pharmacology',
    chapter: 'PK',
    topic: 'Clearance',
  };
  assert.equal(isQuestionAnswerCorrect(intQ, ' 125 '), true);
  assert.equal(isQuestionAnswerCorrect(intQ, '125.0'), true);
  assert.equal(isQuestionAnswerCorrect(intQ, '126'), false);
  assert.equal(isQuestionAnswerCorrect(intQ, '125.5'), false);
});

test('computeProgressiveStageCounts allocates Understanding -> Applicative -> Capability across sizes', () => {
  assert.deepEqual(computeProgressiveStageCounts(5), { understanding: 2, applicative: 2, capability: 1 });
  assert.deepEqual(computeProgressiveStageCounts(6), { understanding: 2, applicative: 2, capability: 2 });
  assert.deepEqual(computeProgressiveStageCounts(10), { understanding: 4, applicative: 3, capability: 3 });
  assert.deepEqual(computeProgressiveStageCounts(12), { understanding: 5, applicative: 4, capability: 3 });
});

test('enforceProgressiveQuestionOrder sorts stages and guarantees Hard capability questions', () => {
  const mkQ = (id: string, stage?: Quiz['questions'][number]['stage'], difficulty: 'Easy' | 'Medium' | 'Hard' = 'Medium'): Quiz['questions'][number] => ({
    id,
    question: `Question ${id}`,
    type: 'MCQ',
    options: ['A', 'B'],
    correctAnswer: 'A',
    explanation: 'Exp',
    difficulty,
    ...(stage ? { stage } : {}),
    bloomLevel: 'Apply',
    subject: 'Pharmacology',
    chapter: 'Ch 1',
    topic: 'Topic 1',
  });

  const shuffled = [
    mkQ('q_cap', 'Capability', 'Medium'),
    mkQ('q_app', 'Applicative', 'Medium'),
    mkQ('q_und', 'Understanding', 'Easy'),
  ];
  const ordered = enforceProgressiveQuestionOrder(shuffled);
  assert.deepEqual(ordered.map((q) => q.id), ['q_und', 'q_app', 'q_cap']);
  assert.equal(ordered[2].difficulty, 'Hard');

  const untagged = [mkQ('u1', undefined, 'Hard'), mkQ('u2', undefined, 'Easy'), mkQ('u3', undefined, 'Medium'), mkQ('u4', undefined, 'Easy'), mkQ('u5', undefined, 'Hard')];
  const assigned = enforceProgressiveQuestionOrder(untagged);
  assert.deepEqual(assigned.map((q) => q.stage), ['Understanding', 'Understanding', 'Applicative', 'Applicative', 'Capability']);
  assert.equal(assigned[4].difficulty, 'Hard');
});

test('computeStageBreakdown and summarizeQuizActivities aggregate stage accuracy and noticed activity flags', () => {
  const breakdown = computeStageBreakdown([
    { questionId: '1', selectedAnswer: 'A', correct: true, timeSpentSec: 10, subject: 'S', chapter: 'C', topic: 'T', difficulty: 'Easy', stage: 'Understanding', bloomLevel: 'Understand', type: 'MCQ' },
    { questionId: '2', selectedAnswer: 'B', correct: false, timeSpentSec: 12, subject: 'S', chapter: 'C', topic: 'T', difficulty: 'Easy', stage: 'Understanding', bloomLevel: 'Understand', type: 'MCQ' },
    { questionId: '3', selectedAnswer: '42', correct: true, timeSpentSec: 15, subject: 'S', chapter: 'C', topic: 'T', difficulty: 'Medium', stage: 'Applicative', bloomLevel: 'Apply', type: 'Integers' },
    { questionId: '4', selectedAnswer: 'A', correct: false, timeSpentSec: 20, subject: 'S', chapter: 'C', topic: 'T', difficulty: 'Hard', stage: 'Capability', bloomLevel: 'Analyze', type: 'MCQ' },
  ]);
  assert.deepEqual(breakdown, [
    { stage: 'Understanding', attempted: 2, correct: 1, accuracy: 50 },
    { stage: 'Applicative', attempted: 1, correct: 1, accuracy: 100 },
    { stage: 'Capability', attempted: 1, correct: 0, accuracy: 0 },
  ]);

  const summary = summarizeQuizActivities([
    { id: 'e1', type: 'fullscreen_enter', label: 'Entered fullscreen', timestamp: '2026-11-27T10:00:00Z' },
    { id: 'e2', type: 'tab_switch', label: 'Switched tab', timestamp: '2026-11-27T10:01:00Z' },
    { id: 'e3', type: 'fullscreen_exit', label: 'Exited fullscreen', timestamp: '2026-11-27T10:01:05Z' },
    { id: 'e4', type: 'copy_attempt', label: 'Copied question text', timestamp: '2026-11-27T10:02:00Z' },
  ]);
  assert.deepEqual(summary, {
    tabSwitches: 1,
    windowBlurs: 0,
    fullscreenExits: 1,
    copyAttempts: 1,
    totalFlaggedEvents: 3,
    usedFullscreen: true,
  });
});

test('Production initial workspace contains zero demo users, assignments, quizzes, or fake results', () => {
  const seed = createEmptyWorkspaceData();
  assert.equal(seed.institute.code, 'KVSR');
  assert.equal(
    seed.institute.name,
    'K.V.S.R. Siddhartha College of Pharmaceutical Sciences, Vijayawada'
  );
  assert.equal(seed.batches.length, 0);
  assert.equal(seed.users.length, 0);
  assert.equal(seed.quizzes.length, 0);
  assert.equal(seed.assignments.length, 0);
  assert.equal(seed.notifications.length, 0);
  assert.equal(seed.announcements.length, 0);
  assert.equal(seed.attempts.length, 0);
  assert.equal(seed.submissions.length, 0);
});

test('NVIDIA NIM & OpenRouter AI helpers extract JSON, route providers, and validate progressive questions', () => {
  const withFence = `<think>Reasoning trace here</think>\n\`\`\`json\n{"title":"HAP Quiz","ok":true}\n\`\`\``;
  const parsed = extractJsonObject<{ title: string; ok: boolean }>(withFence);
  assert.equal(parsed.title, 'HAP Quiz');
  assert.equal(parsed.ok, true);

  assert.deepEqual(
    buildProviderOrder(undefined, { google: true, openrouter: true, nvidia: true }),
    ['google', 'openrouter', 'nvidia']
  );
  assert.deepEqual(
    buildProviderOrder('openrouter,nvidia,google', { google: true, openrouter: true, nvidia: true }),
    ['openrouter', 'nvidia', 'google']
  );
  assert.deepEqual(
    buildProviderOrder('google,openrouter,nvidia', {
      google: true,
      openrouter: true,
      nvidia: true,
      hasBinaryPdf: true,
    }),
    ['google', 'openrouter']
  );
  assert.deepEqual(
    buildProviderOrder(undefined, { google: false, openrouter: true, nvidia: true }),
    ['openrouter', 'nvidia']
  );
  assert.deepEqual(
    buildProviderOrder(undefined, { google: false, openrouter: false, nvidia: false }),
    []
  );

  assert.equal(normalizeQuestionType('Integer', 'MCQ'), 'Integers');
  assert.equal(normalizeQuestionType('Multiple Choice', 'MCQ'), 'MCQ');

  const validated = validateGeneratedQuestions(
    [
      {
        question: 'Compute total ATP yield in glycolysis net?',
        type: 'Integer',
        options: [],
        correctAnswer: '2 ATP',
        explanation: 'Net gain is 2 ATP.',
        difficulty: 'Medium',
        stage: 'Applicative',
        bloomLevel: 'Apply',
        subject: 'Biochemistry',
        chapter: 'Metabolism',
        topic: 'Glycolysis',
      },
      {
        question: 'Which organelle performs oxidative phosphorylation?',
        type: 'MCQ',
        options: ['Mitochondria', 'Ribosome', 'Golgi', 'Lysosome'],
        correctAnswer: 'Mitochondria',
        explanation: 'Inner mitochondrial membrane.',
        difficulty: 'Easy',
        stage: 'Understanding',
        bloomLevel: 'Remember',
        subject: 'HAP',
        chapter: 'Cell',
        topic: 'Organelles',
      },
      {
        question: 'Analyze baroreceptor reflex during hemorrhage.',
        type: 'MCQ',
        options: ['Sympathetic rise', 'Vagal rise', 'Renin drop', 'Vasodilation'],
        correctAnswer: 'Sympathetic rise',
        explanation: 'Restores arterial pressure.',
        difficulty: 'Medium',
        stage: 'Capability',
        bloomLevel: 'Analyze',
        subject: 'HAP',
        chapter: 'CVS',
        topic: 'Reflex',
      },
    ],
    {
      numQuestions: 3,
      difficulty: 'Mixed',
      questionTypes: ['MCQ', 'Integers'],
      subject: 'HAP',
      chapter: 'Cell',
      topic: 'General',
      bloomLevel: 'Understand',
      timerMode: 'none',
      timerSeconds: 0,
      negativeMarking: false,
      negativeValue: 0,
      language: 'English',
    }
  );
  assert.ok(validated && validated.length === 3);
  assert.equal(validated[0].stage, 'Understanding');
  assert.equal(validated[1].stage, 'Applicative');
  assert.equal(validated[1].type, 'Integers');
  assert.equal(validated[1].correctAnswer, '2');
  assert.equal(validated[2].stage, 'Capability');
  assert.equal(validated[2].difficulty, 'Hard');
});

test('isBattleWinAttempt detects genuine multiplayer battle victories', () => {
  assert.equal(
    isBattleWinAttempt({ source: 'battle', battleWon: true, battleRank: 1, battlePlayersCount: 3, score: 120 }),
    true
  );
  assert.equal(
    isBattleWinAttempt({ source: 'battle', battleRank: 1, battlePlayersCount: 4, score: 90 }),
    true
  );
  assert.equal(
    isBattleWinAttempt({ source: 'battle', battleRank: 2, battlePlayersCount: 4, score: 85 }),
    false
  );
  assert.equal(
    isBattleWinAttempt({ source: 'battle', battleRank: 1, battlePlayersCount: 1, score: 50 }),
    false
  );
  assert.equal(
    isBattleWinAttempt({ source: 'battle', battleRank: 1, battlePlayersCount: 3, score: 0 }),
    false
  );
  assert.equal(
    isBattleWinAttempt({ source: 'self', battleWon: true, battleRank: 1, battlePlayersCount: 2, score: 100 }),
    false
  );
});

function makeAttemptAnswers(prefix: string, count: number, correctCount: number): AttemptAnswer[] {
  return Array.from({ length: count }, (_, i) => ({
    questionId: `${prefix}-${i}`,
    selectedAnswer: 'A',
    correct: i < correctCount,
    timeSpentSec: 9,
    subject: 'Pharmaceutics',
    chapter: 'Unit 1',
    topic: 'Dosage Forms',
    difficulty: 'Medium',
    bloomLevel: 'Understand',
    type: 'MCQ',
  }));
}

test('computeAttemptXpGain rewards quiz accuracy mastery and battle podium finishes', () => {
  const perfectQuizXp = computeAttemptXpGain({
    source: 'self',
    accuracy: 100,
    score: 5,
    answers: makeAttemptAnswers('q', 5, 5),
  });
  assert.equal(perfectQuizXp, 110);

  const battleWinXp = computeAttemptXpGain({
    source: 'battle',
    accuracy: 80,
    score: 250,
    battleRank: 1,
    battlePlayersCount: 4,
    battleWon: true,
    answers: makeAttemptAnswers('bq', 5, 4),
  });
  assert.equal(battleWinXp, 232);

  const battleThirdXp = computeAttemptXpGain({
    source: 'battle',
    accuracy: 60,
    score: 120,
    battleRank: 3,
    battlePlayersCount: 4,
    battleWon: false,
    answers: makeAttemptAnswers('bq3', 5, 3),
  });
  assert.equal(battleThirdXp, 94);

  assert.equal(
    computeAttemptXpGain({
      source: 'self',
      accuracy: 50,
      score: 1,
      answers: [],
      xpEarned: 345,
    }),
    345
  );
});

test('computeLevelProgress calculates level tiers, XP into level, and progress percentages', () => {
  const start = computeLevelProgress(0);
  assert.equal(start.level, 1);
  assert.equal(start.title, 'Initiate');
  assert.equal(start.xpIntoLevel, 0);
  assert.equal(start.xpRequiredForLevel, 150);
  assert.equal(start.xpToNextLevel, 150);
  assert.equal(start.progressPercent, 0);

  const midpoint = computeLevelProgress(75);
  assert.equal(midpoint.level, 1);
  assert.equal(midpoint.progressPercent, 50);

  const levelTwo = computeLevelProgress(150);
  assert.equal(levelTwo.level, 2);
  assert.equal(levelTwo.title, 'Apprentice');
  assert.equal(levelTwo.xpIntoLevel, 0);
  assert.equal(levelTwo.xpToNextLevel, 200);
  assert.equal(levelTwo.progressPercent, 0);

  const apex = computeLevelProgress(6600);
  assert.equal(apex.level, 11);
  assert.equal(apex.title, 'Apex Laureate');
  assert.equal(apex.xpIntoLevel, 0);
  assert.equal(apex.xpToNextLevel, 1400);
});

test('computeStudentLevelingSummary aggregates quiz performance and battle wins accurately', () => {
  const baseParams = {
    numQuestions: 5,
    difficulty: 'Mixed' as const,
    questionTypes: ['MCQ' as const],
    subject: 'Pharmaceutics',
    chapter: 'Unit 1',
    topic: 'Dosage Forms',
    bloomLevel: 'Understand' as const,
    timerMode: 'none' as const,
    timerSeconds: 0,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English' as const,
  };

  const attempts: Attempt[] = [
    {
      id: 'att-q1',
      instituteId: 'inst-1',
      instituteAdminUid: 'admin-1',
      userId: 'stu-1',
      quizId: 'quiz-1',
      quizTitle: 'Dosage Forms Practice',
      source: 'self',
      mode: 'practice',
      params: baseParams,
      score: 5,
      maxScore: 5,
      accuracy: 100,
      timeTakenSec: 45,
      answers: makeAttemptAnswers('q', 5, 5),
      xpEarned: 110,
      createdAt: '2026-11-28T08:00:00.000Z',
    },
    {
      id: 'att-b1',
      instituteId: 'inst-1',
      instituteAdminUid: 'admin-1',
      userId: 'stu-1',
      quizId: 'quiz-2',
      quizTitle: 'Arena Battle: Dosage Forms',
      source: 'battle',
      mode: 'battle',
      params: baseParams,
      score: 300,
      maxScore: 5,
      accuracy: 80,
      timeTakenSec: 30,
      answers: makeAttemptAnswers('b', 5, 4),
      battleRank: 1,
      battlePlayersCount: 3,
      battleWon: true,
      xpEarned: 232,
      createdAt: '2026-11-28T08:15:00.000Z',
    },
  ];

  const summary = computeStudentLevelingSummary(120, attempts, 0);
  assert.equal(summary.quizXp, 110);
  assert.equal(summary.battleXp, 232);
  assert.equal(summary.totalXp, 342);
  assert.equal(summary.quizAttemptsCount, 1);
  assert.equal(summary.battlePlayed, 1);
  assert.equal(summary.battleWins, 1);
  assert.equal(summary.avgAccuracy, 90);
  assert.equal(summary.highAccuracyCount, 2);
  assert.equal(summary.levelProgress.level, 2);
  assert.equal(summary.levelProgress.title, 'Apprentice');
  assert.equal(summary.levelProgress.xpToNextLevel, 8);

  const badges = computeUnlockedLevelBadges(['First Victory'], summary, { accuracy: 100 });
  assert.deepEqual(badges, ['First Victory', 'Perfect Score']);

  const highSummary = computeStudentLevelingSummary(1150, attempts, 3);
  const highBadges = computeUnlockedLevelBadges([], highSummary);
  assert.equal(highBadges.includes('First Victory'), true);
  assert.equal(highBadges.includes('Arena Champion'), true);
  assert.equal(highBadges.includes('Level 5 Scholar'), true);
  assert.equal(highBadges.includes('Scholar 1K'), true);
});

test('Bloom breakdown, where-to-improve advice, Match shuffling, and duration formatting work cleanly', () => {
  const answers: AttemptAnswer[] = [
    {
      questionId: 'b1',
      questionText: 'Define isotonicity',
      selectedAnswer: 'Same osmotic pressure',
      correctAnswer: 'Same osmotic pressure',
      correct: true,
      timeSpentSec: 15,
      subject: 'Pharmaceutics',
      chapter: 'Ch 1',
      topic: 'Solutions',
      difficulty: 'Easy',
      stage: 'Understanding',
      bloomLevel: 'Remember',
      type: 'True/False',
    },
    {
      questionId: 'b2',
      questionText: 'Evaluate clinical buffering failure',
      selectedAnswer: 'Wrong',
      correctAnswer: 'pH drift',
      correct: false,
      timeSpentSec: 40,
      subject: 'Pharmaceutics',
      chapter: 'Ch 1',
      topic: 'Solutions',
      difficulty: 'Hard',
      stage: 'Capability',
      bloomLevel: 'Evaluate',
      type: 'Fill in the blank',
    },
  ];

  const bloom = computeBloomBreakdown(answers);
  assert.equal(bloom.find((b) => b.bloomLevel === 'Remember')?.accuracy, 100);
  assert.equal(bloom.find((b) => b.bloomLevel === 'Evaluate')?.accuracy, 0);

  const advice = generateWhereToImproveAdvice(answers);
  assert.equal(advice.weakBlooms[0].bloomLevel, 'Evaluate');
  assert.equal(advice.suggestions.some((s) => s.includes('Evaluate')), true);

  const pairs = [
    { left: 'Item 1', right: 'Def A' },
    { left: 'Item 2', right: 'Def B' },
    { left: 'Item 3', right: 'Def C' },
  ];
  const shuffled = getShuffledMatchRightOptions('q_match_1', pairs);
  assert.equal(shuffled.length, 3);
  assert.deepEqual([...shuffled].sort(), ['Def A', 'Def B', 'Def C']);
  assert.notDeepEqual(shuffled, ['Def A', 'Def B', 'Def C']);

  assert.equal(formatDurationCompact(45), '45s');
  assert.equal(formatDurationCompact(125), '2m 5s');
  assert.equal(formatDurationCompact(1200), '20m');
});

test('Chapters, 20m/10m timing defaults, non-repeating questions, student curriculum & staff progress compute accurately', () => {
  const normalized = normalizeParsedTopics(
    [
      {
        chapterTitle: 'Chapter 1: Cell Biology',
        title: 'Mitochondria & ATP',
        summary: 'Cellular respiration',
        keyPoints: ['Inner membrane ETC'],
        sourceExcerpt: 'Detailed mitochondrial notes',
        difficulty: 'Medium',
      },
      {
        chapterTitle: 'Chapter 2: Tissues',
        title: 'Epithelial Lining',
        summary: 'Protection & absorption',
        keyPoints: ['Tight junctions'],
        sourceExcerpt: 'Detailed tissue notes',
        difficulty: 'Easy',
        readMinutes: 20,
        quizMinutes: 10,
      },
    ],
    'doc_ch'
  );
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].chapterTitle, 'Chapter 1: Cell Biology');
  assert.equal(normalized[0].readMinutes, 20);
  assert.equal(normalized[0].quizMinutes, 10);

  const doc: StudyDoc = {
    id: 'doc_ch',
    instituteId: 'i1',
    instituteAdminUid: 'adm',
    uploadedBy: 't1',
    uploadedByName: 'Prof. Kumar',
    title: 'HAP Chapters 1 & 2',
    fileName: 'hap.pdf',
    fileType: 'application/pdf',
    subject: 'HAP-I',
    chapter: 'Foundations',
    batchIds: ['b1'],
    published: true,
    topics: normalized,
    createdAt: '2026-11-28T08:00:00Z',
  };

  const chapters = groupDocTopicsByChapter(doc);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].chapterTitle, 'Chapter 1: Cell Biology');
  assert.equal(chapters[1].chapterTitle, 'Chapter 2: Tissues');

  const baseParams: Quiz['params'] = {
    numQuestions: 6,
    difficulty: 'Mixed',
    questionTypes: ['Match the following', 'Fill in the blank', 'True/False'],
    subject: 'HAP-I',
    chapter: 'Foundations',
    topic: 'Mitochondria & ATP',
    bloomLevel: 'Understand',
    timerMode: 'total',
    timerSeconds: 600,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English',
  };

  const attempts: Attempt[] = [
    {
      id: 'att_fail',
      instituteId: 'i1',
      instituteAdminUid: 'adm',
      userId: 'stu_a',
      quizId: 'q1',
      quizTitle: 'Eval 1',
      source: 'doc_topic',
      mode: 'exam',
      docId: 'doc_ch',
      topicIds: ['doc_ch_t_1'],
      topicTitles: ['Mitochondria & ATP'],
      params: baseParams,
      score: 2,
      maxScore: 6,
      accuracy: 33,
      timeTakenSec: 420,
      readingTimeSec: 1180,
      attemptNumber: 1,
      answers: [
        {
          questionId: 'q1a',
          questionText: 'Where does the Krebs cycle occur?',
          selectedAnswer: 'Cytosol',
          correctAnswer: 'Mitochondrial matrix',
          correct: false,
          timeSpentSec: 30,
          subject: 'HAP-I',
          chapter: 'Foundations',
          topic: 'Mitochondria & ATP',
          difficulty: 'Medium',
          bloomLevel: 'Remember',
          type: 'Fill in the blank',
        },
      ],
      createdAt: '2026-11-28T08:10:00Z',
    },
    {
      id: 'att_pass',
      instituteId: 'i1',
      instituteAdminUid: 'adm',
      userId: 'stu_a',
      quizId: 'q2',
      quizTitle: 'Eval 2',
      source: 'doc_topic',
      mode: 'exam',
      docId: 'doc_ch',
      topicIds: ['doc_ch_t_1'],
      topicTitles: ['Mitochondria & ATP'],
      params: baseParams,
      score: 5,
      maxScore: 6,
      accuracy: 83,
      timeTakenSec: 360,
      readingTimeSec: 300,
      attemptNumber: 2,
      answers: [
        {
          questionId: 'q2a',
          questionText: 'Match complex I-IV inhibitors with targets',
          selectedAnswer: '{}',
          correctAnswer: '{}',
          correct: true,
          timeSpentSec: 45,
          subject: 'HAP-I',
          chapter: 'Foundations',
          topic: 'Mitochondria & ATP',
          difficulty: 'Hard',
          bloomLevel: 'Analyze',
          type: 'Match the following',
        },
      ],
      createdAt: '2026-11-28T08:30:00Z',
    },
  ];

  const prevQs = extractPreviouslyAskedQuestions(attempts, 'doc_ch', ['doc_ch_t_1'], ['Mitochondria & ATP']);
  assert.deepEqual(prevQs, [
    'Where does the Krebs cycle occur?',
    'Match complex I-IV inhibitors with targets',
  ]);

  const stuSummary = computeStudentCurriculumProgress([doc], attempts, 'stu_a');
  assert.equal(stuSummary.totalTopics, 2);
  assert.equal(stuSummary.completedTopics, 1);
  assert.equal(stuSummary.uncompletedTopics, 1);
  assert.equal(stuSummary.completionPercent, 50);
  assert.equal(stuSummary.totalAttempts, 2);
  assert.equal(stuSummary.avgAccuracy, 58);
  assert.equal(stuSummary.totalTimeTakenSec, 780);
  assert.equal(stuSummary.totalReadingTimeSec, 1480);

  assert.equal(stuSummary.perTopic[0].completed, true);
  assert.equal(stuSummary.perTopic[0].status, 'completed');
  assert.equal(stuSummary.perTopic[0].attemptsCount, 2);
  assert.equal(stuSummary.perTopic[0].attemptsToComplete, 2);
  assert.equal(stuSummary.perTopic[1].completed, false);
  assert.equal(stuSummary.perTopic[1].status, 'not_started');

  const staffRows = computeAllStudentsTopicProgress(
    [doc],
    [
      {
        uid: 'stu_a',
        role: 'student',
        instituteId: 'i1',
        instituteAdminUid: 'adm',
        fullName: 'Student A',
        email: 'a@test.local',
        studentId: 'KVSR-2026-0001',
        batchIds: ['b1'],
        displayName: 'StuA',
        onboardingComplete: true,
        streak: 1,
        xp: 0,
        badges: [],
        disabled: false,
        createdAt: '2026-11-28T00:00:00Z',
      },
      {
        uid: 'stu_b',
        role: 'student',
        instituteId: 'i1',
        instituteAdminUid: 'adm',
        fullName: 'Student B',
        email: 'b@test.local',
        studentId: 'KVSR-2026-0002',
        batchIds: ['b1'],
        displayName: 'StuB',
        onboardingComplete: true,
        streak: 0,
        xp: 0,
        badges: [],
        disabled: false,
        createdAt: '2026-11-28T00:00:00Z',
      },
    ],
    attempts
  );
  assert.equal(staffRows.length, 2);
  assert.equal(staffRows[0].completedTopics, 1);
  assert.equal(staffRows[0].status, 'in_progress');
  assert.equal(staffRows[1].completedTopics, 0);
  assert.equal(staffRows[1].status, 'not_started');
});

test('safeJson catches <!doctype html> payloads without throwing Unexpected token < error', () => {
  assert.equal(looksLikeHtmlResponse('<!doctype html><html><body>SPA</body></html>'), true);
  assert.equal(looksLikeHtmlResponse('   <html><body>502 Bad Gateway</body></html>'), true);
  assert.equal(looksLikeHtmlResponse('{"ok":true}'), false);

  const htmlRes = parseJsonResponseSafe('<!doctype html><html><head></head></html>', 200, true);
  assert.equal(htmlRes.ok, false);
  assert.equal(htmlRes.data, null);
  assert.ok(htmlRes.error?.includes('HTML page instead of JSON'));

  const okJson = parseJsonResponseSafe<{ rooms: string[] }>('{"rooms":["A"]}', 200, true);
  assert.equal(okJson.ok, true);
  assert.deepEqual(okJson.data?.rooms, ['A']);

  const errJson = parseJsonResponseSafe('{"error":"Rate limit reached"}', 429, false);
  assert.equal(errJson.ok, false);
  assert.equal(errJson.status, 429);
  assert.equal(errJson.error, 'Rate limit reached');

  const emptyRes = parseJsonResponseSafe('   ', 500, false);
  assert.equal(emptyRes.ok, false);
  assert.ok(emptyRes.error?.includes('500'));
});

test('buildGlobalLeaderboard ranks top performers by quiz + battle XP globally and across scopes', () => {
  const mkStu = (uid: string, name: string, batchId: string, xp = 0, battleWins = 0, disabled = false): UserProfile => ({
    uid,
    role: 'student',
    instituteId: 'inst_1',
    instituteAdminUid: 'adm_1',
    studentId: `KVSR-2026-000${uid.slice(-1)}`,
    fullName: name,
    displayName: name,
    avatarColor: '#1E40AF',
    onboardingComplete: true,
    disabled,
    batchIds: [batchId],
    xp,
    streak: 0,
    battleWins,
    badges: [],
    createdAt: '2026-11-28T00:00:00Z',
  });

  const baseParams: Quiz['params'] = {
    numQuestions: 5,
    difficulty: 'Medium',
    questionTypes: ['MCQ'],
    subject: 'Pharmaceutics',
    chapter: 'Ch 1',
    topic: 'Dosage Forms',
    bloomLevel: 'Understand',
    timerMode: 'none',
    timerSeconds: 0,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English',
  };

  const stu1 = mkStu('s1', 'Tejeswar', 'b_1');
  const stu2 = mkStu('s2', 'Keerthana', 'b_2');
  const stu3 = mkStu('s3', 'Fayaz', 'b_1');
  const disabledStu = mkStu('s4', 'DisabledUser', 'b_1', 9999, 0, true);

  const attempts: Attempt[] = [
    {
      id: 'att_quiz_s1',
      instituteId: 'inst_1',
      instituteAdminUid: 'adm_1',
      userId: 's1',
      quizId: 'q1',
      quizTitle: 'Quiz 1',
      source: 'self',
      mode: 'practice',
      params: baseParams,
      score: 5,
      maxScore: 5,
      accuracy: 100,
      timeTakenSec: 60,
      answers: Array.from({ length: 5 }, (_, i) => ({
        questionId: `q${i}`,
        selectedAnswer: 'A',
        correct: true,
        timeSpentSec: 10,
        subject: 'Pharmaceutics',
        chapter: 'Ch 1',
        topic: 'Dosage',
        difficulty: 'Medium',
        bloomLevel: 'Understand',
        type: 'MCQ',
      })),
      xpEarned: 110,
      createdAt: '2026-11-28T10:00:00Z',
    },
    {
      id: 'att_battle_s2',
      instituteId: 'inst_1',
      instituteAdminUid: 'adm_1',
      userId: 's2',
      quizId: 'q1',
      quizTitle: 'Battle 1',
      source: 'battle',
      mode: 'battle',
      params: baseParams,
      score: 600,
      maxScore: 750,
      accuracy: 80,
      timeTakenSec: 45,
      answers: [],
      battleRank: 1,
      battlePlayersCount: 4,
      battleWon: true,
      xpEarned: 240,
      createdAt: '2026-11-28T11:00:00Z',
    },
  ];

  const remoteEntries: LeaderboardEntry[] = [
    {
      uid: 'remote_99',
      instituteId: 'inst_other',
      instituteCode: 'NIPER',
      displayName: 'Ananya_NIPER',
      avatarColor: '#0F766E',
      batchIds: ['b_ext'],
      totalXp: 520,
      quizXp: 300,
      battleXp: 220,
      quizCount: 3,
      battlePlayed: 2,
      battleWins: 1,
      avgAccuracy: 92,
      level: 3,
      levelTitle: 'Practitioner',
      isPublic: true,
      updatedAt: '2026-11-28T12:00:00Z',
    },
  ];

  const globalBoard = buildGlobalLeaderboard([stu1, stu2, stu3, disabledStu], attempts, {
    currentUserId: 's3',
    currentUserBatchIds: ['b_1'],
    instituteCode: 'KVSR',
    remoteEntries,
    scope: 'global',
  });

  // Disabled student excluded; remote_99 (#1 520XP), s2 (#2 240XP), s1 (#3 110XP), s3 (#4 0XP)
  assert.equal(globalBoard.totalRankedStudents, 4);
  assert.equal(globalBoard.activePerformersCount, 3);
  assert.deepEqual(
    globalBoard.entries.map((e) => `${e.rank}:${e.uid}:${e.totalXp}`),
    ['1:remote_99:520', '2:s2:240', '3:s1:110', '4:s3:0']
  );
  assert.equal(globalBoard.entries[1].battleXp, 240);
  assert.equal(globalBoard.entries[1].battleWins, 1);
  assert.equal(globalBoard.entries[2].quizXp, 110);
  assert.equal(globalBoard.currentUserEntry?.rank, 4);
  assert.equal(globalBoard.currentUserEntry?.isCurrentUser, true);

  // Searching preserves true global rank
  const searched = buildGlobalLeaderboard([stu1, stu2, stu3], attempts, {
    currentUserId: 's3',
    remoteEntries,
    searchQuery: 'Tejeswar',
  });
  assert.equal(searched.entries.length, 1);
  assert.equal(searched.entries[0].rank, 3);

  // Batch scope filters to current student's batch
  const batchBoard = buildGlobalLeaderboard([stu1, stu2, stu3], attempts, {
    currentUserId: 's3',
    currentUserBatchIds: ['b_1'],
    remoteEntries,
    scope: 'batch',
  });
  assert.deepEqual(
    batchBoard.entries.map((e) => e.uid),
    ['s1', 's3']
  );

  // LeaderboardRecord serialization includes combined quiz + battle XP
  const lbRecord = buildLeaderboardRecordForUser(stu2, attempts, 'KVSR');
  assert.equal(lbRecord.totalXp, 240);
  assert.equal(lbRecord.battleXp, 240);
  assert.equal(lbRecord.battleWins, 1);
  assert.equal(lbRecord.isPublic, true);
});

test('KVSR HAPpy LEARN seed & normalizeParsedTopics preserve complete multi-paragraph PDF study notes', () => {
  const longSection = Array.from(
    { length: 45 },
    (_, i) => `Paragraph ${i + 1}: Pharmacopoeial mechanism, concentration step, and clinical correlation for B.Pharm review.`
  ).join('\n\n');
  assert.ok(longSection.length > 4000);

  const normalized = normalizeParsedTopics(
    [
      {
        chapterTitle: 'Chapter 1: Comprehensive Notes',
        title: 'Complete Unabridged PDF Topic',
        summary: 'Detailed lecture overview.',
        keyPoints: Array.from({ length: 10 }, (_, i) => `Key Point ${i + 1}`),
        sourceExcerpt: longSection,
        difficulty: 'Medium',
      },
    ],
    'doc_full'
  );
  assert.equal(normalized.length, 1);
  assert.ok(normalized[0].sourceExcerpt.length > 4000);
  assert.equal(normalized[0].sourceExcerpt, longSection);
  assert.equal(normalized[0].keyPoints.length, 10);

  const workspace = createEmptyWorkspaceData();
  assert.equal(workspace.flashcards.length, 0);
  assert.equal(workspace.bookmarks.length, 0);
  assert.equal(workspace.studyDocs.length, 0);
});

test('Netlify function routing & safeJson fallback prevent HTML responses on /api/* calls', async () => {
  assert.equal(
    toNetlifyFunctionFallbackUrl('/api/ai/generate-quiz'),
    '/.netlify/functions/api/ai/generate-quiz'
  );
  assert.equal(
    toNetlifyFunctionFallbackUrl('/api/battle/rooms?instituteId=inst_1'),
    '/.netlify/functions/api/battle/rooms?instituteId=inst_1'
  );
  assert.equal(toNetlifyFunctionFallbackUrl('https://example.com/api/health'), null);

  const healthRes = await netlifyApiHandler(
    new Request('https://kvsr-happy-learn.netlify.app/.netlify/functions/api/health')
  );
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; runtime: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.runtime, 'netlify-function');

  const nfSplatRes = await netlifyApiHandler(
    new Request('https://kvsr-happy-learn.netlify.app/.netlify/functions/api/ai/parse-doc-topics', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
  );
  assert.equal(nfSplatRes.status, 400);
  const nfSplatJson = (await nfSplatRes.json()) as { error: string };
  assert.ok(nfSplatJson.error.length > 0);

  const origUriRes = await netlifyApiHandler(
    new Request('https://kvsr-happy-learn.netlify.app/.netlify/functions/api', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-nf-original-uri': '/api/ai/generate-quiz',
      },
      body: JSON.stringify({}),
    })
  );
  assert.equal(origUriRes.status, 400);
  const origUriJson = (await origUriRes.json()) as { error: string };
  assert.equal(origUriJson.error, 'Quiz parameters are required.');
});

test('CLAN tier classification & progression boundaries cover STAR, SPARK, RUNNERS, and DULLERS', () => {
  assert.equal(classifyClanTier(100), 'STAR');
  assert.equal(classifyClanTier(90), 'STAR');
  assert.equal(classifyClanTier(89), 'SPARK');
  assert.equal(classifyClanTier(70), 'SPARK');
  assert.equal(classifyClanTier(69), 'RUNNERS');
  assert.equal(classifyClanTier(50), 'RUNNERS');
  assert.equal(classifyClanTier(49), 'DULLERS');
  assert.equal(classifyClanTier(0), 'DULLERS');

  const sparkProg = getNextClanProgression(78);
  assert.equal(sparkProg.currentTier, 'SPARK');
  assert.equal(sparkProg.nextTier, 'STAR');
  assert.equal(sparkProg.pointsNeeded, 12);

  const starProg = getNextClanProgression(94);
  assert.equal(starProg.nextTier, null);
  assert.equal(starProg.pointsNeeded, 0);
});

test('buildClanStandings ranks all batches & students inside each Clan tier and filters per batch', () => {
  const batches: Batch[] = [
    { id: 'b1', instituteId: 'inst_1', instituteAdminUid: 'adm_1', name: 'Batch A', subjects: ['Pharmacology'], chapters: ['ANS'], teacherIds: [], createdAt: '2026-01-01T00:00:00Z' },
    { id: 'b2', instituteId: 'inst_1', instituteAdminUid: 'adm_1', name: 'Batch B', subjects: ['Pharmaceutics'], chapters: ['Tablets'], teacherIds: [], createdAt: '2026-01-01T00:00:00Z' },
  ];
  const makeStu = (uid: string, name: string, batchIds: string[]): UserProfile => ({
    uid,
    role: 'student',
    instituteId: 'inst_1',
    instituteAdminUid: 'adm_1',
    fullName: name,
    displayName: name,
    onboardingComplete: true,
    disabled: false,
    batchIds,
    xp: 100,
    streak: 1,
    badges: [],
    createdAt: '2026-01-01T00:00:00Z',
  });
  const students = [
    makeStu('u_star', 'Asha Star', ['b1']),
    makeStu('u_spark_1', 'Ravi Spark1', ['b1']),
    makeStu('u_spark_2', 'Kiran Spark2', ['b2']),
    makeStu('u_runner', 'Meena Runner', ['b2']),
    makeStu('u_duller', 'Dev Duller', ['b1']),
  ];
  const baseParams: Quiz['params'] = {
    numQuestions: 5,
    difficulty: 'Mixed',
    questionTypes: ['MCQ'],
    subject: 'Pharmacology',
    chapter: 'ANS',
    topic: 'Muscarinic',
    bloomLevel: 'Understand',
    timerMode: 'none',
    timerSeconds: 0,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English',
  };
  const makeAttempt = (id: string, userId: string, accuracy: number, source: Attempt['source'] = 'doc_topic'): Attempt => ({
    id,
    instituteId: 'inst_1',
    instituteAdminUid: 'adm_1',
    userId,
    quizId: 'q1',
    quizTitle: 'ANS Eval',
    source,
    mode: 'exam',
    params: baseParams,
    score: Math.round(accuracy / 20),
    maxScore: 5,
    accuracy,
    timeTakenSec: 60,
    answers: [],
    createdAt: '2026-11-28T10:00:00Z',
  });
  const attempts: Attempt[] = [
    makeAttempt('a1', 'u_star', 95),
    makeAttempt('a2', 'u_spark_1', 84, 'assignment'),
    makeAttempt('a3', 'u_spark_2', 74),
    makeAttempt('a4', 'u_runner', 58),
    makeAttempt('a5', 'u_duller', 35),
  ];

  const allStandings = buildClanStandings(students, attempts, {
    currentUserId: 'u_spark_2',
    batchIdFilter: 'all',
    batches,
  });
  assert.deepEqual(allStandings.tierCounts, { STAR: 1, SPARK: 2, RUNNERS: 1, DULLERS: 1 });
  assert.equal(allStandings.currentUserMember?.clanTier, 'SPARK');
  assert.equal(allStandings.currentUserMember?.clanRank, 2);
  assert.equal(allStandings.currentUserMember?.clanTotal, 2);
  assert.equal(allStandings.currentUserMember?.overallRank, 3);

  const b1Standings = buildClanStandings(students, attempts, {
    currentUserId: 'u_spark_1',
    batchIdFilter: 'b1',
    batches,
  });
  assert.equal(b1Standings.totalStudentsCount, 3);
  assert.equal(b1Standings.currentUserMember?.clanRank, 1);
  assert.equal(b1Standings.currentUserMember?.assignmentCount, 1);
});

test('Adaptive non-repeating quiz targeting keeps missed difficulty same and steps up mastered sections', () => {
  assert.equal(stepUpDifficulty('Easy'), 'Medium');
  assert.equal(stepUpDifficulty('Medium'), 'Hard');
  assert.equal(stepUpDifficulty('Hard'), 'Hard');

  const priorAttempt: Attempt = {
    id: 'att_prev',
    instituteId: 'inst_1',
    instituteAdminUid: 'adm_1',
    userId: 'stu_1',
    quizId: 'quiz_1',
    quizTitle: 'Pharmacology Quiz',
    source: 'assignment',
    mode: 'exam',
    params: {
      numQuestions: 4,
      difficulty: 'Mixed',
      questionTypes: ['MCQ'],
      subject: 'Pharmacology',
      chapter: 'ANS',
      topic: 'Receptors',
      bloomLevel: 'Apply',
      timerMode: 'total',
      timerSeconds: 600,
      negativeMarking: false,
      negativeValue: 0,
      language: 'English',
    },
    score: 2,
    maxScore: 4,
    accuracy: 50,
    timeTakenSec: 80,
    answers: [
      {
        questionId: 'q1',
        type: 'MCQ',
        questionText: 'Which receptor slows AV nodal conduction?',
        selectedAnswer: 'M1',
        correctAnswer: 'M2',
        correct: false,
        subject: 'Pharmacology',
        chapter: 'ANS',
        topic: 'Muscarinic Receptors',
        difficulty: 'Easy',
        bloomLevel: 'Understand',
        timeSpentSec: 5,
      },
      {
        questionId: 'q2',
        type: 'MCQ',
        questionText: 'Which drug reverses organophosphate inhibition?',
        selectedAnswer: 'Atropine',
        correctAnswer: 'Pralidoxime',
        correct: false,
        subject: 'Pharmacology',
        chapter: 'ANS',
        topic: 'Muscarinic Receptors',
        difficulty: 'Easy',
        bloomLevel: 'Apply',
        timeSpentSec: 6,
      },
      {
        questionId: 'q3',
        type: 'MCQ',
        questionText: 'What does Prazosin block selectively?',
        selectedAnswer: 'Alpha-1',
        correctAnswer: 'Alpha-1',
        correct: true,
        subject: 'Pharmacology',
        chapter: 'ANS',
        topic: 'Adrenergic Antagonists',
        difficulty: 'Medium',
        bloomLevel: 'Understand',
        timeSpentSec: 20,
      },
      {
        questionId: 'q4',
        type: 'MCQ',
        questionText: 'Which enzyme is rate-limiting in catecholamine synthesis?',
        selectedAnswer: 'Tyrosine hydroxylase',
        correctAnswer: 'Tyrosine hydroxylase',
        correct: true,
        subject: 'Pharmacology',
        chapter: 'ANS',
        topic: 'Adrenergic Antagonists',
        difficulty: 'Easy',
        bloomLevel: 'Remember',
        timeSpentSec: 18,
      },
    ],
    createdAt: '2026-11-28T12:00:00Z',
  };

  const targets = computeAdaptiveSectionTargets([priorAttempt], 4);
  const missedTarget = targets.find((t) => t.action === 'reinforce_same');
  const masteredTarget = targets.find((t) => t.action === 'step_up');

  assert.ok(missedTarget);
  assert.equal(missedTarget.topic, 'Muscarinic Receptors');
  assert.equal(missedTarget.targetDifficulty, 'Easy'); // keeps same difficulty on missed section

  assert.ok(masteredTarget);
  assert.equal(masteredTarget.topic, 'Adrenergic Antagonists');
  assert.equal(masteredTarget.previousDifficulty, 'Medium');
  assert.equal(masteredTarget.targetDifficulty, 'Hard'); // steps up difficulty on mastered section

  const excluded = collectExcludedQuestionPrompts([priorAttempt], { quizId: 'quiz_1' });
  assert.equal(excluded.length, 4);

  const deduped = dedupeNonRepeatingQuestions(
    [
      {
        id: 'dup',
        question: 'Which receptor slows AV nodal conduction?',
        type: 'MCQ',
        options: ['M1', 'M2', 'M3', 'M4'],
        correctAnswer: 'M2',
        explanation: 'M2 Gi coupled.',
        difficulty: 'Easy',
        bloomLevel: 'Understand',
        subject: 'Pharmacology',
        chapter: 'ANS',
        topic: 'Muscarinic Receptors',
      },
      {
        id: 'fresh',
        question: 'How does vagal stimulation alter SA node automaticity?',
        type: 'MCQ',
        options: ['Increases', 'Decreases', 'No change', 'Blocks Na+'],
        correctAnswer: 'Decreases',
        explanation: 'M2 activation opens Kir channels.',
        difficulty: 'Easy',
        bloomLevel: 'Understand',
        subject: 'Pharmacology',
        chapter: 'ANS',
        topic: 'Muscarinic Receptors',
      },
    ],
    excluded
  );
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, 'fresh');

  const tips = buildClanImprovementTips([priorAttempt], 50, 'RUNNERS');
  assert.ok(tips.some((t) => t.category === 'clan_goal'));
  assert.ok(tips.some((t) => t.category === 'understanding'));

  const draft = buildSuggestedFacultyReviewDraft(priorAttempt, 3, 'RUNNERS');
  assert.equal(draft.rating, 'Satisfactory');
  assert.ok(draft.comment.includes('3 total played'));
  const insight = buildAttemptPerformanceInsight(priorAttempt, 3, 'RUNNERS');
  assert.ok(insight.guidanceLine.includes('Muscarinic Receptors'));
});

test('HAP 6-PDF curriculum seeds chapters, topics, Bloom questions, and open no-deadline assignments', () => {
  assert.equal(HAP_CHAPTER_SEEDS.length, 6);
  const totalTopics = HAP_CHAPTER_SEEDS.reduce((s, ch) => s + ch.topics.length, 0);
  assert.equal(totalTopics, 26);

  const bloomLevels = new Set(ALL_HAP_CURATED_QUESTIONS.map((q) => q.bloomLevel));
  assert.equal(bloomLevels.has('Remember'), true);
  assert.equal(bloomLevels.has('Understand'), true);
  assert.equal(bloomLevels.has('Apply'), true);
  assert.equal(bloomLevels.has('Analyze'), true);
  assert.equal(bloomLevels.has('Evaluate'), true);

  for (const ch of HAP_CHAPTER_SEEDS) {
    for (const tp of ch.topics) {
      assert.ok(tp.sourceExcerpt.length > 200, `Expected detailed notes for ${tp.title}`);
      assert.ok(tp.questions.length >= 6, `Expected rich question bank for ${tp.title}`);
    }
  }

  const bundle = buildCanonicalHapSeedBundle({
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    staffUid: 'teacher_1',
    staffName: 'KVSR Faculty',
    batchIds: ['b_1'],
    teacherIds: ['teacher_1'],
    studentIds: ['stu_1'],
  });

  assert.equal(bundle.studyDocs.length, 6);
  assert.equal(bundle.quizzes.length, 32);
  assert.equal(bundle.assignments.length, 32);
  for (const assign of bundle.assignments) {
    assert.equal(assign.noDeadline, true);
    assert.equal(assign.dueAt, NO_DEADLINE_ISO);
    assert.equal(assign.attemptsAllowed, 999);
  }
});

test('decideAdaptiveDifficulty scales difficulty by prior accuracy and avoids repeating questions on retake', () => {
  const mkAttempt = (id: string, acc: number, createdAt: string, qPrompt: string): Attempt => ({
    id,
    instituteId: 'inst_1',
    instituteAdminUid: 'adm_1',
    userId: 'stu_1',
    quizId: HAP_CHAPTER_SEEDS[0].chapterQuizId,
    quizTitle: 'HAP Topic Quiz',
    source: 'assignment',
    mode: 'exam',
    docId: HAP_CHAPTER_SEEDS[0].docId,
    topicIds: [HAP_CHAPTER_SEEDS[0].topics[0].id],
    topicTitles: [HAP_CHAPTER_SEEDS[0].topics[0].title],
    params: {
      numQuestions: 5,
      difficulty: 'Mixed',
      questionTypes: ['MCQ'],
      subject: 'Human Anatomy & Physiology',
      chapter: HAP_CHAPTER_SEEDS[0].chapter,
      topic: HAP_CHAPTER_SEEDS[0].topics[0].title,
      bloomLevel: 'Understand',
      timerMode: 'total',
      timerSeconds: 600,
      negativeMarking: false,
      negativeValue: 0,
      language: 'English',
    },
    score: Math.round((acc / 100) * 5),
    maxScore: 5,
    accuracy: acc,
    timeTakenSec: 120,
    answers: [
      {
        questionId: 'q_prev_1',
        questionText: qPrompt,
        selectedAnswer: 'A',
        correctAnswer: 'B',
        correct: acc >= 75,
        subject: 'Human Anatomy & Physiology',
        chapter: HAP_CHAPTER_SEEDS[0].chapter,
        topic: HAP_CHAPTER_SEEDS[0].topics[0].title,
        difficulty: 'Easy',
        bloomLevel: 'Remember',
        type: 'MCQ',
        timeSpentSec: 15,
      },
    ],
    createdAt,
  });

  const firstQuestion = HAP_CHAPTER_SEEDS[0].topics[0].questions[0].question;
  assert.equal(decideAdaptiveDifficulty([]), 'Mixed');
  assert.equal(
    decideAdaptiveDifficulty([mkAttempt('a1', 35, '2026-12-01T08:00:00Z', firstQuestion)]),
    'Easy'
  );
  assert.equal(
    decideAdaptiveDifficulty([mkAttempt('a2', 64, '2026-12-01T09:00:00Z', firstQuestion)]),
    'Medium'
  );
  assert.equal(
    decideAdaptiveDifficulty([mkAttempt('a3', 88, '2026-12-01T10:00:00Z', firstQuestion)]),
    'Hard'
  );

  const bundle = buildCanonicalHapSeedBundle({
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    staffUid: 'teacher_1',
    staffName: 'KVSR Faculty',
    batchIds: ['b_1'],
    teacherIds: ['teacher_1'],
    studentIds: ['stu_1'],
  });
  const topicQuiz = bundle.quizzes[0];
  const initialPrompts = new Set(topicQuiz.questions.map((q) => q.question.trim().toLowerCase()));
  const prior = mkAttempt('a_retake', 60, '2026-12-01T10:00:00Z', topicQuiz.questions[0].question);

  const retake = buildAdaptiveHapRetakeQuestions({
    quiz: topicQuiz,
    docId: topicQuiz.docId,
    topicIds: topicQuiz.topicIds,
    topicTitles: [HAP_CHAPTER_SEEDS[0].topics[0].title],
    previousAttempts: [prior],
    desiredCount: 5,
  });
  assert.equal(retake.recommendedDifficulty, 'Medium');
  assert.equal(retake.questions.length, 5);
  for (const q of retake.questions) {
    assert.equal(
      initialPrompts.has(q.question.trim().toLowerCase()),
      false,
      `Retake repeated question: ${q.question}`
    );
  }
});

test('computeStudentLevelingSummary & buildGlobalLeaderboard count only best performance per quiz topic', () => {
  const baseParams: Quiz['params'] = {
    numQuestions: 5,
    difficulty: 'Mixed',
    questionTypes: ['MCQ'],
    subject: 'Human Anatomy & Physiology',
    chapter: '1.1 Introduction to Human Body',
    topic: 'Homeostasis',
    bloomLevel: 'Understand',
    timerMode: 'total',
    timerSeconds: 600,
    negativeMarking: false,
    negativeValue: 0,
    language: 'English',
  };

  const weakAttempt: Attempt = {
    id: 'att_low',
    instituteId: 'i1',
    instituteAdminUid: 'adm1',
    userId: 'stu_best',
    quizId: 'quiz_hap_homeostasis',
    quizTitle: 'Homeostasis Quiz',
    source: 'doc_topic',
    mode: 'exam',
    docId: 'doc_kvsr_hap_1_1',
    topicIds: ['hap_1_1_t3'],
    topicTitles: ['Homeostasis & Feedback'],
    params: baseParams,
    score: 2,
    maxScore: 5,
    accuracy: 40,
    timeTakenSec: 90,
    answers: makeAttemptAnswers('low', 5, 2),
    xpEarned: 60,
    createdAt: '2026-12-01T08:00:00Z',
  };

  const betterAttempt: Attempt = {
    ...weakAttempt,
    id: 'att_high',
    quizId: 'quiz_adapt_retake_2',
    quizTitle: 'Homeostasis Quiz (Adaptive Attempt #2)',
    score: 5,
    accuracy: 100,
    answers: makeAttemptAnswers('high', 5, 5),
    xpEarned: 110,
    createdAt: '2026-12-01T08:15:00Z',
  };

  const lowerLaterAttempt: Attempt = {
    ...weakAttempt,
    id: 'att_later_mid',
    quizId: 'quiz_adapt_retake_3',
    quizTitle: 'Homeostasis Quiz (Adaptive Attempt #3)',
    score: 3,
    accuracy: 60,
    answers: makeAttemptAnswers('mid', 5, 3),
    xpEarned: 80,
    createdAt: '2026-12-01T08:30:00Z',
  };

  const summary = computeStudentLevelingSummary(
    0,
    [weakAttempt, betterAttempt, lowerLaterAttempt],
    0
  );
  // Only the best attempt (100% / 110 XP) for the same topic group should count
  assert.equal(summary.quizAttemptsCount, 1);
  assert.equal(summary.quizXp, 110);
  assert.equal(summary.totalXp, 110);
  assert.equal(summary.avgAccuracy, 100);
});

test('KVSR-student-credentials CSV sets all 105 accounts to WELCOME123 and Pending First Login', () => {
  const csvPath = path.resolve(process.cwd(), 'public/assets/aistudio/KVSR-student-credentials_3113ac7a.csv');
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const rows = parseStudentsCsv(csvText);

  assert.equal(rows.length, 105);

  assert.equal(rows[0].fullName, 'ALLADA CHANDRA KRANTHI NAIDU');
  assert.equal(rows[0].studentId, 'KVSR-2026-0001');
  assert.equal(rows[0].defaultPassword, DEFAULT_STUDENT_PASSWORD);
  assert.equal(rows[0].rollNo, 'Y26BPH140001 (Adm 2377)');
  assert.equal(rows[0].batchName, 'I B.Pharm (2026-27)');
  assert.equal(rows[0].onboardingComplete, false);

  assert.equal(rows[1].fullName, 'GADDIPATI RAM TEJESWAR');
  assert.equal(rows[1].studentId, 'KVSR-2026-0002');
  assert.equal(rows[1].defaultPassword, DEFAULT_STUDENT_PASSWORD);
  assert.equal(rows[1].rollNo, 'Y26BPH140002 (Adm 2378)');
  assert.equal(rows[1].onboardingComplete, false);

  const last = rows[104];
  assert.equal(last.fullName, 'YELUBANDI BHAVYA SUDHA SAHITHI');
  assert.equal(last.studentId, 'KVSR-2026-0105');
  assert.equal(last.defaultPassword, DEFAULT_STUDENT_PASSWORD);
  assert.equal(last.rollNo, 'Y26BPH140105 (Adm 2481)');
  assert.equal(last.batchName, 'I B.Pharm (2026-27)');
  assert.equal(last.onboardingComplete, false);

  // Legacy password lookup supports upgrading old accounts without deleting Auth first
  assert.deepEqual(getLegacyKvsrDefaultPasswords('KVSR-2026-0001'), ['WELCOME123', 'GyanDemo26']);
  assert.deepEqual(getLegacyKvsrDefaultPasswords('KVSR-2026-0002'), ['WELCOME123', 'Kvsr2378P']);
  assert.deepEqual(getLegacyKvsrDefaultPasswords('KVSR-2026-0105'), ['WELCOME123', 'Kvsr2481P']);

  // Validate uniqueness, WELCOME123 default password, Pending First Login, and Firestore bounds
  const seenIds = new Set<string>();
  for (const row of rows) {
    assert.ok(row.studentId && row.studentId.startsWith('KVSR-2026-'), `Invalid ID: ${row.studentId}`);
    assert.equal(seenIds.has(row.studentId!), false, `Duplicate ID: ${row.studentId}`);
    seenIds.add(row.studentId!);
    assert.ok(row.fullName.length >= 2 && row.fullName.length <= 80, `Invalid fullName length: ${row.fullName}`);
    assert.ok(row.rollNo.length <= 32, `RollNo exceeds 32 chars: ${row.rollNo}`);
    assert.equal(row.defaultPassword, 'WELCOME123');
    assert.equal(row.onboardingComplete, false);
  }
});

test('fastCache strips sensitive PII fields and preserves fast-load roster, batches, docs, quizzes, assignments & leaderboard', () => {
  const store = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };

  const scopeId = 'inst_kvsr_adm1';
  const stu: UserProfile = {
    uid: 'stu_1',
    role: 'student',
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm1',
    studentId: 'KVSR-2026-0001',
    fullName: 'Aarav Sharma',
    displayName: 'Aarav_S',
    email: 'aarav@example.com',
    phone: '9876543210',
    defaultPassword: 'SecretPassword99',
    passwordChanged: false,
    rollNo: 'Y26BPH140001',
    batchIds: ['b1'],
    xp: 250,
    streak: 4,
    badges: [],
    disabled: false,
    onboardingComplete: true,
    createdAt: '2026-12-01T00:00:00Z',
  };
  const batch: Batch = {
    id: 'b1',
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm1',
    name: 'I B.Pharm (2026-27)',
    subjects: ['HAP'],
    chapters: ['Intro'],
    teacherIds: ['t1'],
    studentIds: ['stu_1'],
    createdAt: '2026-12-01T00:00:00Z',
  };
  const lb: LeaderboardEntry = {
    uid: 'stu_1',
    instituteId: 'inst_kvsr',
    instituteCode: 'KVSR',
    displayName: 'Aarav_S',
    avatarColor: '#1E40AF',
    batchIds: ['b1'],
    totalXp: 250,
    quizXp: 200,
    battleXp: 50,
    quizCount: 3,
    battlePlayed: 1,
    battleWins: 1,
    avgAccuracy: 92,
    level: 2,
    levelTitle: 'Apprentice',
    isPublic: true,
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const saved = saveFastCacheSnapshot(
    scopeId,
    {
      users: [stu],
      batches: [batch],
      studyDocs: [],
      quizzes: [],
      assignments: [],
      leaderboardEntries: [lb],
    },
    mockStorage
  );
  assert.equal(saved, true);

  const loaded = loadFastCacheSnapshot(scopeId, mockStorage);
  assert.ok(loaded);
  assert.equal(loaded.users.length, 1);
  assert.equal(loaded.users[0].fullName, 'Aarav Sharma');
  assert.equal(loaded.users[0].defaultPassword, undefined);
  assert.equal(loaded.users[0].email, undefined);
  assert.equal(loaded.users[0].phone, undefined);
  assert.equal(loaded.batches[0].name, 'I B.Pharm (2026-27)');
  assert.equal(loaded.leaderboardEntries[0].totalXp, 250);

  clearFastCacheSnapshot(scopeId, mockStorage);
  assert.equal(loadFastCacheSnapshot(scopeId, mockStorage), null);
});

test('googleSheetsFallback serializes, splits >45k quiz payloads, deduplicates appended rows, and clears memory tokens', () => {
  setWorkspaceAccessToken('ya29.test_token_123');
  assert.equal(getWorkspaceAccessToken(), 'ya29.test_token_123');
  setWorkspaceAccessToken(null);
  assert.equal(getWorkspaceAccessToken(), null);

  const bundle = buildCanonicalHapSeedBundle({
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    staffUid: 'teacher_1',
    staffName: 'KVSR Faculty',
    batchIds: ['b1'],
    teacherIds: ['teacher_1'],
    studentIds: ['stu_1'],
  });

  // Make one quiz intentionally exceed 45,000 chars of questions JSON to test 2-cell splitting
  const hugeQuiz: Quiz = {
    ...bundle.quizzes[0],
    id: 'quiz_huge_test',
    questions: Array.from({ length: 90 }, (_, i) => ({
      ...bundle.quizzes[0].questions[0],
      id: `hq_${i}`,
      question: `Clinical anatomy assessment question #${i}: ${'explain homeostasis feedback loop mechanism '.repeat(8)}`,
    })),
  };
  assert.ok(JSON.stringify(hugeQuiz.questions).length > 45000);

  const rosterUser: UserProfile = {
    uid: 'stu_1',
    role: 'student',
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    studentId: 'KVSR-2026-0001',
    fullName: 'ALLADA CHANDRA KRANTHI NAIDU',
    displayName: 'Chandra',
    rollNo: 'Y26BPH140001',
    batchIds: ['b1'],
    xp: 120,
    streak: 2,
    battleWins: 1,
    badges: [],
    disabled: false,
    onboardingComplete: true,
    createdAt: '2026-12-01T00:00:00Z',
  };
  const batch: Batch = {
    id: 'b1',
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    name: 'I B.Pharm (2026-27)',
    subjects: ['Human Anatomy & Physiology'],
    chapters: ['Introduction to Human Body'],
    teacherIds: ['teacher_1'],
    studentIds: ['stu_1'],
    createdAt: '2026-12-01T00:00:00Z',
  };
  const lb: LeaderboardEntry = {
    uid: 'stu_1',
    instituteId: 'inst_kvsr',
    instituteCode: 'KVSR',
    displayName: 'Chandra',
    avatarColor: '#1E40AF',
    batchIds: ['b1'],
    totalXp: 120,
    quizXp: 120,
    battleXp: 0,
    quizCount: 2,
    battlePlayed: 0,
    battleWins: 0,
    avgAccuracy: 85,
    level: 1,
    levelTitle: 'Initiate',
    isPublic: true,
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const tables = serializeDatasetToSheetTables({
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    users: [rosterUser],
    batches: [batch],
    studyDocs: bundle.studyDocs.slice(0, 2),
    quizzes: [hugeQuiz, bundle.quizzes[1]],
    assignments: bundle.assignments.slice(0, 2),
    leaderboardEntries: [lb],
  });

  // Verify 2-part cell splitting occurred for hugeQuiz
  const hugeQuizRow = tables.quizzes.find((r) => r[0] === 'quiz_huge_test');
  assert.ok(hugeQuizRow);
  assert.equal(hugeQuizRow[12].length, 45000);
  assert.ok(hugeQuizRow[13].length > 0);

  // Simulate an appended update row with higher XP for the same student uid (last row should win)
  const updatedRosterRow = [...tables.roster[1]];
  updatedRosterRow[12] = '490';
  tables.roster.push(updatedRosterRow);

  const parsed = parseSheetTablesToDataset(tables, 'inst_kvsr', 'adm_kvsr');
  assert.equal(parsed.users.length, 1);
  assert.equal(parsed.users[0].xp, 490);
  assert.equal(parsed.batches.length, 1);
  assert.equal(parsed.studyDocs.length, 2);
  assert.equal(parsed.quizzes.length, 2);
  const restoredHugeQuiz = parsed.quizzes.find((q) => q.id === 'quiz_huge_test');
  assert.equal(restoredHugeQuiz?.questions.length, 90);
  assert.equal(parsed.assignments.length, 2);
  assert.equal(parsed.leaderboardEntries[0].totalXp, 120);
});

test('DOCX exporter builds a valid Word document with all 105 KVSR student names and IDs', async () => {
  const csvPath = path.resolve(process.cwd(), 'public/assets/aistudio/KVSR-student-credentials_3113ac7a.csv');
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const rows = parseStudentsCsv(csvText).map((r) => ({
    fullName: r.fullName,
    studentId: r.studentId || '',
  }));
  assert.equal(rows.length, 105);

  const bytes = await buildStudentDirectoryDocxBytes(rows);
  assert.equal(bytes[0], 0x50); // 'P'
  assert.equal(bytes[1], 0x4b); // 'K'

  const mammoth = await import('mammoth');
  const extracted = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  assert.ok(extracted.value.includes('ALLADA CHANDRA KRANTHI NAIDU'));
  assert.ok(extracted.value.includes('KVSR-2026-0001'));
  assert.ok(extracted.value.includes('YELUBANDI BHAVYA SUDHA SAHITHI'));
  assert.ok(extracted.value.includes('KVSR-2026-0105'));

  const staticDocxPath = path.resolve(process.cwd(), 'public/assets/KVSR-student-names-and-ids.docx');
  assert.equal(fs.existsSync(staticDocxPath), true);
  const staticExtracted = await mammoth.extractRawText({ path: staticDocxPath });
  assert.ok(staticExtracted.value.includes('KVSR-2026-0001'));
  assert.ok(staticExtracted.value.includes('KVSR-2026-0105'));
});

test('KVSR roster verification against both bundled PDFs finds 105 exact matches and 0 discrepancies', async () => {
  const { extractText } = await import('unpdf');
  const csvPath = path.resolve(process.cwd(), 'public/assets/aistudio/KVSR-student-credentials_3113ac7a.csv');
  const csvRows = csvRowsToCanonicalRoster(parseStudentsCsv(fs.readFileSync(csvPath, 'utf8')));
  assert.equal(csvRows.length, 105);

  const directoryPdfPath = path.resolve(process.cwd(), 'public/assets/aistudio/KVSR-student-names-and-ids_c8de3067.pdf');
  const dirExtracted = await extractText(new Uint8Array(fs.readFileSync(directoryPdfPath)), { mergePages: true });
  const dirRoster = parseRosterFromPdfText(dirExtracted.text);
  assert.equal(dirRoster.length, 105);
  assert.equal(dirRoster[0].studentId, 'KVSR-2026-0001');
  assert.equal(dirRoster[0].fullName, 'ALLADA CHANDRA KRANTHI NAIDU');
  assert.equal(dirRoster[104].studentId, 'KVSR-2026-0105');
  assert.equal(dirRoster[104].fullName, 'YELUBANDI BHAVYA SUDHA SAHITHI');

  const dirMockUsers = dirRoster.map((entry, idx) => ({
    uid: `u_dir_${idx + 1}`,
    instituteId: 'inst_kvsr_2026',
    instituteAdminUid: 'admin_1',
    role: 'student' as const,
    fullName: entry.fullName,
    studentId: entry.studentId,
    rollNo: csvRows[idx].rollNo,
    batchIds: ['b1'],
    onboardingComplete: false,
    disabled: false,
    xp: 0,
    level: 1,
    streak: 0,
    badges: [],
    preferredLanguage: 'en',
    createdAt: '2026-01-01T00:00:00Z',
  }));
  const dirPlan = planRosterReconciliation(dirMockUsers, csvRows);
  assert.equal(dirPlan.isExactMatch, true);
  assert.equal(dirPlan.matchedCount, 105);
  assert.equal(dirPlan.missing.length, 0);
  assert.equal(dirPlan.misplaced.length, 0);
  assert.equal(dirPlan.extras.length, 0);

  const admPdfPath = path.resolve(process.cwd(), 'public/assets/aistudio/IB_Pharm_2026-27_Student_List_1acfdfd5.pdf');
  const admExtracted = await extractText(new Uint8Array(fs.readFileSync(admPdfPath)), { mergePages: true });
  const admRoster = parseRosterFromPdfText(admExtracted.text);
  assert.equal(admRoster.length, 105);
  const admMockUsers = admRoster.map((entry, idx) => ({
    uid: `u_adm_${idx + 1}`,
    instituteId: 'inst_kvsr_2026',
    instituteAdminUid: 'admin_1',
    role: 'student' as const,
    fullName: entry.fullName,
    studentId: entry.studentId,
    rollNo: entry.rollNo,
    batchIds: ['b1'],
    onboardingComplete: false,
    disabled: false,
    xp: 0,
    level: 1,
    streak: 0,
    badges: [],
    preferredLanguage: 'en',
    createdAt: '2026-01-01T00:00:00Z',
  }));
  const admPlan = planRosterReconciliation(admMockUsers, csvRows);
  assert.equal(admPlan.isExactMatch, true);
  assert.equal(admPlan.matchedCount, 105);
});

test('planRosterReconciliation flags missing, misplaced, duplicate, and extra students accurately', () => {
  const canonical = [
    { fullName: 'ALICE ONE', studentId: 'KVSR-2026-0001', rollNo: 'Y26BPH140001 (Adm 2377)', batchName: 'Batch 1' },
    { fullName: 'BOB TWO', studentId: 'KVSR-2026-0002', rollNo: 'Y26BPH140002 (Adm 2378)', batchName: 'Batch 1' },
    { fullName: 'CAROL THREE', studentId: 'KVSR-2026-0003', rollNo: 'Y26BPH140003 (Adm 2379)', batchName: 'Batch 1' },
  ];

  const existing = [
    {
      uid: 'u1',
      instituteId: 'inst',
      instituteAdminUid: 'admin_1',
      role: 'student' as const,
      fullName: 'ALICE WRONG NAME',
      studentId: 'KVSR-2026-0001',
      rollNo: 'Y26BPH140099',
      batchIds: ['b1'],
      onboardingComplete: false,
      disabled: false,
      xp: 0,
      level: 1,
      streak: 0,
      badges: [],
      preferredLanguage: 'en',
      createdAt: '',
    },
    {
      uid: 'u2',
      instituteId: 'inst',
      instituteAdminUid: 'admin_1',
      role: 'student' as const,
      fullName: 'BOB TWO',
      studentId: 'KVSR-2026-0002',
      rollNo: 'Y26BPH140002 (Adm 2378)',
      batchIds: ['b1'],
      onboardingComplete: true,
      disabled: false,
      xp: 10,
      level: 1,
      streak: 1,
      badges: [],
      preferredLanguage: 'en',
      createdAt: '',
    },
    {
      uid: 'u2_dup',
      instituteId: 'inst',
      instituteAdminUid: 'admin_1',
      role: 'student' as const,
      fullName: 'BOB TWO',
      studentId: 'KVSR-2026-0002',
      rollNo: 'Y26BPH140002 (Adm 2378)',
      batchIds: ['b1'],
      onboardingComplete: false,
      disabled: false,
      xp: 0,
      level: 1,
      streak: 0,
      badges: [],
      preferredLanguage: 'en',
      createdAt: '',
    },
    {
      uid: 'u_extra',
      instituteId: 'inst',
      instituteAdminUid: 'admin_1',
      role: 'student' as const,
      fullName: 'EXTRA STUDENT',
      studentId: 'KVSR-2026-9999',
      rollNo: '9999',
      batchIds: ['b1'],
      onboardingComplete: false,
      disabled: false,
      xp: 0,
      level: 1,
      streak: 0,
      badges: [],
      preferredLanguage: 'en',
      createdAt: '',
    },
  ];

  const plan = planRosterReconciliation(existing, canonical);
  assert.equal(plan.isExactMatch, false);
  assert.equal(plan.matchedCount, 1);
  assert.deepEqual(plan.missing.map((m) => m.studentId), ['KVSR-2026-0003']);
  assert.deepEqual(plan.misplaced.map((m) => m.expected.studentId), ['KVSR-2026-0001']);
  assert.deepEqual(plan.extras.map((e) => e.current.uid).sort(), ['u2_dup', 'u_extra']);
});

test('WORKSPACE_SCOPES includes Google Docs, Sheets, and Drive file scopes and Google Docs mirror round-trips cleanly', () => {
  assert.equal(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/documents'), true);
  assert.equal(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/spreadsheets'), true);
  assert.equal(WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/drive.file'), true);

  const payload = {
    instituteId: 'inst_kvsr_2026',
    instituteAdminUid: 'admin_1',
    users: [
      {
        uid: 'u1',
        instituteId: 'inst_kvsr_2026',
        instituteAdminUid: 'admin_1',
        role: 'student' as const,
        fullName: 'ALLADA CHANDRA KRANTHI NAIDU',
        studentId: 'KVSR-2026-0001',
        rollNo: 'Y26BPH140001 (Adm 2377)',
        batchIds: ['b1'],
        onboardingComplete: false,
        disabled: false,
        xp: 0,
        streak: 0,
        badges: [],
        defaultPassword: 'WELCOME123',
        email: 'secret@example.com',
        createdAt: '2026-01-01T00:00:00Z',
      },
    ],
    batches: [
      {
        id: 'b1',
        instituteId: 'inst_kvsr_2026',
        instituteAdminUid: 'admin_1',
        name: 'I B.Pharm (2026-27)',
        subjects: ['HAP'],
        chapters: ['Unit 1'],
        teacherIds: ['t1'],
        studentIds: ['u1'],
        createdAt: '2026-01-01T00:00:00Z',
      },
    ],
    studyDocs: [
      {
        id: 'doc_1',
        instituteId: 'inst_kvsr_2026',
        instituteAdminUid: 'admin_1',
        uploadedBy: 'admin_1',
        uploadedByName: 'KVSR Faculty',
        title: 'Unit 1 Notes',
        fileName: 'unit1.pdf',
        fileType: 'application/pdf',
        subject: 'HAP',
        chapter: 'Introduction',
        batchIds: ['b1'],
        published: true,
        topics: [
          {
            id: 't1',
            title: 'Homeostasis',
            difficulty: 'Medium' as const,
            readMinutes: 20,
            quizMinutes: 10,
            order: 1,
            summary: 'Full unabridged notes',
            keyPoints: ['Feedback loops'],
            sourceExcerpt: 'X'.repeat(600),
          },
        ],
        createdAt: '2026-01-01T00:00:00Z',
      },
    ],
    quizzes: [],
    assignments: [],
    leaderboardEntries: [],
  };

  const docText = buildGoogleDocMirrorText(payload);
  assert.ok(docText.includes('KVSR-2026-0001 | ALLADA CHANDRA KRANTHI NAIDU'));
  assert.equal(docText.includes('WELCOME123'), false);
  assert.equal(docText.includes('secret@example.com'), false);

  const fakeDocJson = {
    body: {
      content: [
        { endIndex: 1 },
        { endIndex: docText.length + 1, paragraph: { elements: [{ textRun: { content: docText } }] } },
      ],
    },
  };
  assert.equal(getGoogleDocBodyEndIndex(fakeDocJson), docText.length + 1);
  const extracted = extractPlainTextFromGoogleDocJson(fakeDocJson);
  const parsed = parseGoogleDocMirrorText(extracted, 'inst_kvsr_2026', 'admin_1');
  assert.ok(parsed);
  assert.equal(parsed?.users.length, 1);
  assert.equal(parsed?.users[0].studentId, 'KVSR-2026-0001');
  assert.equal(parsed?.studyDocs[0].topics[0].sourceExcerpt.length, 600);
});

test('mergeParallelWorkspaceData & syncWorkspaceInParallel coordinate Docs and Sheets concurrently with fingerprint skip', async () => {
  clearGoogleDocsMirrorCache();
  setWorkspaceAccessToken(null);

  const sheetsSubset = {
    users: [],
    batches: [
      {
        id: 'b_sheet',
        instituteId: 'inst',
        instituteAdminUid: 'admin',
        name: 'Batch From Sheet',
        subjects: [],
        chapters: [],
        teacherIds: [],
        studentIds: [],
        createdAt: '',
      },
    ],
    studyDocs: [],
    quizzes: [],
    assignments: [],
    leaderboardEntries: [],
  };
  const docsSubset = {
    users: [
      {
        uid: 'u_doc',
        instituteId: 'inst',
        instituteAdminUid: 'admin',
        role: 'student' as const,
        fullName: 'Doc Student',
        studentId: 'KVSR-2026-0001',
        batchIds: ['b_sheet'],
        onboardingComplete: false,
        disabled: false,
        xp: 0,
        streak: 0,
        badges: [],
        createdAt: '',
      },
    ],
    batches: [],
    studyDocs: [],
    quizzes: [],
    assignments: [],
    leaderboardEntries: [],
  };
  const merged = mergeParallelWorkspaceData(sheetsSubset, docsSubset);
  assert.ok(merged);
  assert.equal(merged?.batches.length, 1);
  assert.equal(merged?.users.length, 1);
  assert.equal(merged?.users[0].studentId, 'KVSR-2026-0001');

  const originalFetch = globalThis.fetch;
  const hitUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    hitUrls.push(url);
    if (url.includes('drive/v3/files')) {
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }
    if (url === 'https://sheets.googleapis.com/v4/spreadsheets') {
      return new Response(
        JSON.stringify({
          spreadsheetId: 'sheet_123',
          sheets: [
            { properties: { title: 'Roster' } },
            { properties: { title: 'Batches' } },
            { properties: { title: 'CurriculumTopics' } },
            { properties: { title: 'Quizzes' } },
            { properties: { title: 'Assignments' } },
            { properties: { title: 'Leaderboard' } },
          ],
        }),
        { status: 200 }
      );
    }
    if (url.includes('values:batchUpdate')) {
      return new Response(JSON.stringify({}), { status: 200 });
    }
    if (url === 'https://docs.googleapis.com/v1/documents') {
      return new Response(JSON.stringify({ documentId: 'doc_123' }), { status: 200 });
    }
    if (url.includes('docs.googleapis.com/v1/documents/doc_123?fields')) {
      return new Response(JSON.stringify({ body: { content: [{ endIndex: 1 }] } }), { status: 200 });
    }
    if (url.includes('docs.googleapis.com/v1/documents/doc_123:batchUpdate')) {
      return new Response(JSON.stringify({}), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  }) as typeof fetch;

  try {
    const payload = {
      instituteId: 'inst',
      instituteAdminUid: 'admin',
      users: docsSubset.users,
      batches: sheetsSubset.batches,
      studyDocs: [],
      quizzes: [],
      assignments: [],
      leaderboardEntries: [],
    };
    const res1 = await syncWorkspaceInParallel('mock_token', payload);
    assert.equal(res1.sheetsOk, true);
    assert.equal(res1.docsOk, true);
    assert.ok(hitUrls.some((u) => u.includes('sheets.googleapis.com')));
    assert.ok(hitUrls.some((u) => u.includes('docs.googleapis.com')));

    // Second call with identical data skips Docs API write via fingerprint deduplication
    const res2 = await syncWorkspaceInParallel('mock_token', payload);
    assert.equal(res2.docsOk, true);
    assert.equal(res2.docsSkipped, true);
  } finally {
    globalThis.fetch = originalFetch;
    setWorkspaceAccessToken(null);
  }
});

test('AI completion routes Google first, switches to OpenRouter on error/empty answer, then falls back to NVIDIA backup', async () => {
  const keys = { google: 'g_test', openrouter: 'or_test', nvidia: 'nv_test' };

  // 1. Google succeeds -> OpenRouter & NVIDIA are never called
  const calls1: string[] = [];
  const res1 = await runAiCompletionWithFallback(
    { systemPrompt: 'sys', userPrompt: 'hi', jsonMode: false },
    {
      keys,
      invokeProvider: async ({ provider }) => {
        calls1.push(provider);
        if (provider === 'google') return 'Google answer works';
        throw new Error('Should not reach backup');
      },
    }
  );
  assert.equal(res1.provider, 'google');
  assert.equal(res1.text, 'Google answer works');
  assert.deepEqual(calls1, ['google']);

  // 2. Google returns a non-quota error -> switches to OpenRouter -> succeeds without calling NVIDIA
  const calls2: string[] = [];
  const res2 = await runAiCompletionWithFallback(
    { systemPrompt: 'sys', userPrompt: 'hi', jsonMode: false },
    {
      keys,
      invokeProvider: async ({ provider }) => {
        calls2.push(provider);
        if (provider === 'google') throw new Error('500 Upstream temporary failure');
        if (provider === 'openrouter') return 'OpenRouter backup answer';
        throw new Error('Should not reach nvidia');
      },
    }
  );
  assert.equal(res2.provider, 'openrouter');
  assert.equal(res2.text, 'OpenRouter backup answer');
  assert.deepEqual(calls2, ['google', 'openrouter']);

  // 3. Google returns empty/no answer AND OpenRouter returns empty/invalid JSON -> falls back to NVIDIA backup
  const calls3: string[] = [];
  const res3 = await runAiCompletionWithFallback(
    {
      systemPrompt: 'sys',
      userPrompt: 'quiz json',
      jsonMode: true,
      validateResponse: (txt) => {
        const parsed = extractJsonObject<{ questions?: unknown[] }>(txt);
        if (!parsed.questions?.length) throw new Error('No questions');
      },
    },
    {
      keys,
      invokeProvider: async ({ provider }) => {
        calls3.push(provider);
        if (provider === 'google') return '<think>thinking only</think>   ';
        if (provider === 'openrouter') return '{"questions":[]}';
        return '{"questions":[{"question":"Q1"}]}';
      },
    }
  );
  assert.equal(res3.provider, 'nvidia');
  assert.deepEqual(res3.attemptedProviders, ['google', 'openrouter', 'nvidia']);
  assert.ok(calls3.includes('google') && calls3.includes('openrouter') && calls3.includes('nvidia'));
});

test('Quota or rate-limit errors from Google or any provider immediately retry with NVIDIA NIM and active model defaults are configured', async () => {
  assert.equal(isQuotaOrRateLimitError('429 RESOURCE_EXHAUSTED: You exceeded your current quota'), true);
  assert.equal(isQuotaOrRateLimitError('Rate limit reached, too many requests'), true);
  assert.equal(isQuotaOrRateLimitError('insufficient_quota on account billing'), true);
  assert.equal(isQuotaOrRateLimitError('Invalid JSON syntax at position 10'), false);

  assert.equal(DEFAULT_NVIDIA_TEXT_MODELS[0], 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
  assert.equal(DEFAULT_NVIDIA_VISION_MODELS[0], 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
  assert.ok(getActiveNvidiaTextModel().length > 0);
  assert.ok(getActiveNvidiaVisionModel().length > 0);

  const keys = { google: 'g_test', openrouter: 'or_test', nvidia: 'nv_test' };

  // Google quota exceeded -> immediately retries with NVIDIA before OpenRouter
  const quotaCalls1: Array<{ provider: string; model: string }> = [];
  const quotaRes1 = await runAiCompletionWithFallback(
    { systemPrompt: 'sys', userPrompt: 'hi', jsonMode: false },
    {
      keys,
      priorityEnv: 'google,openrouter,nvidia',
      invokeProvider: async ({ provider, model }) => {
        quotaCalls1.push({ provider, model });
        if (provider === 'google') throw new Error('429 RESOURCE_EXHAUSTED: Quota exceeded');
        if (provider === 'nvidia') return 'Recovered via NVIDIA';
        throw new Error('Should retry NVIDIA before OpenRouter on quota error');
      },
    }
  );
  assert.equal(quotaRes1.provider, 'nvidia');
  assert.equal(quotaRes1.model, DEFAULT_NVIDIA_TEXT_MODELS[0]);
  assert.equal(quotaRes1.text, 'Recovered via NVIDIA');
  assert.deepEqual(quotaRes1.attemptedProviders, ['google', 'nvidia']);
  assert.equal(quotaCalls1[0].provider, 'google');
  assert.equal(quotaCalls1[1].provider, 'nvidia');

  // OpenRouter quota exceeded (even when priority omits nvidia) -> immediately retries with NVIDIA
  const quotaRes2 = await runAiCompletionWithFallback(
    { systemPrompt: 'sys', userPrompt: 'hi', jsonMode: false },
    {
      keys,
      priorityEnv: 'openrouter',
      invokeProvider: async ({ provider }) => {
        if (provider === 'openrouter') throw new Error('HTTP 429: Rate limit exceeded');
        if (provider === 'nvidia') return 'NVIDIA caught OpenRouter quota limit';
        throw new Error('Should not reach google');
      },
    }
  );
  assert.equal(quotaRes2.provider, 'nvidia');
  assert.deepEqual(quotaRes2.attemptedProviders, ['openrouter', 'nvidia']);
  assert.equal(quotaRes2.text, 'NVIDIA caught OpenRouter quota limit');
});

test('Pre-authorized teachers (smeeravali27@gmail.com & chnb137@gmail.com) resolve Google Auth roles accurately', () => {
  assert.equal(PREAUTHORIZED_TEACHER_EMAILS.includes('smeeravali27@gmail.com'), true);
  assert.equal(PREAUTHORIZED_TEACHER_EMAILS.includes('chnb137@gmail.com'), true);
  assert.equal(BOOTSTRAP_ADMIN_EMAILS.includes('chnb137@gmail.com'), true);

  assert.equal(isPreauthorizedTeacherEmail('  Smeeravali27@Gmail.com '), true);
  assert.equal(isPreauthorizedTeacherEmail('CHNB137@gmail.com'), true);
  assert.equal(isBootstrapAdminEmail('chnb137@gmail.com'), true);
  assert.equal(isBootstrapAdminEmail('smeeravali27@gmail.com'), false);

  // smeeravali27@gmail.com provisions directly as teacher on first Google login
  assert.deepEqual(
    resolveGoogleStaffRoleChoice({
      email: 'smeeravali27@gmail.com',
      expectedRole: 'teacher',
      existingRole: null,
    }),
    { allowed: true, action: 'create_teacher', resolvedRole: 'teacher' }
  );
  // Attempting College Admin with a teacher-only pre-authorized account guides user to Faculty / Teacher tab
  const wrongTab = resolveGoogleStaffRoleChoice({
    email: 'smeeravali27@gmail.com',
    expectedRole: 'admin',
    existingRole: null,
  });
  assert.equal(wrongTab.allowed, false);
  assert.ok(wrongTab.error?.includes('Faculty / Teacher'));

  // chnb137@gmail.com supports both Teacher and College Admin Google Sign-In and switching between them
  assert.deepEqual(
    resolveGoogleStaffRoleChoice({
      email: 'chnb137@gmail.com',
      expectedRole: 'teacher',
      existingRole: null,
    }),
    { allowed: true, action: 'create_teacher', resolvedRole: 'teacher' }
  );
  assert.deepEqual(
    resolveGoogleStaffRoleChoice({
      email: 'chnb137@gmail.com',
      expectedRole: 'teacher',
      existingRole: 'admin',
    }),
    { allowed: true, action: 'switch_to_teacher', resolvedRole: 'teacher' }
  );
  assert.deepEqual(
    resolveGoogleStaffRoleChoice({
      email: 'chnb137@gmail.com',
      expectedRole: 'admin',
      existingRole: 'teacher',
    }),
    { allowed: true, action: 'switch_to_admin', resolvedRole: 'admin' }
  );

  // Uninvited unknown email is blocked cleanly unless invited via staffInvites
  assert.equal(
    resolveGoogleStaffRoleChoice({
      email: 'random@example.com',
      expectedRole: 'teacher',
      existingRole: null,
      hasStaffInvite: false,
    }).allowed,
    false
  );
  assert.deepEqual(
    resolveGoogleStaffRoleChoice({
      email: 'invited.faculty@kvsr.edu',
      expectedRole: 'teacher',
      existingRole: null,
      hasStaffInvite: true,
    }),
    { allowed: true, action: 'create_teacher', resolvedRole: 'teacher' }
  );

  assert.equal(formatTeacherDisplayName('smeeravali27@gmail.com', null), 'smeeravali27');
  assert.equal(formatTeacherDisplayName('smeeravali27@gmail.com', 'Dr. S. Meeravali'), 'Dr. S. Meeravali');
  assert.ok(emailToStaffInviteId('Smeeravali27@Gmail.com').startsWith('inv_'));
  assert.equal(emailToStaffInviteId('Smeeravali27@Gmail.com'), emailToStaffInviteId('smeeravali27@gmail.com'));
});

test('Non-repeating questions never repeat across 4+ retakes, reject AI repeats, and escalate aced topic difficulty', () => {
  const bundle = buildCanonicalHapSeedBundle({
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    staffUid: 'teacher_1',
    staffName: 'KVSR Faculty',
    batchIds: ['b_1'],
    teacherIds: ['teacher_1'],
    studentIds: ['stu_1'],
  });
  const baseQuiz = bundle.quizzes[0];
  const topicId = baseQuiz.topicIds?.[0] || HAP_CHAPTER_SEEDS[0].topics[0].id;
  const topicTitle = HAP_CHAPTER_SEEDS[0].topics[0].title;

  const seenKeys = new Set<string>();
  const priorAttempts: Attempt[] = [];
  const savedQuizzes: Quiz[] = [baseQuiz];

  // Attempt 1 record (omits questionText on answer 0 to verify quizzes[] lookup)
  for (const q of baseQuiz.questions) {
    seenKeys.add(normalizeQuestionStemKey(q.question));
  }
  priorAttempts.push({
    id: 'att_r1',
    instituteId: 'inst_kvsr',
    instituteAdminUid: 'adm_kvsr',
    userId: 'stu_1',
    quizId: baseQuiz.id,
    quizTitle: baseQuiz.title,
    source: 'doc_topic',
    mode: 'exam',
    docId: baseQuiz.docId,
    topicIds: [topicId],
    topicTitles: [topicTitle],
    params: baseQuiz.params,
    score: baseQuiz.questions.length,
    maxScore: baseQuiz.questions.length,
    accuracy: 100,
    timeTakenSec: 90,
    answers: baseQuiz.questions.map((q, idx) => ({
      questionId: q.id,
      ...(idx === 0 ? {} : { questionText: q.question }),
      selectedAnswer: q.correctAnswer,
      correctAnswer: q.correctAnswer,
      correct: true,
      subject: q.subject,
      chapter: q.chapter,
      topic: topicTitle,
      difficulty: 'Easy',
      bloomLevel: q.bloomLevel,
      type: q.type,
      timeSpentSec: 12,
    })),
    createdAt: '2026-12-01T08:00:00Z',
  });

  // 1) Simulate AI echoing old questions AND a lazy "[Applied Case · Set #2]" paraphrase
  const excludeList = collectExcludedQuestionPrompts(priorAttempts, {
    quizId: baseQuiz.id,
    docId: baseQuiz.docId,
    topicIds: [topicId],
    topicTitles: [topicTitle],
    quizzes: savedQuizzes,
  });
  assert.ok(excludeList.some((p) => p === baseQuiz.questions[0].question));

  const lazyAiQuestions = [
    { ...baseQuiz.questions[0] },
    {
      ...baseQuiz.questions[1],
      question: `[Applied Case · Set #2] ${baseQuiz.questions[1].question}`,
    },
  ];
  const strictDeduped = dedupeNonRepeatingQuestions(lazyAiQuestions, excludeList);
  assert.equal(strictDeduped.length, 0);

  // Run 4 consecutive retakes via resolveNonRepeatingQuizQuestions and assert ZERO repeats
  for (let round = 2; round <= 5; round++) {
    const roundExcluded = collectExcludedQuestionPrompts(priorAttempts, {
      docId: baseQuiz.docId,
      topicIds: [topicId],
      topicTitles: [topicTitle],
      quizzes: savedQuizzes,
    });

    const resolved = resolveNonRepeatingQuizQuestions({
      aiQuestions: lazyAiQuestions,
      excludeQuestions: roundExcluded,
      desiredCount: 5,
      fallbackOptions: {
        docId: baseQuiz.docId,
        topicIds: [topicId],
        topicTitles: [topicTitle],
        subject: baseQuiz.params.subject,
        chapter: baseQuiz.params.chapter,
        previousAttempts: priorAttempts,
        quizzes: savedQuizzes,
      },
    });

    assert.equal(resolved.questions.length, 5, `Expected 5 fresh questions on retake #${round}`);
    for (const q of resolved.questions) {
      const k = normalizeQuestionStemKey(q.question);
      assert.equal(seenKeys.has(k), false, `Repeated stem on retake #${round}: ${q.question}`);
      seenKeys.add(k);
    }

    const roundQuiz: Quiz = {
      ...baseQuiz,
      id: `quiz_round_${round}`,
      questions: resolved.questions,
      createdAt: `2026-12-01T0${round}:00:00Z`,
    };
    savedQuizzes.push(roundQuiz);
    priorAttempts.push({
      ...priorAttempts[0],
      id: `att_r${round}`,
      quizId: roundQuiz.id,
      accuracy: 100,
      answers: resolved.questions.map((q) => ({
        questionId: q.id,
        questionText: q.question,
        selectedAnswer: q.correctAnswer,
        correctAnswer: q.correctAnswer,
        correct: true,
        subject: q.subject,
        chapter: q.chapter,
        topic: topicTitle,
        difficulty: q.difficulty,
        bloomLevel: q.bloomLevel,
        type: q.type,
        timeSpentSec: 12,
      })),
      createdAt: `2026-12-01T0${round}:00:00Z`,
    });
  }

  // Verify cumulative difficulty escalation on topics aced 2+ times
  const targetsAfterTwoAces = computeAdaptiveSectionTargets(priorAttempts.slice(0, 2), 5);
  assert.equal(targetsAfterTwoAces.length > 0, true);
  assert.equal(targetsAfterTwoAces[0].action, 'step_up');
  assert.equal(targetsAfterTwoAces[0].targetDifficulty, 'Hard');
  assert.equal(targetsAfterTwoAces[0].acedCount, 2);
  assert.equal(targetsAfterTwoAces[0].targetBloom, 'Evaluate');
  assert.equal(decideAdaptiveDifficulty(priorAttempts.slice(0, 2)), 'Hard');
});

test('Cloudflare Workers + Static Assets entrypoint and API handler are configured cleanly', async () => {
  const wranglerRaw = fs.readFileSync(path.resolve(process.cwd(), 'wrangler.toml'), 'utf8');
  assert.match(wranglerRaw, /main\s*=\s*"\.\/src\/worker\.ts"/);
  assert.match(wranglerRaw, /\[assets\]/);
  assert.match(wranglerRaw, /directory\s*=\s*"\.\/dist"/);
  assert.match(wranglerRaw, /binding\s*=\s*"ASSETS"/);
  assert.match(wranglerRaw, /run_worker_first\s*=\s*\["\/api\/\*"\]/);
  assert.match(wranglerRaw, /compatibility_flags\s*=\s*\["nodejs_compat"\]/);
  assert.equal(wranglerRaw.includes('pages_build_output_dir'), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/_routes.json')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'functions')), false);

  const headersRaw = fs.readFileSync(path.resolve(process.cwd(), 'public/_headers'), 'utf8');
  assert.match(headersRaw, /X-Content-Type-Options:\s*nosniff/);

  // 0) Worker fetch delegates /api/* to API handler and UI routes to ASSETS binding
  let assetsFetchCalls = 0;
  const assetRes = await workerEntry.fetch(
    new Request('https://kvsr-happy-learn.workers.dev/dashboard', { method: 'GET' }),
    {
      ASSETS: {
        fetch: async () => {
          assetsFetchCalls += 1;
          return new Response('<html>SPA</html>', { status: 200 });
        },
      },
    }
  );
  assert.equal(assetRes.status, 200);
  assert.equal(assetsFetchCalls, 1);

  const workerHealthRes = await workerEntry.fetch(
    new Request('https://kvsr-happy-learn.workers.dev/api/health', { method: 'GET' }),
    { AI_PROVIDER_PRIORITY: 'google,openrouter,nvidia' }
  );
  assert.equal(workerHealthRes.status, 200);
  const workerHealthJson = (await workerHealthRes.json()) as { ok: boolean };
  assert.equal(workerHealthJson.ok, true);

  // 1) GET /api/health bridges Cloudflare env cleanly
  const healthRes = await handleCloudflareApiRequest(
    new Request('https://kvsr-happy-learn.workers.dev/api/health', { method: 'GET' }),
    { AI_PROVIDER_PRIORITY: 'google,openrouter,nvidia' }
  );
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; runtime: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.runtime, 'cloudflare-worker');

  // 2) OPTIONS returns 204 CORS preflight
  const corsRes = await handleCloudflareApiRequest(
    new Request('https://kvsr-happy-learn.pages.dev/api/ai/generate-quiz', { method: 'OPTIONS' })
  );
  assert.equal(corsRes.status, 204);

  // 3) Battle room GET returns serverless notice JSON (never HTML)
  const roomsRes = await handleCloudflareApiRequest(
    new Request('https://kvsr-happy-learn.pages.dev/api/battle/rooms', { method: 'GET' })
  );
  assert.equal(roomsRes.status, 200);
  const roomsJson = (await roomsRes.json()) as { rooms: unknown[]; serverlessNotice: string };
  assert.equal(Array.isArray(roomsJson.rooms), true);
  assert.ok(roomsJson.serverlessNotice.includes('Node.js'));

  // 4) POST /api/ai/generate-quiz validates required body
  const badQuizRes = await handleCloudflareApiRequest(
    new Request('https://kvsr-happy-learn.pages.dev/api/ai/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
  );
  assert.equal(badQuizRes.status, 400);
  const badQuizJson = (await badQuizRes.json()) as { error: string };
  assert.ok(badQuizJson.error.includes('Quiz parameters'));

  // 5) Unknown route returns 404 JSON
  const notFoundRes = await handleCloudflareApiRequest(
    new Request('https://kvsr-happy-learn.pages.dev/api/does-not-exist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
  );
  assert.equal(notFoundRes.status, 404);
});








