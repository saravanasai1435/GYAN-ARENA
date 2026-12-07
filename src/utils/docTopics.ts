import type { Attempt, DocTopic, StudyDoc, UserProfile } from '../types';
import {
  computeBloomBreakdown,
  generateWhereToImproveAdvice,
  type BloomBreakdown,
} from './quizScoring';

export const TOPIC_COMPLETION_MIN_ACCURACY = 60;
export const DEFAULT_TOPIC_READ_MINUTES = 20;
export const DEFAULT_TOPIC_QUIZ_MINUTES = 10;

export function getAccessibleStudyDocs(
  docs: StudyDoc[],
  role: 'admin' | 'teacher' | 'student',
  userBatchIds: string[]
): StudyDoc[] {
  const sorted = [...docs].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (role === 'admin' || role === 'teacher') {
    return sorted;
  }
  return sorted.filter(
    (doc) =>
      doc.published &&
      (doc.batchIds.length === 0 || doc.batchIds.some((bid) => userBatchIds.includes(bid)))
  );
}

export interface TopicChapterGroup {
  chapterTitle: string;
  topics: DocTopic[];
}

export function groupDocTopicsByChapter(doc: StudyDoc): TopicChapterGroup[] {
  const groups = new Map<string, DocTopic[]>();
  const ordered = [...doc.topics].sort((a, b) => a.order - b.order);
  for (const topic of ordered) {
    const chapterName = (topic.chapterTitle || doc.chapter || 'General Chapter').trim();
    const list = groups.get(chapterName) ?? [];
    list.push(topic);
    groups.set(chapterName, list);
  }
  return Array.from(groups.entries()).map(([chapterTitle, topics]) => ({
    chapterTitle,
    topics,
  }));
}

export function buildTopicsSourceContent(doc: StudyDoc, selectedTopicIds: string[]): {
  selectedTopics: DocTopic[];
  combinedTopicLabel: string;
  combinedSourceText: string;
} {
  const selectedTopics = doc.topics.filter((t) => selectedTopicIds.includes(t.id));
  const targetTopics = selectedTopics.length > 0 ? selectedTopics : doc.topics;

  const combinedTopicLabel =
    targetTopics.length === 1
      ? targetTopics[0].title
      : `${targetTopics.length} Topics (${targetTopics.map((t) => t.title).slice(0, 2).join(', ')}${targetTopics.length > 2 ? '...' : ''})`;

  const combinedSourceText = targetTopics
    .map(
      (topic, idx) =>
        `### Chapter: ${topic.chapterTitle || doc.chapter} | Topic ${idx + 1}: ${topic.title} (${topic.difficulty})\nSummary: ${topic.summary}\nKey Points:\n${topic.keyPoints.map((kp) => `- ${kp}`).join('\n')}\nReference Notes:\n${topic.sourceExcerpt}`
    )
    .join('\n\n');

  return {
    selectedTopics: targetTopics,
    combinedTopicLabel,
    combinedSourceText,
  };
}

export interface TopicAttemptSummary {
  topicId: string;
  topicTitle: string;
  attemptCount: number;
  uniqueStudents: number;
  avgAccuracy: number;
  latestAttemptAt?: string;
}

export function attemptMatchesTopic(
  att: Attempt,
  doc: StudyDoc,
  topic: DocTopic
): boolean {
  if (att.topicIds?.includes(topic.id)) return true;
  const lowerTitle = topic.title.trim().toLowerCase();
  if (att.docId === doc.id) {
    if (att.topicTitles?.some((tt) => tt.trim().toLowerCase() === lowerTitle)) return true;
    if (att.answers.some((a) => (a.topic || '').trim().toLowerCase() === lowerTitle)) return true;
  }
  if (
    att.params.subject === doc.subject &&
    att.answers.some((a) => (a.topic || '').trim().toLowerCase() === lowerTitle)
  ) {
    return true;
  }
  return false;
}

export function getAttemptsForStudyDoc(
  attempts: Attempt[],
  doc: StudyDoc,
  topicIdFilter?: string
): Attempt[] {
  const docTopicIds = new Set(doc.topics.map((t) => t.id));
  const docTopicTitlesLower = new Set(doc.topics.map((t) => t.title.trim().toLowerCase()));

  return attempts
    .filter((att) => {
      const matchesDoc =
        att.docId === doc.id ||
        (att.topicIds?.some((tid) => docTopicIds.has(tid)) ?? false) ||
        (att.answers.some((a) => docTopicTitlesLower.has((a.topic || '').trim().toLowerCase())) &&
          att.params.subject === doc.subject);
      if (!matchesDoc) return false;
      if (!topicIdFilter || topicIdFilter === 'all') return true;
      const targetTopic = doc.topics.find((t) => t.id === topicIdFilter);
      if (!targetTopic) return false;
      return attemptMatchesTopic(att, doc, targetTopic);
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function summarizeTopicScores(doc: StudyDoc, attempts: Attempt[]): TopicAttemptSummary[] {
  return doc.topics.map((topic) => {
    const topicAttempts = getAttemptsForStudyDoc(attempts, doc, topic.id);
    const uniqueStudents = new Set(topicAttempts.map((a) => a.userId)).size;
    const avgAccuracy = topicAttempts.length
      ? Math.round(topicAttempts.reduce((sum, a) => sum + a.accuracy, 0) / topicAttempts.length)
      : 0;
    return {
      topicId: topic.id,
      topicTitle: topic.title,
      attemptCount: topicAttempts.length,
      uniqueStudents,
      avgAccuracy,
      latestAttemptAt: topicAttempts[0]?.createdAt,
    };
  });
}

function normalizeDocPromptKey(text: string): string {
  return (text || '')
    .replace(/^\s*(?:q(?:uestion)?\s*\d+[\).:\-\s]+|\d+[\).:\-\s]+)/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPreviouslyAskedQuestions(
  attempts: Attempt[],
  docId?: string,
  topicIds?: string[],
  topicTitles?: string[],
  quizzes?: Array<{ id: string; questions: Array<{ question: string }> }>
): string[] {
  const seen = new Map<string, string>();
  const topicIdSet = new Set(topicIds || []);
  const titleSet = new Set((topicTitles || []).map((t) => t.trim().toLowerCase()));
  const quizMap = new Map((quizzes || []).map((q) => [q.id, q]));

  const addPrompt = (raw: string | undefined) => {
    const qText = (raw || '').trim();
    if (!qText || qText.length < 6) return;
    const key = normalizeDocPromptKey(qText);
    if (key && !seen.has(key)) {
      seen.set(key, qText);
    }
  };

  for (const att of attempts) {
    const docMatches = docId ? att.docId === docId : true;
    const topicMatches =
      topicIdSet.size === 0 && titleSet.size === 0
        ? docMatches
        : Boolean(att.topicIds?.some((id) => topicIdSet.has(id))) ||
          Boolean(att.topicTitles?.some((t) => titleSet.has(t.trim().toLowerCase()))) ||
          att.answers.some((a) => titleSet.has((a.topic || '').trim().toLowerCase()));

    if (!docMatches && !topicMatches) continue;
    for (const ans of att.answers) {
      addPrompt(ans.questionText);
    }
    const matchedQuiz = quizMap.get(att.quizId);
    if (matchedQuiz) {
      for (const q of matchedQuiz.questions) {
        addPrompt(q.question);
      }
    }
  }

  return Array.from(seen.values()).slice(-120);
}

export type TopicCompletionStatus = 'completed' | 'needs_retry' | 'not_started';

export interface StudentTopicProgressItem {
  docId: string;
  docTitle: string;
  subject: string;
  chapterTitle: string;
  topic: DocTopic;
  completed: boolean;
  status: TopicCompletionStatus;
  attemptsCount: number;
  attemptsToComplete: number | null;
  bestAccuracy: number | null;
  latestAccuracy: number | null;
  avgAccuracy: number | null;
  totalTimeTakenSec: number;
  avgTimeTakenSec: number;
  totalReadingTimeSec: number;
  bloomBreakdown: BloomBreakdown[];
  weakBlooms: BloomBreakdown[];
  whereToImprove: string[];
  latestAttemptAt?: string;
}

export interface StudentCurriculumProgressSummary {
  totalTopics: number;
  completedTopics: number;
  uncompletedTopics: number;
  completionPercent: number;
  totalAttempts: number;
  avgAccuracy: number;
  totalTimeTakenSec: number;
  totalReadingTimeSec: number;
  overallBloomBreakdown: BloomBreakdown[];
  whereToImproveSuggestions: string[];
  perTopic: StudentTopicProgressItem[];
}

export function computeStudentCurriculumProgress(
  docs: StudyDoc[],
  attempts: Attempt[],
  userId: string
): StudentCurriculumProgressSummary {
  const userAttempts = attempts
    .filter((a) => a.userId === userId)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const perTopic: StudentTopicProgressItem[] = [];
  const allDocAnswers = userAttempts.flatMap((a) => a.answers);

  for (const doc of docs) {
    for (const topic of doc.topics) {
      const topicAttemptsAsc = userAttempts.filter((att) => attemptMatchesTopic(att, doc, topic));
      const attemptsCount = topicAttemptsAsc.length;
      const firstPassIdx = topicAttemptsAsc.findIndex(
        (att) => att.accuracy >= TOPIC_COMPLETION_MIN_ACCURACY
      );
      const completed = firstPassIdx !== -1;
      const attemptsToComplete = completed ? firstPassIdx + 1 : null;
      const status: TopicCompletionStatus = completed
        ? 'completed'
        : attemptsCount > 0
          ? 'needs_retry'
          : 'not_started';

      const bestAccuracy = attemptsCount
        ? Math.max(...topicAttemptsAsc.map((a) => a.accuracy))
        : null;
      const latestAttempt = attemptsCount ? topicAttemptsAsc[attemptsCount - 1] : undefined;
      const latestAccuracy = latestAttempt ? latestAttempt.accuracy : null;
      const avgAccuracy = attemptsCount
        ? Math.round(topicAttemptsAsc.reduce((s, a) => s + a.accuracy, 0) / attemptsCount)
        : null;

      const totalTimeTakenSec = topicAttemptsAsc.reduce((s, a) => s + (a.timeTakenSec || 0), 0);
      const avgTimeTakenSec = attemptsCount ? Math.round(totalTimeTakenSec / attemptsCount) : 0;
      const totalReadingTimeSec = topicAttemptsAsc.reduce(
        (s, a) => s + (a.readingTimeSec || 0),
        0
      );

      const topicAnswers = topicAttemptsAsc.flatMap((a) => a.answers);
      const bloomBreakdown = computeBloomBreakdown(topicAnswers);
      const advice = generateWhereToImproveAdvice(topicAnswers);

      perTopic.push({
        docId: doc.id,
        docTitle: doc.title,
        subject: doc.subject,
        chapterTitle: topic.chapterTitle || doc.chapter,
        topic,
        completed,
        status,
        attemptsCount,
        attemptsToComplete,
        bestAccuracy,
        latestAccuracy,
        avgAccuracy,
        totalTimeTakenSec,
        avgTimeTakenSec,
        totalReadingTimeSec,
        bloomBreakdown,
        weakBlooms: advice.weakBlooms,
        whereToImprove:
          attemptsCount === 0
            ? [
                `Read "${topic.title}" (${topic.readMinutes ?? DEFAULT_TOPIC_READ_MINUTES} min) then complete the ${topic.quizMinutes ?? DEFAULT_TOPIC_QUIZ_MINUTES}-min Bloom evaluation quiz.`,
              ]
            : advice.suggestions,
        latestAttemptAt: latestAttempt?.createdAt,
      });
    }
  }

  const totalTopics = perTopic.length;
  const completedTopics = perTopic.filter((t) => t.completed).length;
  const uncompletedTopics = totalTopics - completedTopics;
  const completionPercent = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

  const docScopedAttempts = userAttempts.filter((att) =>
    docs.some((doc) => doc.topics.some((t) => attemptMatchesTopic(att, doc, t)))
  );
  const relevantAttempts = docScopedAttempts.length > 0 ? docScopedAttempts : userAttempts;
  const totalAttempts = relevantAttempts.length;
  const avgAccuracy = totalAttempts
    ? Math.round(relevantAttempts.reduce((s, a) => s + a.accuracy, 0) / totalAttempts)
    : 0;
  const totalTimeTakenSec = relevantAttempts.reduce((s, a) => s + (a.timeTakenSec || 0), 0);
  const totalReadingTimeSec = relevantAttempts.reduce((s, a) => s + (a.readingTimeSec || 0), 0);

  const relevantAnswers = relevantAttempts.flatMap((a) => a.answers);
  const overallBloomBreakdown = computeBloomBreakdown(
    relevantAnswers.length > 0 ? relevantAnswers : allDocAnswers
  );
  const overallAdvice = generateWhereToImproveAdvice(
    relevantAnswers.length > 0 ? relevantAnswers : allDocAnswers
  );

  return {
    totalTopics,
    completedTopics,
    uncompletedTopics,
    completionPercent,
    totalAttempts,
    avgAccuracy,
    totalTimeTakenSec,
    totalReadingTimeSec,
    overallBloomBreakdown,
    whereToImproveSuggestions: overallAdvice.suggestions,
    perTopic,
  };
}

export interface StaffStudentProgressRow {
  student: UserProfile;
  completedTopics: number;
  totalTopics: number;
  completionPercent: number;
  totalAttempts: number;
  avgAccuracy: number;
  totalTimeTakenSec: number;
  totalReadingTimeSec: number;
  weakestFocus: string;
  status: 'completed_all' | 'in_progress' | 'not_started';
  summary: StudentCurriculumProgressSummary;
}

export function computeAllStudentsTopicProgress(
  docs: StudyDoc[],
  students: UserProfile[],
  attempts: Attempt[]
): StaffStudentProgressRow[] {
  const attemptsByUser = new Map<string, Attempt[]>();
  for (const att of attempts) {
    const arr = attemptsByUser.get(att.userId) ?? [];
    arr.push(att);
    attemptsByUser.set(att.userId, arr);
  }

  return students.map((student) => {
    const stuDocs = getAccessibleStudyDocs(docs, 'student', student.batchIds || []);
    const targetDocs = stuDocs.length > 0 ? stuDocs : docs.filter((d) => d.published);
    const stuAttempts = attemptsByUser.get(student.uid) ?? [];
    const summary = computeStudentCurriculumProgress(targetDocs, stuAttempts, student.uid);

    const weakestBloom = summary.overallBloomBreakdown
      .filter((b) => b.attempted > 0 && b.accuracy < 70)
      .sort((a, b) => a.accuracy - b.accuracy)[0];

    const weakestTopic = summary.perTopic
      .filter((p) => p.attemptsCount > 0 && !p.completed)
      .sort((a, b) => (a.bestAccuracy ?? 0) - (b.bestAccuracy ?? 0))[0];

    let weakestFocus = 'Pending start';
    if (summary.totalAttempts > 0) {
      if (weakestBloom) {
        weakestFocus = `${weakestBloom.bloomLevel} (${weakestBloom.accuracy}%)`;
      } else if (weakestTopic) {
        weakestFocus = `Retry: ${weakestTopic.topic.title}`;
      } else if (summary.completedTopics === summary.totalTopics && summary.totalTopics > 0) {
        weakestFocus = 'All topics mastered';
      } else {
        weakestFocus = 'On track';
      }
    }

    const status: StaffStudentProgressRow['status'] =
      summary.totalTopics > 0 && summary.completedTopics === summary.totalTopics
        ? 'completed_all'
        : summary.totalAttempts > 0
          ? 'in_progress'
          : 'not_started';

    return {
      student,
      completedTopics: summary.completedTopics,
      totalTopics: summary.totalTopics,
      completionPercent: summary.completionPercent,
      totalAttempts: summary.totalAttempts,
      avgAccuracy: summary.avgAccuracy,
      totalTimeTakenSec: summary.totalTimeTakenSec,
      totalReadingTimeSec: summary.totalReadingTimeSec,
      weakestFocus,
      status,
      summary,
    };
  });
}

export function normalizeParsedTopics(
  rawTopics: unknown,
  docIdPrefix: string,
  defaultChapterTitle = 'Chapter 1: Core Concepts'
): DocTopic[] {
  if (!Array.isArray(rawTopics)) return [];
  const validDiffs = new Set(['Easy', 'Medium', 'Hard']);
  const out: DocTopic[] = [];

  for (let i = 0; i < rawTopics.length; i++) {
    const item = rawTopics[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
    const sourceExcerpt = typeof item.sourceExcerpt === 'string' ? item.sourceExcerpt.trim() : summary;
    const chapterTitle =
      typeof item.chapterTitle === 'string' && item.chapterTitle.trim()
        ? item.chapterTitle.trim()
        : defaultChapterTitle;
    if (!title || !summary) continue;
    const keyPoints = Array.isArray(item.keyPoints)
      ? item.keyPoints.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 12)
      : [];
    const difficulty =
      typeof item.difficulty === 'string' && validDiffs.has(item.difficulty)
        ? (item.difficulty as DocTopic['difficulty'])
        : 'Medium';

    const readMinutes =
      typeof item.readMinutes === 'number' && Number.isFinite(item.readMinutes)
        ? Math.max(5, Math.min(60, Math.round(item.readMinutes)))
        : DEFAULT_TOPIC_READ_MINUTES;
    const quizMinutes =
      typeof item.quizMinutes === 'number' && Number.isFinite(item.quizMinutes)
        ? Math.max(5, Math.min(30, Math.round(item.quizMinutes)))
        : DEFAULT_TOPIC_QUIZ_MINUTES;

    out.push({
      id: `${docIdPrefix}_t_${i + 1}`,
      chapterTitle: chapterTitle.slice(0, 120),
      title: title.slice(0, 120),
      summary: summary.slice(0, 1200),
      keyPoints: keyPoints.length ? keyPoints : [summary.slice(0, 180)],
      sourceExcerpt: sourceExcerpt.slice(0, 25000),
      difficulty,
      readMinutes,
      quizMinutes,
      order: i + 1,
    });
  }
  return out;
}

