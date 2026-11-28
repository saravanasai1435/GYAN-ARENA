import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateStudentId,
  generateSafePassword,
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
  summarizeQuizActivities,
} from './quizScoring';
import { scheduleNextLeitnerBox, getDueFlashcards } from './leitner';
import { parseStudentsCsv, exportRowsToCsv } from './csvAndExport';
import { createDemoSeedData } from '../data/seedData';
import {
  buildProviderOrder,
  extractJsonObject,
  normalizeQuestionType,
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
} from './docTopics';
import type { Attempt, Flashcard, Quiz, StudyDoc } from '../types';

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

test('studentIdToSyntheticEmail maps student ID deterministically', () => {
  assert.equal(studentIdToSyntheticEmail('NIS-2026-0001'), 'nis-2026-0001@students.quizforge.local');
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

test('KVSR I B.Pharm (2026-27) demo seed contains all 105 real students and zero fake results', () => {
  const seed = createDemoSeedData();
  assert.equal(seed.institute.code, 'KVSR');
  assert.equal(
    seed.institute.name,
    'K.V.S.R. Siddhartha College of Pharmaceutical Sciences, Vijayawada'
  );
  assert.equal(seed.batches.length, 1);
  assert.equal(seed.batches[0].name, 'I B.Pharm (2026-27)');

  const students = seed.users.filter((u) => u.role === 'student');
  assert.equal(students.length, 105);
  assert.equal(students[0].studentId, 'KVSR-2026-0001');
  assert.equal(students[0].fullName, 'ALLADA CHANDRA KRANTHI NAIDU');
  assert.equal(students[0].rollNo, 'Y26BPH140001 (Adm 2377)');
  assert.equal(students[0].onboardingComplete, false);

  assert.equal(students[1].studentId, 'KVSR-2026-0002');
  assert.equal(students[1].fullName, 'GADDIPATI RAM TEJESWAR');
  assert.equal(students[1].rollNo, 'Y26BPH140002 (Adm 2378)');
  assert.equal(students[1].onboardingComplete, true);

  assert.equal(students[104].studentId, 'KVSR-2026-0105');
  assert.equal(students[104].fullName, 'YELUBANDI BHAVYA SUDHA SAHITHI');
  assert.equal(students[104].rollNo, 'Y26BPH140105 (Adm 2481)');

  const uniqueStudentIds = new Set(students.map((s) => s.studentId));
  assert.equal(uniqueStudentIds.size, 105);
  for (const s of students) {
    assert.ok((s.rollNo || '').length <= 32, `rollNo too long for ${s.studentId}`);
    if (s.displayName) {
      assert.ok(s.displayName.length >= 2 && s.displayName.length <= 30, `displayName invalid for ${s.studentId}`);
    }
    assert.equal(s.xp, 0);
    assert.equal(s.streak, 0);
  }

  assert.equal(seed.attempts.length, 0);
  assert.equal(seed.submissions.length, 0);
});

test('NVIDIA NIM & OpenRouter AI helpers extract JSON, route providers, and validate progressive questions', () => {
  const withFence = `<think>Reasoning trace here</think>\n\`\`\`json\n{"title":"HAP Quiz","ok":true}\n\`\`\``;
  const parsed = extractJsonObject<{ title: string; ok: boolean }>(withFence);
  assert.equal(parsed.title, 'HAP Quiz');
  assert.equal(parsed.ok, true);

  assert.deepEqual(buildProviderOrder('nvidia,openrouter', true, true, false), ['nvidia', 'openrouter']);
  assert.deepEqual(buildProviderOrder('openrouter,nvidia', true, true, false), ['openrouter', 'nvidia']);
  assert.deepEqual(buildProviderOrder('nvidia,openrouter', true, true, true), ['openrouter', 'nvidia']);
  assert.deepEqual(buildProviderOrder(undefined, false, true, false), ['openrouter']);
  assert.deepEqual(buildProviderOrder(undefined, false, false, false), []);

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



