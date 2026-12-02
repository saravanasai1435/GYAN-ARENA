import type {
  Assignment,
  Quiz,
  QuizParams,
  QuizQuestion,
  StudyDoc,
} from '../types';
import {
  HAP_CHAPTER_1_1,
  HAP_CHAPTER_1_2,
  HAP_CHAPTER_1_3,
  type HapChapterSeed,
} from './hapChaptersIntroCellTissue';
import {
  HAP_CHAPTER_3_1,
  HAP_CHAPTER_3_2,
} from './hapChaptersBloodLymph';
import { HAP_CHAPTER_7 } from './hapChapterDigestive';
import { enforceProgressiveQuestionOrder } from '../utils/quizScoring';

export const HAP_CHAPTER_SEEDS: HapChapterSeed[] = [
  HAP_CHAPTER_1_1,
  HAP_CHAPTER_1_2,
  HAP_CHAPTER_1_3,
  HAP_CHAPTER_3_1,
  HAP_CHAPTER_3_2,
  HAP_CHAPTER_7,
];

export const NO_DEADLINE_ISO = '2099-12-31T23:59:00.000Z';

export const HAP_SUBJECT_NAME = 'Human Anatomy & Physiology';

export const ALL_HAP_CHAPTER_NAMES: string[] = HAP_CHAPTER_SEEDS.map((c) => c.chapter);

export const ALL_HAP_CURATED_QUESTIONS: QuizQuestion[] = HAP_CHAPTER_SEEDS.flatMap((ch) =>
  ch.topics.flatMap((tp) => tp.questions)
);

export function getHapQuestionsForTarget(options: {
  docId?: string;
  topicIds?: string[];
  topicTitles?: string[];
  subject?: string;
  chapter?: string;
}): QuizQuestion[] {
  const { docId, topicIds, topicTitles, chapter } = options;
  const topicIdSet = new Set(topicIds || []);
  const topicTitleSet = new Set((topicTitles || []).map((t) => t.trim().toLowerCase()));

  let matchedTopics = HAP_CHAPTER_SEEDS.flatMap((ch) =>
    ch.topics.map((tp) => ({ ch, tp }))
  ).filter(({ ch, tp }) => {
    if (topicIdSet.size > 0 && topicIdSet.has(tp.id)) return true;
    if (topicTitleSet.size > 0 && topicTitleSet.has(tp.title.trim().toLowerCase())) return true;
    if (docId && ch.docId === docId && topicIdSet.size === 0 && topicTitleSet.size === 0) return true;
    if (!docId && chapter && ch.chapter.toLowerCase() === chapter.trim().toLowerCase()) return true;
    return false;
  });

  if (matchedTopics.length === 0 && docId) {
    matchedTopics = HAP_CHAPTER_SEEDS.filter((ch) => ch.docId === docId).flatMap((ch) =>
      ch.topics.map((tp) => ({ ch, tp }))
    );
  }

  return matchedTopics.flatMap(({ tp }) => tp.questions);
}

export interface HapSeedBundleOptions {
  instituteId: string;
  instituteAdminUid: string;
  staffUid: string;
  staffName: string;
  batchIds: string[];
  teacherIds: string[];
  studentIds: string[];
  createdAt?: string;
}

export interface HapSeedBundle {
  studyDocs: StudyDoc[];
  quizzes: Quiz[];
  assignments: Assignment[];
}

function makeTopicSlug(docId: string, order: number): string {
  const shortDoc = docId.replace(/^doc_kvsr_hap_/, '');
  return `tp_${shortDoc}_${order}`;
}

export function buildCanonicalHapSeedBundle(opts: HapSeedBundleOptions): HapSeedBundle {
  const nowIso = opts.createdAt || '2026-12-01T00:00:00.000Z';
  const batchIds = opts.batchIds.length > 0 ? opts.batchIds.slice(0, 30) : ['batch_main'];
  const teacherIds = Array.from(new Set([...opts.teacherIds, opts.staffUid])).slice(0, 50);
  const studentIds = Array.from(new Set(opts.studentIds)).slice(0, 500);

  const studyDocs: StudyDoc[] = [];
  const quizzes: Quiz[] = [];
  const assignments: Assignment[] = [];

  for (const ch of HAP_CHAPTER_SEEDS) {
    const fullSourceText = ch.topics
      .map(
        (tp) =>
          `## ${tp.chapterTitle} — Topic ${tp.order}: ${tp.title}\n${tp.summary}\nKey Takeaways:\n- ${tp.keyPoints.join('\n- ')}\n\n${tp.sourceExcerpt}`
      )
      .join('\n\n')
      .slice(0, 140000);

    const docObj: StudyDoc = {
      id: ch.docId,
      instituteId: opts.instituteId,
      instituteAdminUid: opts.instituteAdminUid,
      uploadedBy: opts.staffUid,
      uploadedByName: opts.staffName || 'KVSR HAP Faculty',
      title: ch.title.slice(0, 160),
      fileName: ch.fileName.slice(0, 160),
      fileType: 'application/pdf',
      subject: ch.subject.slice(0, 80),
      chapter: ch.chapter.slice(0, 120),
      batchIds,
      teacherIds,
      published: true,
      topics: ch.topics.map((tp) => ({
        id: tp.id,
        order: tp.order,
        chapterTitle: tp.chapterTitle,
        title: tp.title,
        summary: tp.summary,
        keyPoints: tp.keyPoints,
        sourceExcerpt: tp.sourceExcerpt,
        difficulty: tp.difficulty,
        readMinutes: tp.readMinutes,
        quizMinutes: tp.quizMinutes,
      })),
      fullSourceText,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    studyDocs.push(docObj);

    // 1) Topic-wise Open Quizzes & No-Deadline Unlimited Assignments
    for (const tp of ch.topics) {
      const slug = makeTopicSlug(ch.docId, tp.order);
      const tQuizId = `quiz_hap_${slug}`;
      const tAssignId = `assign_hap_${slug}`;
      const initialQuestions = enforceProgressiveQuestionOrder(tp.questions.slice(0, 5));
      const tParams: QuizParams = {
        numQuestions: initialQuestions.length,
        difficulty: 'Mixed',
        questionTypes: ['MCQ', 'True/False', 'Fill in the blank', 'Match the following', 'Integers'],
        subject: ch.subject,
        chapter: ch.chapter,
        topic: tp.title,
        bloomLevel: 'Understand',
        timerMode: 'total',
        timerSeconds: tp.quizMinutes * 60,
        negativeMarking: false,
        negativeValue: 0,
        language: 'English',
      };

      quizzes.push({
        id: tQuizId,
        instituteId: opts.instituteId,
        instituteAdminUid: opts.instituteAdminUid,
        ownerId: opts.staffUid,
        title: `${ch.chapter} — ${tp.title}`.slice(0, 160),
        visibility: 'batch',
        allowedBatchIds: batchIds,
        allowedStudentIds: studentIds,
        teacherIds,
        docId: ch.docId,
        topicIds: [tp.id],
        params: tParams,
        questions: initialQuestions,
        createdAt: nowIso,
      });

      assignments.push({
        id: tAssignId,
        instituteId: opts.instituteId,
        instituteAdminUid: opts.instituteAdminUid,
        createdBy: opts.staffUid,
        title: `Topic Quiz: ${tp.title}`.slice(0, 160),
        instructions:
          `Open topic evaluation for ${ch.chapter} (${tp.title}). No last date for completion — attempt unlimited times with non-repeating adaptive questions & Bloom's taxonomy assessment; your best score counts toward the leaderboard.`.slice(
            0,
            1800
          ),
        quizId: tQuizId,
        docId: ch.docId,
        topicIds: [tp.id],
        topicTitles: [tp.title],
        batchIds,
        teacherIds,
        targetStudentIds: studentIds,
        startAt: nowIso,
        dueAt: NO_DEADLINE_ISO,
        noDeadline: true,
        timeLimitMin: tp.quizMinutes,
        attemptsAllowed: 999,
        shuffleQuestions: true,
        shuffleOptions: true,
        resultsVisibleMode: 'immediate',
        maxViolations: 5,
        createdAt: nowIso,
      });
    }

    // 2) Chapter-wise Cumulative Assessment & Open No-Deadline Assignment
    const chapterQuestionsRaw: QuizQuestion[] = [];
    for (const tp of ch.topics) {
      if (tp.questions[0]) chapterQuestionsRaw.push(tp.questions[0]);
      if (tp.questions[3]) chapterQuestionsRaw.push(tp.questions[3]);
      else if (tp.questions[1]) chapterQuestionsRaw.push(tp.questions[1]);
    }
    const chapterInitialQs = enforceProgressiveQuestionOrder(chapterQuestionsRaw.slice(0, 12));
    const chapterDurationMin = Math.max(15, ch.topics.length * 5);

    const chParams: QuizParams = {
      numQuestions: chapterInitialQs.length,
      difficulty: 'Mixed',
      questionTypes: ['MCQ', 'True/False', 'Fill in the blank', 'Match the following', 'Integers'],
      subject: ch.subject,
      chapter: ch.chapter,
      topic: `${ch.chapter} (All ${ch.topics.length} Topics)`,
      bloomLevel: 'Apply',
      timerMode: 'total',
      timerSeconds: chapterDurationMin * 60,
      negativeMarking: false,
      negativeValue: 0,
      language: 'English',
    };

    quizzes.push({
      id: ch.chapterQuizId,
      instituteId: opts.instituteId,
      instituteAdminUid: opts.instituteAdminUid,
      ownerId: opts.staffUid,
      title: `Chapter Quiz: ${ch.chapter}`.slice(0, 160),
      visibility: 'batch',
      allowedBatchIds: batchIds,
      allowedStudentIds: studentIds,
      teacherIds,
      docId: ch.docId,
      topicIds: ch.topics.map((t) => t.id),
      params: chParams,
      questions: chapterInitialQs,
      createdAt: nowIso,
    });

    assignments.push({
      id: ch.chapterAssignmentId,
      instituteId: opts.instituteId,
      instituteAdminUid: opts.instituteAdminUid,
      createdBy: opts.staffUid,
      title: `Chapter Assessment: ${ch.chapter}`.slice(0, 160),
      instructions:
        `Comprehensive chapter quiz covering all ${ch.topics.length} topics of ${ch.chapter}. No due date — unlimited adaptive retakes with Bloom's taxonomy profiling and non-repeating questions.`.slice(
          0,
          1800
        ),
      quizId: ch.chapterQuizId,
      docId: ch.docId,
      topicIds: ch.topics.map((t) => t.id),
      topicTitles: ch.topics.map((t) => t.title),
      batchIds,
      teacherIds,
      targetStudentIds: studentIds,
      startAt: nowIso,
      dueAt: NO_DEADLINE_ISO,
      noDeadline: true,
      timeLimitMin: chapterDurationMin,
      attemptsAllowed: 999,
      shuffleQuestions: true,
      shuffleOptions: true,
      resultsVisibleMode: 'immediate',
      maxViolations: 5,
      createdAt: nowIso,
    });
  }

  return { studyDocs, quizzes, assignments };
}
