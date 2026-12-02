import React, { useMemo, useState } from 'react';
import { Clock, Download, MessageSquareText, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Assignment, FacultyReviewRating, Quiz, Submission } from '../types';
import {
  buildQuizFallbackSourceText,
  buildSuggestedFacultyReviewDraft,
  collectExcludedQuestionPrompts,
  computeAdaptiveSectionTargets,
  dedupeNonRepeatingQuestions,
} from '../utils/clanAndAdaptive';
import { NO_DEADLINE_ISO } from '../data/hapCurriculum';
import {
  buildAdaptiveHapRetakeQuestions,
  decideAdaptiveDifficulty,
} from '../utils/hapAdaptiveFallback';
import { downloadCsvFile, exportRowsToCsv } from '../utils/csvAndExport';
import { buildTopicsSourceContent, getAccessibleStudyDocs } from '../utils/docTopics';
import { computeStageBreakdown, summarizeQuizActivities } from '../utils/quizScoring';
import { safeFetchJson } from '../utils/safeJson';

interface AssignmentsViewProps {
  onStartAssignment: (quiz: Quiz, assignment: Assignment, attemptNumber?: number) => void;
}

export const AssignmentsView: React.FC<AssignmentsViewProps> = ({ onStartAssignment }) => {
  const {
    currentUser,
    institute,
    users,
    batches,
    quizzes,
    attempts,
    assignments,
    submissions,
    studyDocs,
    saveQuiz,
    saveAttemptFacultyReview,
    createAssignment,
    updateSubmission,
    syncCurriculumToDb,
    addToast,
  } = useApp();

  const isStaff = currentUser?.role === 'admin' || currentUser?.role === 'teacher';
  const [studentFilter, setStudentFilter] = useState<'pending' | 'submitted' | 'overdue'>('pending');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(assignments[0]?.id || '');
  const [retakeLoadingId, setRetakeLoadingId] = useState<string | null>(null);
  const [syncingHap, setSyncingHap] = useState(false);

  const staffDocs = useMemo(
    () =>
      getAccessibleStudyDocs(
        studyDocs,
        currentUser?.role || 'teacher',
        currentUser?.batchIds || []
      ),
    [studyDocs, currentUser]
  );

  // Create Assignment Form State
  const [showCreate, setShowCreate] = useState(false);
  const [assignSourceMode, setAssignSourceMode] = useState<'quiz' | 'doc_topic'>('quiz');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [quizId, setQuizId] = useState(quizzes[0]?.id || '');
  const [assignDocId, setAssignDocId] = useState(staffDocs[0]?.id || '');
  const [assignDocTopicIds, setAssignDocTopicIds] = useState<string[]>(
    staffDocs[0]?.topics[0]?.id ? [staffDocs[0].topics[0].id] : []
  );
  const [assignDocQCount, setAssignDocQCount] = useState(5);
  const [creatingFromDoc, setCreatingFromDoc] = useState(false);
  const [targetBatchIds, setTargetBatchIds] = useState<string[]>(batches[0]?.id ? [batches[0].id] : []);
  const [noDeadline, setNoDeadline] = useState(true);
  const [dueAt, setDueAt] = useState(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16));
  const [timeLimitMin, setTimeLimitMin] = useState(20);
  const [attemptsAllowed] = useState(999);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [resultsMode, setResultsMode] = useState<'immediate' | 'after_due'>('immediate');
  const [maxViolations, setMaxViolations] = useState(3);

  // Manual & AI grading + Respected Faculty Review state
  const [gradingSubmission, setGradingSubmission] = useState<Submission | null>(null);
  const [reviewRating, setReviewRating] = useState<FacultyReviewRating>('Good');
  const [reviewComment, setReviewComment] = useState('');
  const [aiGradeSuggestion, setAiGradeSuggestion] = useState<{
    suggestedCorrect: boolean;
    suggestedScoreRatio: number;
    feedback: string;
  } | null>(null);

  const selectedAssignDoc = staffDocs.find((d) => d.id === assignDocId) || staffDocs[0] || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || targetBatchIds.length === 0) {
      addToast('error', 'Select at least one target batch.');
      return;
    }

    let resolvedQuizId = quizId;
    let docId: string | undefined;
    let topicIds: string[] | undefined;
    let topicTitles: string[] | undefined;

    if (assignSourceMode === 'doc_topic') {
      if (!selectedAssignDoc) {
        addToast('error', 'Upload a study document with topics first.');
        return;
      }
      const chosenIds =
        assignDocTopicIds.length > 0
          ? assignDocTopicIds
          : selectedAssignDoc.topics.map((t) => t.id);
      const { selectedTopics, combinedTopicLabel, combinedSourceText } =
        buildTopicsSourceContent(selectedAssignDoc, chosenIds);

      setCreatingFromDoc(true);
      try {
        const params: Quiz['params'] = {
          numQuestions: Math.max(5, Math.min(30, assignDocQCount)),
          difficulty: 'Mixed',
          questionTypes: ['MCQ', 'True/False'],
          subject: selectedAssignDoc.subject,
          chapter: selectedAssignDoc.chapter,
          topic: combinedTopicLabel,
          bloomLevel: 'Understand',
          timerMode: 'total',
          timerSeconds: timeLimitMin * 60,
          negativeMarking: false,
          negativeValue: 0,
          language: 'English',
        };
        const res = await safeFetchJson<{ questions?: Quiz['questions']; error?: string }>(
          '/api/ai/generate-quiz',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: currentUser.uid,
              isAssignedTopicQuiz: true,
              params,
              sourceText: combinedSourceText,
            }),
          }
        );
        let generatedQuestions = res.ok ? res.data?.questions : undefined;
        if (!generatedQuestions || generatedQuestions.length === 0) {
          const fallback = buildAdaptiveHapRetakeQuestions({
            docId: selectedAssignDoc.id,
            topicIds: chosenIds,
            topicTitles: selectedTopics.map((t) => t.title),
            subject: selectedAssignDoc.subject,
            chapter: selectedAssignDoc.chapter,
            previousAttempts: [],
            desiredCount: params.numQuestions,
            preferredDifficulty: 'Mixed',
          });
          if (fallback.questions.length > 0) {
            generatedQuestions = fallback.questions;
          }
        }
        if (!generatedQuestions || generatedQuestions.length === 0) {
          addToast('error', res.error || 'Could not generate quiz from document topics.');
          setCreatingFromDoc(false);
          return;
        }
        resolvedQuizId = `quiz_docassign_${Date.now()}`;
        docId = selectedAssignDoc.id;
        topicIds = selectedTopics.map((t) => t.id);
        topicTitles = selectedTopics.map((t) => t.title);
        await saveQuiz({
          id: resolvedQuizId,
          instituteId: institute.id,
          instituteAdminUid: institute.adminUid,
          ownerId: currentUser.uid,
          title: title.trim() || `${selectedAssignDoc.subject}: ${combinedTopicLabel}`,
          visibility: 'batch',
          allowedBatchIds: targetBatchIds,
          docId,
          topicIds,
          params,
          questions: generatedQuestions,
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        addToast('error', err instanceof Error ? err.message : 'Network error.');
        setCreatingFromDoc(false);
        return;
      }
      setCreatingFromDoc(false);
    } else if (!quizId) {
      addToast('error', 'Select a quiz and at least one batch.');
      return;
    }

    const newAssign: Assignment = {
      id: `assign_${Date.now()}`,
      instituteId: institute.id,
      instituteAdminUid: institute.adminUid,
      createdBy: currentUser.uid,
      title: title.trim(),
      instructions: instructions.trim(),
      quizId: resolvedQuizId,
      ...(docId ? { docId } : {}),
      ...(topicIds ? { topicIds } : {}),
      ...(topicTitles ? { topicTitles } : {}),
      batchIds: targetBatchIds,
      startAt: new Date().toISOString(),
      dueAt: noDeadline ? NO_DEADLINE_ISO : new Date(dueAt).toISOString(),
      noDeadline,
      timeLimitMin,
      attemptsAllowed,
      shuffleQuestions,
      shuffleOptions: true,
      resultsVisibleMode: resultsMode,
      maxViolations,
      createdAt: new Date().toISOString(),
    };
    await createAssignment(newAssign);
    setSelectedAssignmentId(newAssign.id);
    setTitle('');
    setInstructions('');
    setShowCreate(false);
    addToast('success', 'Assignment published and batch notifications dispatched.');
  };

  const handleSyncHapToDb = async () => {
    setSyncingHap(true);
    try {
      const summary = await syncCurriculumToDb(false);
      addToast(
        'success',
        `HAP DB Sync complete: ${summary.syncedDocs} chapter modules, ${summary.syncedQuizzes} Bloom quizzes, ${summary.syncedAssignments} open assignments updated.`
      );
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Could not sync HAP modules to DB.');
    } finally {
      setSyncingHap(false);
    }
  };

  const handleLaunchAdaptiveAssignment = async (assignment: Assignment, baseQuiz: Quiz) => {
    if (!currentUser) return;
    const myPriorAttempts = attempts.filter(
      (att) =>
        att.userId === currentUser.uid &&
        (att.quizId === assignment.quizId ||
          (assignment.docId && att.docId === assignment.docId && att.source === 'assignment') ||
          (att.quizTitle && att.quizTitle.toLowerCase().includes(assignment.title.toLowerCase())))
    );

    if (myPriorAttempts.length === 0) {
      onStartAssignment(baseQuiz, assignment, 1);
      return;
    }

    setRetakeLoadingId(assignment.id);
    try {
      const nextAttemptNumber = myPriorAttempts.length + 1;
      const nextDifficulty = decideAdaptiveDifficulty(myPriorAttempts);
      const excludeQuestions = collectExcludedQuestionPrompts(myPriorAttempts, {
        quizId: assignment.quizId,
        docId: assignment.docId || baseQuiz.docId,
        topicIds: assignment.topicIds || baseQuiz.topicIds,
        topicTitles: assignment.topicTitles,
        extraQuestions: baseQuiz.questions,
      });
      const adaptiveTargets = computeAdaptiveSectionTargets(
        myPriorAttempts,
        baseQuiz.questions.length
      );
      const sourceText = buildQuizFallbackSourceText(baseQuiz, studyDocs);

      const res = await safeFetchJson<{ questions?: Quiz['questions']; error?: string }>(
        '/api/ai/generate-quiz',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: currentUser.uid,
            isAssignedTopicQuiz: true,
            params: {
              ...baseQuiz.params,
              difficulty: nextDifficulty,
              numQuestions: baseQuiz.questions.length,
            },
            sourceText,
            excludeQuestions,
            adaptiveTargets,
            attemptNumber: nextAttemptNumber,
          }),
        }
      );

      let freshQuestions =
        res.ok && res.data?.questions?.length
          ? dedupeNonRepeatingQuestions(res.data.questions, excludeQuestions)
          : [];

      if (freshQuestions.length < Math.min(4, baseQuiz.questions.length)) {
        const curatedFallback = buildAdaptiveHapRetakeQuestions({
          quiz: baseQuiz,
          docId: assignment.docId || baseQuiz.docId,
          topicIds: assignment.topicIds || baseQuiz.topicIds,
          topicTitles: assignment.topicTitles,
          subject: baseQuiz.params.subject,
          chapter: baseQuiz.params.chapter,
          previousAttempts: myPriorAttempts,
          desiredCount: baseQuiz.questions.length,
          preferredDifficulty: nextDifficulty,
        });
        if (curatedFallback.questions.length > 0) {
          freshQuestions = curatedFallback.questions;
        }
      }

      if (freshQuestions.length === 0) {
        addToast('error', res.error || 'Could not generate fresh adaptive questions.');
        setRetakeLoadingId(null);
        return;
      }

      const adaptiveQuiz: Quiz = {
        ...baseQuiz,
        id: `quiz_assign_adapt_${Date.now()}`,
        title: `${assignment.title} (Adaptive Attempt #${nextAttemptNumber})`,
        params: {
          ...baseQuiz.params,
          difficulty: nextDifficulty,
          numQuestions: freshQuestions.length,
        },
        questions: freshQuestions,
        createdAt: new Date().toISOString(),
      };
      await saveQuiz(adaptiveQuiz);
      addToast(
        'success',
        `Prepared ${freshQuestions.length} non-repeating ${nextDifficulty} Bloom questions (Attempt #${nextAttemptNumber}).`
      );
      onStartAssignment(adaptiveQuiz, assignment, nextAttemptNumber);
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Failed to load adaptive retake.');
    } finally {
      setRetakeLoadingId(null);
    }
  };

  // Student View
  const myAssignments = useMemo(() => {
    if (!currentUser) return [];
    return assignments.filter((a) => a.batchIds.some((bid) => currentUser.batchIds.includes(bid)));
  }, [assignments, currentUser]);

  if (!isStaff && currentUser) {
    const categorized = myAssignments.filter((a) => {
      const sub = submissions.find((s) => s.assignmentId === a.id && s.userId === currentUser.uid);
      const isSubmitted = Boolean(sub);
      const isOverdue =
        !isSubmitted && !a.noDeadline && Date.now() > Date.parse(sub?.extendedDueAt || a.dueAt);
      if (studentFilter === 'submitted') return isSubmitted;
      if (studentFilter === 'overdue') return isOverdue;
      return !isSubmitted && !isOverdue;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
              Monitored Batch Evaluations
            </p>
            <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
              My Assignments (Unlimited Adaptive Attempts)
            </h1>
            <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
              Attempt any assignment unlimited times. Retakes generate fresh non-repeating questions—same difficulty on missed questions, stepped-up difficulty on mastered sections.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#e5eeff] dark:bg-[#102a36] self-start shadow-xs">
            {(['pending', 'submitted', 'overdue'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStudentFilter(tab)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold capitalize transition-all ${
                  studentFilter === tab
                    ? 'bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] shadow-xs'
                    : 'text-[#41484a] dark:text-[#9eb5bd]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {categorized.length === 0 ? (
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-10 text-center text-sm text-[#41484a] dark:text-[#9eb5bd] shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            No {studentFilter} assignments right now.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {categorized.map((a) => {
              const quiz = quizzes.find((q) => q.id === a.quizId);
              const sub = submissions.find((s) => s.assignmentId === a.id && s.userId === currentUser.uid);
              const myPriorAttempts = attempts.filter(
                (att) =>
                  att.userId === currentUser.uid &&
                  (att.quizId === a.quizId ||
                    (a.docId && att.docId === a.docId && att.source === 'assignment') ||
                    (att.quizTitle && att.quizTitle.toLowerCase().includes(a.title.toLowerCase())))
              );
              const latestAttemptWithReview = myPriorAttempts.find((att) => att.facultyReview);
              const activeReview = sub?.facultyReview || latestAttemptWithReview?.facultyReview;
              const hasPlayed = Boolean(sub) || myPriorAttempts.length > 0;
              const isLoadingThis = retakeLoadingId === a.id;
              const bestAcc = myPriorAttempts.length
                ? Math.max(...myPriorAttempts.map((att) => att.accuracy || 0))
                : sub?.accuracy ?? 0;
              const nextAdaptiveDiff = decideAdaptiveDifficulty(myPriorAttempts);

              return (
                <div key={a.id} className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                  <div className="space-y-1">
                    <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
                      {a.noDeadline
                        ? `No Last Date · ${a.timeLimitMin} min · Unlimited adaptive attempts`
                        : `Due ${new Date(sub?.extendedDueAt || a.dueAt).toLocaleString()} · ${a.timeLimitMin} min · Unlimited attempts`}
                    </p>
                    <h2 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">{a.title}</h2>
                    {a.topicTitles && a.topicTitles.length > 0 && (
                      <p className="text-[11px] font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                        Topics: {a.topicTitles.join(' · ')}
                      </p>
                    )}
                    <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">{a.instructions}</p>
                  </div>

                  {sub && (
                    <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#00242b] dark:text-[#eaf1ff]">
                        Best: <strong className="font-mono">{bestAcc}%</strong> (Leaderboard) · Played:{' '}
                        <strong className="font-mono">{Math.max(1, myPriorAttempts.length)}x</strong> · Next:{' '}
                        <strong>{nextAdaptiveDiff}</strong>
                      </span>
                      <span className="font-mono font-bold text-[#006a61] dark:text-[#6bd8cb]">
                        {!a.noDeadline && a.resultsVisibleMode === 'after_due' && Date.now() < Date.parse(a.dueAt)
                          ? 'Score locked until due date'
                          : `Latest: ${sub.score}/${sub.maxScore} (${sub.accuracy}%)`}
                      </span>
                    </div>
                  )}

                  {activeReview && (
                    <div className="rounded-lg bg-[#86f2e4]/20 dark:bg-[#005049]/30 p-3 text-xs space-y-1">
                      <p className="font-semibold text-[#006a61] dark:text-[#6bd8cb] flex items-center gap-1.5">
                        <MessageSquareText className="w-3.5 h-3.5" />
                        Respected Faculty Review ({activeReview.rating}) — {activeReview.reviewerName}
                      </p>
                      <p className="text-[#0b1c30] dark:text-[#eaf1ff]">{activeReview.comment}</p>
                    </div>
                  )}

                  {quiz && (
                    <button
                      type="button"
                      disabled={isLoadingThis}
                      onClick={() => handleLaunchAdaptiveAssignment(a, quiz)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-display font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] disabled:opacity-60 transition-colors"
                    >
                      {hasPlayed && <RefreshCw className={`w-3.5 h-3.5 ${isLoadingThis ? 'animate-spin' : ''}`} />}
                      {isLoadingThis
                        ? 'Generating Adaptive New Questions...'
                        : hasPlayed
                          ? `Retake Adaptive (New Qs · Attempt #${myPriorAttempts.length + 1})`
                          : 'Start Monitored Assignment'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Staff View
  const activeAssignment = assignments.find((a) => a.id === selectedAssignmentId) || assignments[0];
  const activeSubs = activeAssignment
    ? submissions.filter((s) => s.assignmentId === activeAssignment.id)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
            Faculty Assessment Control
          </p>
          <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
            Batch Assignments &amp; Grading
          </h1>
          <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
            Schedule monitored quizzes, inspect anti-cheat violation logs, grant retries, and publish faculty reviews.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingHap}
            onClick={handleSyncHapToDb}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] border border-[#c1c8ca] dark:border-[#1c4252] text-xs font-display font-semibold hover:bg-[#e5eeff] dark:hover:bg-[#163645] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb] ${syncingHap ? 'animate-spin' : ''}`} />
            {syncingHap ? 'Syncing HAP DB...' : 'Sync 6 HAP Chapters & Quizzes to DB'}
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((s) => !s)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs sm:text-sm font-display font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] transition-colors"
          >
            <Plus className="w-4 h-4" />
            {showCreate ? 'Close Form' : 'New Assignment'}
          </button>
        </div>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Create Assignment</h2>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAssignSourceMode('quiz')}
              className={`px-3 py-1.5 rounded-lg font-display font-semibold transition-colors ${
                assignSourceMode === 'quiz'
                  ? 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26]'
                  : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'
              }`}
            >
              From Existing Quiz
            </button>
            <button
              type="button"
              onClick={() => setAssignSourceMode('doc_topic')}
              className={`px-3 py-1.5 rounded-lg font-display font-semibold transition-colors ${
                assignSourceMode === 'doc_topic'
                  ? 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26]'
                  : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'
              }`}
            >
              From Pre-Ready Doc Topics
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="as-title" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                Assignment Title
              </label>
              <input id="as-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} required className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]" />
            </div>
            {assignSourceMode === 'quiz' ? (
              <div>
                <label htmlFor="as-quiz" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                  Attach Quiz
                </label>
                <select id="as-quiz" value={quizId} onChange={(e) => setQuizId(e.target.value)} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]">
                  {quizzes.map((q) => <option key={q.id} value={q.id}>{q.title} ({q.questions.length} Qs)</option>)}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label htmlFor="as-doc" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                    Teacher Document
                  </label>
                  <select
                    id="as-doc"
                    value={selectedAssignDoc?.id || ''}
                    onChange={(e) => {
                      const nextDoc = staffDocs.find((d) => d.id === e.target.value);
                      setAssignDocId(e.target.value);
                      setAssignDocTopicIds(nextDoc?.topics[0]?.id ? [nextDoc.topics[0].id] : []);
                    }}
                    className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
                  >
                    {staffDocs.map((d) => (
                      <option key={d.id} value={d.id}>{d.title}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="as-doc-qs" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                    Questions
                  </label>
                  <input
                    id="as-doc-qs"
                    type="number"
                    min={5}
                    max={30}
                    value={assignDocQCount}
                    onChange={(e) => setAssignDocQCount(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm font-mono text-[#00242b] dark:text-[#eaf1ff]"
                  />
                </div>
              </div>
            )}
          </div>
          {assignSourceMode === 'doc_topic' && selectedAssignDoc && (
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 space-y-2">
              <p className="text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                Select Pre-Ready Topics from {selectedAssignDoc.title}:
              </p>
              <div className="flex flex-wrap gap-2">
                {selectedAssignDoc.topics.map((tp) => {
                  const checked = assignDocTopicIds.includes(tp.id);
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() =>
                        setAssignDocTopicIds((prev) =>
                          checked ? prev.filter((id) => id !== tp.id) : [...prev, tp.id]
                        )
                      }
                      className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                        checked
                          ? 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26]'
                          : 'bg-white dark:bg-[#0d212b] text-[#41484a] dark:text-[#9eb5bd]'
                      }`}
                    >
                      #{tp.order} {tp.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div>
            <label htmlFor="as-inst" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
              Instructions
            </label>
            <textarea id="as-inst" rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] p-3 text-xs text-[#00242b] dark:text-[#eaf1ff]" />
          </div>
          <div className="grid sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="as-due" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Due Date</label>
              <input id="as-due" type="datetime-local" value={dueAt} disabled={noDeadline} onChange={(e) => setDueAt(e.target.value)} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-xs text-[#00242b] dark:text-[#eaf1ff] disabled:opacity-50" />
            </div>
            <div>
              <label htmlFor="as-time" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Time Limit (min)</label>
              <input id="as-time" type="number" min={5} max={180} value={timeLimitMin} onChange={(e) => setTimeLimitMin(Number(e.target.value))} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-xs font-mono text-[#00242b] dark:text-[#eaf1ff]" />
            </div>
            <div>
              <label htmlFor="as-vis" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Results Visibility</label>
              <select id="as-vis" value={resultsMode} onChange={(e) => setResultsMode(e.target.value as 'immediate' | 'after_due')} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-xs text-[#00242b] dark:text-[#eaf1ff]">
                <option value="immediate">Immediate</option>
                <option value="after_due">After Due Date</option>
              </select>
            </div>
            <div>
              <label htmlFor="as-viol" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Max Tab Violations</label>
              <input id="as-viol" type="number" min={1} max={10} value={maxViolations} onChange={(e) => setMaxViolations(Number(e.target.value))} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-xs font-mono text-[#00242b] dark:text-[#eaf1ff]" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 text-[#00242b] dark:text-[#eaf1ff]">
              <input type="checkbox" checked={noDeadline} onChange={(e) => setNoDeadline(e.target.checked)} />
              No Last Date (Open Forever)
            </label>
            <label className="inline-flex items-center gap-2 text-[#00242b] dark:text-[#eaf1ff]">
              <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
              Shuffle questions
            </label>
            <div className="flex flex-wrap gap-2">
              {batches.map((b) => {
                const active = targetBatchIds.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      setTargetBatchIds((prev) =>
                        active ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                      )
                    }
                    className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26]'
                        : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'
                    }`}
                  >
                    {b.name}
                  </button>
                );
              })}
            </div>
          </div>
          <button type="submit" disabled={creatingFromDoc} className="px-5 py-2.5 rounded-lg bg-[#006a61] text-white text-xs font-display font-semibold hover:bg-[#005049] disabled:opacity-60 transition-colors">
            {creatingFromDoc ? 'Generating Topic Quiz & Publishing...' : 'Publish Assignment'}
          </button>
        </form>
      )}

      {/* Assignment Selector & Submissions */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-2">
          {assignments.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSelectedAssignmentId(a.id)}
              className={`w-full text-left rounded-xl p-4 transition-all shadow-[0_1px_8px_rgba(0,0,0,0.04)] ${
                activeAssignment?.id === a.id
                  ? 'bg-[#e5eeff] dark:bg-[#163645] ring-2 ring-[#006a61]'
                  : 'bg-white dark:bg-[#0d212b] hover:bg-[#eff4ff] dark:hover:bg-[#102a36]'
              }`}
            >
              <p className="font-display font-bold text-sm text-[#00242b] dark:text-[#eaf1ff]">{a.title}</p>
              {a.topicTitles && a.topicTitles.length > 0 && (
                <p className="text-[11px] text-[#006a61] dark:text-[#6bd8cb] mt-0.5 truncate">
                  Topics: {a.topicTitles.join(', ')}
                </p>
              )}
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-1">
                {a.noDeadline ? 'No Last Date' : `Due ${new Date(a.dueAt).toLocaleDateString()}`} · {submissions.filter((s) => s.assignmentId === a.id).length} submissions
              </p>
            </button>
          ))}
        </div>

        <div className="lg:col-span-8 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          {activeAssignment ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
                    {activeAssignment.title}
                  </h2>
                  {activeAssignment.topicTitles && activeAssignment.topicTitles.length > 0 && (
                    <p className="text-xs text-[#006a61] dark:text-[#6bd8cb]">
                      Document Topics: {activeAssignment.topicTitles.join(' · ')}
                    </p>
                  )}
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                    Class avg:{' '}
                    <span className="font-mono font-bold text-[#00242b] dark:text-[#eaf1ff]">
                      {activeSubs.length
                        ? `${Math.round(activeSubs.reduce((s, x) => s + x.accuracy, 0) / activeSubs.length)}%`
                        : '—'}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const csv = exportRowsToCsv(
                      ['Student', 'Score', 'Accuracy %', 'Time (s)', 'Violations', 'Tab Switches', 'Window Focus Loss', 'Fullscreen Exits', 'Copy Attempts', 'Total Activity Flags', 'Status'],
                      activeSubs.map((s) => {
                        const act = s.activitySummary || summarizeQuizActivities(s.activities || []);
                        return [
                          users.find((u) => u.uid === s.userId)?.fullName || s.userId,
                          `${s.score}/${s.maxScore}`,
                          s.accuracy,
                          s.timeTakenSec,
                          s.violations,
                          act.tabSwitches,
                          act.windowBlurs,
                          act.fullscreenExits,
                          act.copyAttempts,
                          act.totalFlaggedEvents,
                          s.status,
                        ];
                      })
                    );
                    downloadCsvFile(`assignment-${activeAssignment.id}.csv`, csv);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#e5eeff]"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#e5eeff] dark:border-[#163645] text-[#41484a] dark:text-[#9eb5bd]">
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Noticed Activity</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
                    {activeSubs.map((sub) => {
                      const stu = users.find((u) => u.uid === sub.userId);
                      const actSummary =
                        sub.activitySummary || summarizeQuizActivities(sub.activities || []);
                      const totalNotice = Math.max(sub.violations, actSummary.totalFlaggedEvents);
                      return (
                        <tr key={sub.id}>
                          <td className="py-2.5 pr-3 font-semibold text-[#00242b] dark:text-[#eaf1ff]">{stu?.fullName || sub.userId}</td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums">{sub.score}/{sub.maxScore} ({sub.accuracy}%)</td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                                totalNotice > 0
                                  ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                                  : 'bg-[#86f2e4]/40 dark:bg-[#005049]/50 text-[#005049] dark:text-[#86f2e4]'
                              }`}
                            >
                              {totalNotice} noticed
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 capitalize">
                            <span className={sub.status === 'late' ? 'text-[#db8c00] font-semibold' : 'text-[#41484a] dark:text-[#9eb5bd]'}>
                              {sub.status}
                            </span>
                          </td>
                          <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setGradingSubmission(sub);
                                setAiGradeSuggestion(null);
                                if (sub.facultyReview) {
                                  setReviewRating(sub.facultyReview.rating);
                                  setReviewComment(sub.facultyReview.comment);
                                } else {
                                  const matchingAttempt = attempts.find(
                                    (att) => att.userId === sub.userId && att.quizId === activeAssignment.quizId
                                  );
                                  if (matchingAttempt) {
                                    const studentTotal = attempts.filter((att) => att.userId === sub.userId).length;
                                    const draft = buildSuggestedFacultyReviewDraft(matchingAttempt, studentTotal);
                                    setReviewRating(draft.rating);
                                    setReviewComment(draft.comment);
                                  } else {
                                    setReviewRating(sub.accuracy >= 90 ? 'Outstanding' : sub.accuracy >= 70 ? 'Commendable' : 'Good');
                                    setReviewComment('');
                                  }
                                }
                              }}
                              className="text-[#006a61] dark:text-[#6bd8cb] hover:underline font-semibold"
                            >
                              Inspect &amp; Grade
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await updateSubmission(sub.id, {
                                  status: 'retry_granted',
                                  extendedDueAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
                                });
                                addToast('success', 'Granted retry and 48h deadline extension.');
                              }}
                              className="text-[#41484a] dark:text-[#9eb5bd] hover:underline"
                            >
                              Grant Retry (+48h)
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {gradingSubmission && (
                <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">
                      Inspection &amp; Grading — {users.find((u) => u.uid === gradingSubmission.userId)?.fullName}
                    </h3>
                    <button type="button" onClick={() => setGradingSubmission(null)} className="text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd]">
                      Close
                    </button>
                  </div>
                  {(() => {
                    const actSummary =
                      gradingSubmission.activitySummary ||
                      summarizeQuizActivities(gradingSubmission.activities || []);
                    const stageBreakdown = computeStageBreakdown(gradingSubmission.answers);
                    return (
                      <div className="grid md:grid-cols-2 gap-3 text-xs">
                        <div className="rounded-lg bg-white dark:bg-[#0d212b] p-3 space-y-1">
                          <p className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">Stage Breakdown</p>
                          <div className="grid grid-cols-3 gap-2 text-[11px]">
                            {stageBreakdown.map((sb) => (
                              <div key={sb.stage}>
                                <p className="text-[#41484a] dark:text-[#9eb5bd]">{sb.stage}</p>
                                <p className="font-mono font-bold text-[#00242b] dark:text-[#eaf1ff]">
                                  {sb.attempted > 0 ? `${sb.correct}/${sb.attempted} (${sb.accuracy}%)` : '—'}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="rounded-lg bg-white dark:bg-[#0d212b] p-3 space-y-1">
                          <p className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">Noticed Quiz Activities</p>
                          <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd]">
                            Tab switches: {actSummary.tabSwitches} · Focus loss: {actSummary.windowBlurs} · Fullscreen exits: {actSummary.fullscreenExits} · Copy: {actSummary.copyAttempts}
                          </p>
                          {gradingSubmission.activities && gradingSubmission.activities.length > 0 ? (
                            <ul className="space-y-0.5 text-[11px] text-[#db8c00] max-h-24 overflow-y-auto">
                              {gradingSubmission.activities.map((ev) => (
                                <li key={ev.id}>
                                  {new Date(ev.timestamp).toLocaleTimeString()} — {ev.label}
                                  {ev.questionIndex ? ` (Q${ev.questionIndex})` : ''}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-[11px] text-[#006a61] dark:text-[#6bd8cb]">No unusual activity noticed.</p>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  {gradingSubmission.answers.map((ans, idx) => (
                    <div key={ans.questionId} className="rounded-lg bg-white dark:bg-[#0d212b] p-3 text-xs space-y-2">
                      <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                        Q{idx + 1}{ans.stage ? ` [${ans.stage}]` : ''}: {ans.questionText || ans.topic}
                      </p>
                      <p><span className="text-[#41484a] dark:text-[#9eb5bd]">Student:</span> {ans.selectedAnswer || 'No response'}</p>
                      <p><span className="text-[#41484a] dark:text-[#9eb5bd]">Reference:</span> {ans.correctAnswer}</p>
                      {ans.type === 'Short answer' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await safeFetchJson<{
                                suggestedCorrect: boolean;
                                suggestedScoreRatio: number;
                                feedback: string;
                              }>('/api/ai/grade-short-answer', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  question: ans.questionText || '',
                                  referenceAnswer: ans.correctAnswer || '',
                                  studentAnswer: ans.selectedAnswer || '',
                                }),
                              });
                              if (!res.ok || !res.data) {
                                addToast('error', res.error || 'AI grading suggestion unavailable.');
                                return;
                              }
                              setAiGradeSuggestion(res.data);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#00242b] text-white text-[11px] font-semibold"
                          >
                            <Sparkles className="w-3 h-3" /> Suggest AI Grade
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextScore = Math.min(gradingSubmission.maxScore, gradingSubmission.score + 1);
                              const nextAcc = Math.round((nextScore / Math.max(1, gradingSubmission.maxScore)) * 100);
                              await updateSubmission(gradingSubmission.id, {
                                score: nextScore,
                                accuracy: nextAcc,
                                status: 'graded',
                              });
                              addToast('success', 'Approved +1 point and marked submission graded.');
                              setGradingSubmission(null);
                            }}
                            className="px-2.5 py-1 rounded bg-[#86f2e4] text-[#005049] text-[11px] font-semibold"
                          >
                            Approve Full Credit
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {aiGradeSuggestion && (
                    <div className="rounded-lg bg-white dark:bg-[#0d212b] p-3 text-xs">
                      <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                        AI Suggestion: {aiGradeSuggestion.suggestedCorrect ? 'Correct' : 'Partial / Incorrect'} ({Math.round(aiGradeSuggestion.suggestedScoreRatio * 100)}%)
                      </p>
                      <p className="text-[#41484a] dark:text-[#9eb5bd] mt-1">{aiGradeSuggestion.feedback}</p>
                    </div>
                  )}

                  {/* Respected Faculty Review on Assignment Submission */}
                  <div className="rounded-lg bg-white dark:bg-[#0d212b] p-3.5 space-y-2.5 text-xs">
                    <p className="font-display font-bold text-[#006a61] dark:text-[#6bd8cb] flex items-center gap-1.5">
                      <MessageSquareText className="w-3.5 h-3.5" />
                      Write Respected Faculty Review
                    </p>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="assign-fac-rating" className="block text-[11px] font-semibold mb-1">
                          Rating
                        </label>
                        <select
                          id="assign-fac-rating"
                          value={reviewRating}
                          onChange={(e) => setReviewRating(e.target.value as FacultyReviewRating)}
                          className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-1.5 text-xs"
                        >
                          {(['Outstanding', 'Commendable', 'Good', 'Satisfactory', 'Needs Attention'] as FacultyReviewRating[]).map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="assign-fac-comment" className="block text-[11px] font-semibold mb-1">
                        Faculty Review Comment
                      </label>
                      <textarea
                        id="assign-fac-comment"
                        rows={2}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Share constructive feedback on accuracy, pacing, and weak sections..."
                        className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] p-2 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!currentUser || !reviewComment.trim()) {
                          addToast('error', 'Enter a faculty review comment.');
                          return;
                        }
                        const reviewObj = {
                          reviewerUid: currentUser.uid,
                          reviewerName: currentUser.displayName || currentUser.fullName,
                          rating: reviewRating,
                          comment: reviewComment.trim(),
                          reviewedAt: new Date().toISOString(),
                        };
                        await updateSubmission(gradingSubmission.id, {
                          facultyReview: reviewObj,
                          status: 'graded',
                        });
                        const matchedAtt = attempts.find(
                          (att) =>
                            att.userId === gradingSubmission.userId &&
                            (att.quizId === activeAssignment.quizId || att.source === 'assignment')
                        );
                        if (matchedAtt) {
                          await saveAttemptFacultyReview(matchedAtt.id, reviewObj);
                        }
                        addToast('success', 'Saved Respected Faculty Review.');
                        setGradingSubmission(null);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049]"
                    >
                      Save Respected Faculty Review
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">Select an assignment to view submissions.</p>
          )}
        </div>
      </div>
    </div>
  );
};
