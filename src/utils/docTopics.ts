import type { Attempt, DocTopic, StudyDoc } from '../types';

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
        `### Topic ${idx + 1}: ${topic.title} (${topic.difficulty})\nSummary: ${topic.summary}\nKey Points:\n${topic.keyPoints.map((kp) => `- ${kp}`).join('\n')}\nReference Notes:\n${topic.sourceExcerpt}`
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
      if (att.topicIds?.includes(topicIdFilter)) return true;
      if (targetTopic) {
        const lowerTitle = targetTopic.title.trim().toLowerCase();
        if (att.topicTitles?.some((tt) => tt.trim().toLowerCase() === lowerTitle)) return true;
        if (att.answers.some((a) => (a.topic || '').trim().toLowerCase() === lowerTitle)) return true;
      }
      return false;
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

export function normalizeParsedTopics(
  rawTopics: unknown,
  docIdPrefix: string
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
    if (!title || !summary) continue;
    const keyPoints = Array.isArray(item.keyPoints)
      ? item.keyPoints.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 8)
      : [];
    const difficulty =
      typeof item.difficulty === 'string' && validDiffs.has(item.difficulty)
        ? (item.difficulty as DocTopic['difficulty'])
        : 'Medium';

    out.push({
      id: `${docIdPrefix}_t_${i + 1}`,
      title: title.slice(0, 120),
      summary: summary.slice(0, 800),
      keyPoints: keyPoints.length ? keyPoints : [summary.slice(0, 180)],
      sourceExcerpt: sourceExcerpt.slice(0, 4000),
      difficulty,
      order: i + 1,
    });
  }
  return out;
}
