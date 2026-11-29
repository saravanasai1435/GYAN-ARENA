import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flag,
  HelpCircle,
  Maximize2,
  MessageSquareText,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  Assignment,
  Attempt,
  Quiz,
  QuizActivityEvent,
  QuizActivityType,
  QuizMode,
  QuizSource,
  Submission,
} from '../types';
import {
  buildAttemptPerformanceInsight,
  buildQuizFallbackSourceText,
  classifyClanTier,
  collectExcludedQuestionPrompts,
  computeAdaptiveSectionTargets,
  dedupeNonRepeatingQuestions,
} from '../utils/clanAndAdaptive';
import { computeAttemptXpGain } from '../utils/leveling';
import {
  computeStudentCurriculumProgress,
  getAccessibleStudyDocs,
  TOPIC_COMPLETION_MIN_ACCURACY,
} from '../utils/docTopics';
import {
  computeBloomBreakdown,
  computeStageBreakdown,
  computeWeakTopics,
  formatDurationCompact,
  generateWhereToImproveAdvice,
  getShuffledMatchRightOptions,
  scoreQuizAttempt,
  summarizeQuizActivities,
} from '../utils/quizScoring';
import { safeFetchJson } from '../utils/safeJson';

function formatReadableAnswer(raw: string | undefined): string {
  if (!raw || !raw.trim()) return 'Unanswered';
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, string>;
      return Object.entries(obj)
        .map(([k, v]) => `${k} -> ${v}`)
        .join(' | ');
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

interface QuizPlayerProps {
  quiz: Quiz;
  mode: QuizMode;
  source: QuizSource;
  assignment?: Assignment;
  docId?: string;
  docTitle?: string;
  topicIds?: string[];
  topicTitles?: string[];
  readingTimeSec?: number;
  attemptNumber?: number;
  onExit: () => void;
  onRetakeAdaptive?: (nextQuiz: Quiz, nextAttemptNumber: number) => void;
  onCreateAnotherTopicQuiz?: () => void;
  onGenerateWeakTopicsQuiz: (weakTopicsText: string) => void;
}

export const QuizPlayerAndResults: React.FC<QuizPlayerProps> = ({
  quiz,
  mode,
  source,
  assignment,
  docId,
  docTitle,
  topicIds,
  topicTitles,
  readingTimeSec,
  attemptNumber,
  onExit,
  onRetakeAdaptive,
  onCreateAnotherTopicQuiz,
  onGenerateWeakTopicsQuiz,
}) => {
  const {
    currentUser,
    institute,
    attempts,
    studyDocs,
    saveQuiz,
    recordAttempt,
    submitAssignment,
    addToast,
  } = useApp();
  const [retakeGenerating, setRetakeGenerating] = useState(false);

  const questions = useMemo(() => {
    if (assignment?.shuffleQuestions) {
      return [...quiz.questions].sort((a, b) => a.id.localeCompare(b.id));
    }
    return quiz.questions;
  }, [quiz.questions, assignment?.shuffleQuestions]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answersMap, setAnswersMap] = useState<Record<string, { answer: string; timeSpentSec: number }>>({});
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());
  const [showHint, setShowHint] = useState(false);

  const initialSeconds =
    mode === 'exam'
      ? assignment
        ? assignment.timeLimitMin * 60
        : quiz.params.timerMode === 'total'
          ? quiz.params.timerSeconds
          : quiz.params.timerMode === 'per_question'
            ? quiz.params.timerSeconds
            : 0
      : 0;

  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);
  const [submittedAttempt, setSubmittedAttempt] = useState<Attempt | null>(null);
  const [violations, setViolations] = useState(0);
  const [activities, setActivities] = useState<QuizActivityEvent[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [usedFullscreen, setUsedFullscreen] = useState(false);

  const questionStartRef = useRef(Date.now());
  const totalStartRef = useRef(Date.now());
  const activitiesRef = useRef<QuizActivityEvent[]>([]);
  const usedFullscreenRef = useRef(false);
  const wasFullscreenRef = useRef(Boolean(typeof document !== 'undefined' && document.fullscreenElement));
  const currentIndexRef = useRef(0);
  const lastTabSwitchMsRef = useRef(0);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  // AI Tutor
  const [tutorExplanations, setTutorExplanations] = useState<Record<string, string>>({});
  const [tutorLoadingId, setTutorLoadingId] = useState<string | null>(null);

  const currentQuestion = questions[currentIndex];

  // Timer tick & auto-submit in Exam mode
  useEffect(() => {
    if (submittedAttempt || mode !== 'exam') return;
    if (quiz.params.timerMode === 'none' && !assignment) return;

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (quiz.params.timerMode === 'per_question' && !assignment && currentIndex < questions.length - 1) {
            setCurrentIndex((i) => i + 1);
            return quiz.params.timerSeconds;
          }
          clearInterval(timer);
          handleFinishQuiz();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [submittedAttempt, mode, currentIndex]);

  // Activity monitoring across all quizzes (tab switches, focus loss, fullscreen enter/exit, copy attempts)
  useEffect(() => {
    if (submittedAttempt) return;

    const pushActivity = (type: QuizActivityType, label: string) => {
      const event: QuizActivityEvent = {
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type,
        label,
        timestamp: new Date().toISOString(),
        questionIndex: currentIndexRef.current + 1,
      };
      activitiesRef.current = [...activitiesRef.current, event];
      setActivities(activitiesRef.current);
    };

    const bumpAssignmentViolation = (reason: string) => {
      if (!assignment) return;
      setViolations((prev) => {
        const next = prev + 1;
        addToast('error', `${reason} (${next}/${assignment.maxViolations}).`);
        if (assignment.maxViolations && next >= assignment.maxViolations) {
          handleFinishQuiz(next);
        }
        return next;
      });
    };

    const onVisibility = () => {
      if (document.hidden) {
        lastTabSwitchMsRef.current = Date.now();
        pushActivity('tab_switch', 'Switched browser tab or minimized window');
        bumpAssignmentViolation('Tab switch detected');
      }
    };

    const onWindowBlur = () => {
      if (document.hidden || Date.now() - lastTabSwitchMsRef.current < 400) {
        return;
      }
      pushActivity('window_blur', 'Window focus lost during quiz');
    };

    const onFullscreenChange = () => {
      const nowFull = Boolean(document.fullscreenElement);
      setIsFullscreen(nowFull);
      if (nowFull) {
        usedFullscreenRef.current = true;
        setUsedFullscreen(true);
        wasFullscreenRef.current = true;
        pushActivity('fullscreen_enter', 'Entered fullscreen mode');
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        pushActivity('fullscreen_exit', 'Exited fullscreen mode');
        bumpAssignmentViolation('Exited fullscreen mode');
      }
    };

    const onCopy = () => {
      pushActivity('copy_attempt', 'Attempted to copy quiz text');
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('copy', onCopy);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('copy', onCopy);
    };
  }, [assignment, submittedAttempt]);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      addToast('info', 'Fullscreen is restricted in this browser frame.');
    }
  };

  const recordAnswer = (qId: string, answer: string) => {
    const elapsedSec = Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000));
    setAnswersMap((prev) => ({
      ...prev,
      [qId]: {
        answer,
        timeSpentSec: (prev[qId]?.timeSpentSec || 0) + elapsedSec,
      },
    }));
    questionStartRef.current = Date.now();
  };

  const handleFinishQuiz = async (forcedViolations?: number) => {
    if (submittedAttempt || !currentUser) return;
    const scored = scoreQuizAttempt(quiz, answersMap);
    const totalTimeSec = Math.max(1, Math.round((Date.now() - totalStartRef.current) / 1000));

    const resolvedDocId = docId || assignment?.docId || quiz.docId;
    const matchedDoc = resolvedDocId ? studyDocs.find((d) => d.id === resolvedDocId) : undefined;
    const resolvedTopicIds = topicIds || assignment?.topicIds || quiz.topicIds;
    const resolvedTopicTitles =
      topicTitles ||
      assignment?.topicTitles ||
      (matchedDoc && resolvedTopicIds
        ? matchedDoc.topics.filter((t) => resolvedTopicIds.includes(t.id)).map((t) => t.title)
        : undefined);

    const recordedActivities = [...activitiesRef.current];
    const activitySummary = summarizeQuizActivities(recordedActivities, usedFullscreenRef.current);

    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    const baseAttempt: Attempt = {
      id: `att_${Date.now()}`,
      instituteId: institute.id,
      instituteAdminUid: institute.adminUid,
      userId: currentUser.uid,
      teacherIds: currentUser.teacherIds || [],
      quizId: quiz.id,
      quizTitle: quiz.title,
      source,
      mode,
      ...(resolvedDocId ? { docId: resolvedDocId } : {}),
      ...(docTitle || matchedDoc?.title ? { docTitle: docTitle || matchedDoc?.title } : {}),
      ...(resolvedTopicIds?.length ? { topicIds: resolvedTopicIds } : {}),
      ...(resolvedTopicTitles?.length ? { topicTitles: resolvedTopicTitles } : {}),
      ...(typeof readingTimeSec === 'number' && readingTimeSec > 0 ? { readingTimeSec: Math.round(readingTimeSec) } : {}),
      ...(typeof attemptNumber === 'number' && attemptNumber >= 1 ? { attemptNumber: Math.round(attemptNumber) } : {}),
      params: quiz.params,
      score: scored.score,
      maxScore: scored.maxScore,
      accuracy: scored.accuracy,
      timeTakenSec: totalTimeSec,
      answers: scored.answers,
      activities: recordedActivities,
      activitySummary,
      createdAt: new Date().toISOString(),
    };
    const attempt: Attempt = {
      ...baseAttempt,
      xpEarned: computeAttemptXpGain(baseAttempt),
    };

    await recordAttempt(attempt);

    if (assignment) {
      const isLate = Date.now() > Date.parse(assignment.dueAt);
      const sub: Submission = {
        id: `sub_${currentUser.uid}_${assignment.id}`,
        instituteId: institute.id,
        instituteAdminUid: institute.adminUid,
        assignmentId: assignment.id,
        userId: currentUser.uid,
        teacherIds: currentUser.teacherIds || [],
        score: scored.score,
        maxScore: scored.maxScore,
        accuracy: scored.accuracy,
        timeTakenSec: totalTimeSec,
        status: isLate ? 'late' : 'submitted',
        violations: forcedViolations ?? violations,
        answers: scored.answers,
        activities: recordedActivities,
        activitySummary,
        submittedAt: new Date().toISOString(),
      };
      await submitAssignment(sub);
    }

    setSubmittedAttempt(attempt);
    addToast('success', `Quiz submitted — Accuracy ${scored.accuracy}%`);
  };

  const handleAskTutor = async (qId: string, tutorMode: 'simpler' | 'example') => {
    const q = questions.find((item) => item.id === qId);
    if (!q || !submittedAttempt) return;
    const ans = submittedAttempt.answers.find((a) => a.questionId === qId);
    setTutorLoadingId(qId);
    try {
      const res = await safeFetchJson<{ explanation?: string; error?: string }>('/api/ai/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q.question,
          userAnswer: ans?.selectedAnswer || '',
          correctAnswer: q.correctAnswer,
          subject: q.subject,
          chapter: q.chapter,
          mode: tutorMode,
        }),
      });
      setTutorExplanations((prev) => ({
        ...prev,
        [qId]: res.data?.explanation || res.error || 'No explanation available.',
      }));
    } catch {
      addToast('error', 'Could not reach AI tutor.');
    } finally {
      setTutorLoadingId(null);
    }
  };

  const handleRetakeAdaptiveQuiz = async () => {
    if (!currentUser || !submittedAttempt || !onRetakeAdaptive) return;
    setRetakeGenerating(true);
    try {
      const liveAttempt =
        attempts.find((a) => a.id === submittedAttempt.id) || submittedAttempt;
      const myAllAttempts = attempts.some((a) => a.id === liveAttempt.id)
        ? attempts.filter((a) => a.userId === currentUser.uid)
        : [liveAttempt, ...attempts.filter((a) => a.userId === currentUser.uid)];

      const resolvedDocId = docId || assignment?.docId || quiz.docId;
      const resolvedTopicIds = topicIds || assignment?.topicIds || quiz.topicIds;
      const resolvedTopicTitles = topicTitles || assignment?.topicTitles;

      const matchingPrior = myAllAttempts.filter(
        (a) =>
          a.id === liveAttempt.id ||
          a.quizId === quiz.id ||
          (resolvedDocId && a.docId === resolvedDocId) ||
          (resolvedTopicIds?.length &&
            a.topicIds?.some((id) => resolvedTopicIds.includes(id)))
      );

      const excludeQuestions = collectExcludedQuestionPrompts(matchingPrior, {
        quizId: quiz.id,
        docId: resolvedDocId,
        topicIds: resolvedTopicIds,
        topicTitles: resolvedTopicTitles,
        extraQuestions: quiz.questions,
      });
      const adaptiveTargets = computeAdaptiveSectionTargets(
        [liveAttempt, ...matchingPrior],
        quiz.questions.length
      );
      const sourceText = buildQuizFallbackSourceText(quiz, studyDocs);
      const nextAttemptNo = Math.max(
        matchingPrior.length + 1,
        (attemptNumber || 1) + 1
      );

      const res = await safeFetchJson<{ questions?: Quiz['questions']; error?: string }>(
        '/api/ai/generate-quiz',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: currentUser.uid,
            isAssignedTopicQuiz: true,
            params: {
              ...quiz.params,
              numQuestions: quiz.questions.length,
            },
            sourceText,
            excludeQuestions,
            adaptiveTargets,
            attemptNumber: nextAttemptNo,
          }),
        }
      );

      if (!res.ok || !res.data?.questions?.length) {
        addToast('error', res.error || 'Could not generate adaptive retake quiz.');
        setRetakeGenerating(false);
        return;
      }

      const freshQuestions = dedupeNonRepeatingQuestions(
        res.data.questions,
        excludeQuestions
      );
      const nextQuiz: Quiz = {
        ...quiz,
        id: `quiz_adapt_${Date.now()}`,
        title: `${quiz.title.replace(/\s*\(Adaptive Attempt #\d+\)$/i, '')} (Adaptive Attempt #${nextAttemptNo})`,
        questions: freshQuestions,
        createdAt: new Date().toISOString(),
      };
      await saveQuiz(nextQuiz);
      addToast(
        'success',
        `Loaded ${freshQuestions.length} fresh adaptive questions (Attempt #${nextAttemptNo}).`
      );
      setRetakeGenerating(false);
      onRetakeAdaptive(nextQuiz, nextAttemptNo);
    } catch (err) {
      addToast(
        'error',
        err instanceof Error ? err.message : 'Network error loading adaptive retake.'
      );
      setRetakeGenerating(false);
    }
  };

  if (submittedAttempt) {
    const liveAttempt = attempts.find((a) => a.id === submittedAttempt.id) || submittedAttempt;
    const weakTopics = computeWeakTopics(liveAttempt.answers, 70);
    const stageBreakdown = computeStageBreakdown(liveAttempt.answers);
    const bloomBreakdown = computeBloomBreakdown(liveAttempt.answers);
    const improveAdvice = generateWhereToImproveAdvice(liveAttempt.answers);

    const accessibleDocs = currentUser
      ? getAccessibleStudyDocs(studyDocs, currentUser.role, currentUser.batchIds || [])
      : [];
    const mergedAttempts = attempts.some((a) => a.id === liveAttempt.id)
      ? attempts
      : [liveAttempt, ...attempts];
    const myMergedAttempts = currentUser
      ? mergedAttempts.filter((a) => a.userId === currentUser.uid)
      : [];
    const myAvgAcc = myMergedAttempts.length
      ? Math.round(
          myMergedAttempts.reduce((s, a) => s + (a.accuracy || 0), 0) /
            myMergedAttempts.length
        )
      : liveAttempt.accuracy;
    const myClanTier = classifyClanTier(myAvgAcc);
    const attemptInsight = buildAttemptPerformanceInsight(
      liveAttempt,
      myMergedAttempts.length,
      myClanTier
    );

    const curriculumProgress = currentUser
      ? computeStudentCurriculumProgress(accessibleDocs, mergedAttempts, currentUser.uid)
      : null;

    const evaluatedTopicIds = new Set(liveAttempt.topicIds || topicIds || []);
    const evaluatedTopicItems = curriculumProgress
      ? curriculumProgress.perTopic.filter((pt) => evaluatedTopicIds.has(pt.topic.id))
      : [];
    const primaryTopicItem = evaluatedTopicItems[0] || null;
    const topicPassed = liveAttempt.accuracy >= TOPIC_COMPLETION_MIN_ACCURACY;

    const activitySummary =
      liveAttempt.activitySummary ||
      summarizeQuizActivities(liveAttempt.activities || activities, usedFullscreen);
    const recordedEvents = liveAttempt.activities || activities;
    const hideAnswersUntilDue =
      assignment &&
      assignment.resultsVisibleMode === 'after_due' &&
      Date.now() < Date.parse(assignment.dueAt);

    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-blue-800 dark:text-blue-400">
              {quiz.params.subject} · {quiz.params.chapter} · {mode.toUpperCase()} MODE
              {liveAttempt.attemptNumber ? ` · ATTEMPT #${liveAttempt.attemptNumber}` : ''}
            </p>
            <h1 className="font-display text-2xl font-bold mt-0.5">{quiz.title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onRetakeAdaptive && (
              <button
                type="button"
                disabled={retakeGenerating}
                onClick={handleRetakeAdaptiveQuiz}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retakeGenerating ? 'animate-spin' : ''}`} />
                {retakeGenerating
                  ? 'Building Adaptive Set...'
                  : 'Retake Adaptive Quiz (New Questions)'}
              </button>
            )}
            {(source === 'doc_topic' || docId || quiz.docId) && onCreateAnotherTopicQuiz && (
              <button
                type="button"
                onClick={onCreateAnotherTopicQuiz}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-blue-800 text-blue-800 dark:text-blue-400 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/30"
              >
                <Sparkles className="w-4 h-4" />
                Back to Topics
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
            >
              Back to Workspace
            </button>
          </div>
        </div>

        {/* Score Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Accuracy & Score</p>
            <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{submittedAttempt.accuracy}%</p>
            <p className="font-mono text-[11px] text-slate-500 mt-1 tabular-nums">
              {submittedAttempt.score} / {submittedAttempt.maxScore} ·{' '}
              <span className="text-emerald-700 dark:text-emerald-400">
                +{computeAttemptXpGain(submittedAttempt)} XP
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Time Taken to Answer</p>
            <p className="font-mono text-2xl font-bold mt-1 tabular-nums">
              {formatDurationCompact(submittedAttempt.timeTakenSec)}
            </p>
            <p className="font-mono text-[11px] text-slate-500 mt-1 tabular-nums">
              Avg {Math.round(submittedAttempt.timeTakenSec / Math.max(1, questions.length))}s / question
              {submittedAttempt.readingTimeSec
                ? ` · Read ${formatDurationCompact(submittedAttempt.readingTimeSec)}`
                : ''}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Curriculum Standing</p>
            <p className="font-mono text-2xl font-bold mt-1 tabular-nums">
              {curriculumProgress && curriculumProgress.totalTopics > 0
                ? `${curriculumProgress.completedTopics} / ${curriculumProgress.totalTopics}`
                : `${questions.length - weakTopics.length} / ${questions.length}`}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {curriculumProgress && curriculumProgress.totalTopics > 0
                ? `Topics completed (${curriculumProgress.completionPercent}%)`
                : 'Sections cleared'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Attempts to Complete</p>
            <p className="font-mono text-2xl font-bold mt-1 tabular-nums">
              {primaryTopicItem
                ? primaryTopicItem.attemptsToComplete !== null
                  ? `${primaryTopicItem.attemptsToComplete}`
                  : `${primaryTopicItem.attemptsCount}`
                : `${submittedAttempt.attemptNumber || 1}`}
            </p>
            <p className="text-[11px] mt-1">
              {primaryTopicItem ? (
                primaryTopicItem.completed ? (
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Completed in {primaryTopicItem.attemptsToComplete} attempt(s)
                  </span>
                ) : (
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    Need {TOPIC_COMPLETION_MIN_ACCURACY}%+ to complete
                  </span>
                )
              ) : (
                <span className="text-slate-500">
                  {topicPassed ? 'Passing evaluation' : 'Retry recommended'}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Topic Completion & Where to Improve Card */}
        <div
          className={`rounded-xl border p-6 space-y-4 ${
            topicPassed
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/15'
              : 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/15'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold">
                Topic Evaluation Standing & Where to Improve
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {topicPassed
                  ? `Topic marked Completed (${submittedAttempt.accuracy}% achieved; ${TOPIC_COMPLETION_MIN_ACCURACY}%+ required). Completed topics now appear green in your Topic Library.`
                  : `Score ${submittedAttempt.accuracy}% is below the ${TOPIC_COMPLETION_MIN_ACCURACY}% completion threshold — topic remains uncompleted. Review below and re-attempt with fresh questions.`}
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-lg text-xs font-semibold shrink-0 ${
                topicPassed
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
              }`}
            >
              {topicPassed ? 'Completed' : 'Uncompleted — Needs Retry'}
            </span>
          </div>

          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
            {improveAdvice.suggestions.map((tip, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono font-bold text-blue-800 dark:text-blue-400">•</span>
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Respected Faculty Review & Adaptive Difficulty Card */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <MessageSquareText className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                Respected Faculty Review & Adaptive Progression ({myMergedAttempts.length} Played · {myClanTier} Clan)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Next retake never repeats questions: missed areas stay at their current difficulty, while correctly answered sections step up in difficulty.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold ${
                liveAttempt.facultyReview
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-blue-100 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200'
              }`}
            >
              {liveAttempt.facultyReview
                ? `Faculty Rating: ${liveAttempt.facultyReview.rating}`
                : `Baseline Rating: ${attemptInsight.suggestedRating}`}
            </span>
          </div>

          {liveAttempt.facultyReview ? (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/15 p-3.5 text-xs space-y-1">
              <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                Reviewed by {liveAttempt.facultyReview.reviewerName} on{' '}
                {new Date(liveAttempt.facultyReview.reviewedAt).toLocaleDateString()}
              </p>
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                {liveAttempt.facultyReview.comment}
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-100">
                Preliminary Performance Insight (Pending Faculty Signature)
              </p>
              <p>{attemptInsight.summaryLine}</p>
              <p>{attemptInsight.guidanceLine}</p>
            </div>
          )}
        </div>

        {/* Bloom's Taxonomy Evaluation Breakdown */}
        {bloomBreakdown.some((b) => b.attempted > 0) && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold">
                Bloom&apos;s Taxonomy Understanding Breakdown
              </h2>
              <p className="text-xs text-slate-500">
                Measures recall, conceptual understanding, application, analysis, and evaluation skills.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {bloomBreakdown.map((bb) => (
                <div
                  key={bb.bloomLevel}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {bb.bloomLevel}
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        bb.attempted === 0
                          ? 'text-slate-400'
                          : bb.accuracy >= 70
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {bb.attempted > 0 ? `${bb.accuracy}%` : '—'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${bb.attempted > 0 ? bb.accuracy : 0}%` }}
                      className={`h-full ${
                        bb.accuracy >= 70 ? 'bg-emerald-600' : 'bg-amber-500'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {bb.correct} / {bb.attempted} correct
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Progressive Stage Performance */}
        {stageBreakdown.some((s) => s.attempted > 0) && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold">Progressive Stage Performance</h2>
              <p className="text-xs text-slate-500">
                Breakdown across Understanding, Applicative reasoning, and Hard Capability check questions.
              </p>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              {stageBreakdown.map((sb) => (
                <div
                  key={sb.stage}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950 p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{sb.stage}</span>
                    <span className="font-mono font-bold tabular-nums">
                      {sb.attempted > 0 ? `${sb.accuracy}%` : '—'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {sb.correct} / {sb.attempted} correct
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Noticed Activities Report */}
        <div
          className={`rounded-xl border p-6 space-y-4 ${
            activitySummary.totalFlaggedEvents > 0
              ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/15'
              : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/30 dark:bg-emerald-950/15'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {activitySummary.totalFlaggedEvents > 0 ? (
                <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              )}
              <div>
                <h2 className="font-display text-base font-semibold">
                  Noticed Activities During Quiz
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  This activity log is shared with your teacher and institute along with your score.
                </p>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold ${
                activitySummary.totalFlaggedEvents > 0
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              {activitySummary.totalFlaggedEvents > 0
                ? `${activitySummary.totalFlaggedEvents} event(s) noticed`
                : 'No unusual activity noticed'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Tab Switches</p>
              <p className="font-mono text-lg font-bold mt-0.5 tabular-nums">{activitySummary.tabSwitches}</p>
            </div>
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Window Focus Loss</p>
              <p className="font-mono text-lg font-bold mt-0.5 tabular-nums">{activitySummary.windowBlurs}</p>
            </div>
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Fullscreen Exits</p>
              <p className="font-mono text-lg font-bold mt-0.5 tabular-nums">{activitySummary.fullscreenExits}</p>
            </div>
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Copy Attempts</p>
              <p className="font-mono text-lg font-bold mt-0.5 tabular-nums">{activitySummary.copyAttempts}</p>
            </div>
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
              <p className="text-slate-500">Fullscreen Used</p>
              <p className="font-mono text-lg font-bold mt-0.5">{activitySummary.usedFullscreen ? 'Yes' : 'No'}</p>
            </div>
          </div>

          {recordedEvents.length > 0 && (
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Activity Timeline</p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto text-xs">
                {recordedEvents.map((ev) => (
                  <div key={ev.id} className="py-1.5 flex items-center justify-between gap-3">
                    <span className="text-slate-800 dark:text-slate-200">
                      {ev.label}
                      {ev.questionIndex ? ` (Q${ev.questionIndex})` : ''}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Weak Topics Breakdown */}
        {weakTopics.length > 0 && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold">Weak Topics Breakdown</h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {weakTopics.map((wt) => `${wt.topic} (${wt.accuracy}%)`).join(' · ')}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onGenerateWeakTopicsQuiz(
                  `Focus strictly on strengthening these weak topics in ${quiz.params.subject}: ${weakTopics
                    .map((w) => `${w.chapter} - ${w.topic}`)
                    .join(', ')}.`
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              Generate a new quiz on my weak topics
            </button>
          </div>
        )}

        {/* Per-Question Review */}
        {hideAnswersUntilDue ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-600 dark:text-slate-400">
            Your submission has been recorded. Detailed answers and explanations will unlock after the due date ({new Date(assignment!.dueAt).toLocaleString()}).
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-semibold">Per-Question Review & AI Tutor</h2>
            {questions.map((q, idx) => {
              const ans = submittedAttempt.answers.find((a) => a.questionId === q.id);
              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500">
                        Q{idx + 1}{q.stage ? ` · ${q.stage}` : ''} · {q.subject} · {q.chapter} · {q.difficulty} · {q.bloomLevel}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{q.question}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {ans?.correct ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4" /> Correct
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-400">
                          <XCircle className="w-4 h-4" /> Incorrect
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
                      <span className="text-slate-500">Your Answer: </span>
                      <span className="font-medium">{formatReadableAnswer(ans?.selectedAnswer)}</span>
                    </div>
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
                      <span className="text-slate-500">Correct Answer: </span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatReadableAnswer(q.correctAnswer)}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <span className="font-semibold">Explanation:</span> {q.explanation}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={tutorLoadingId === q.id}
                      onClick={() => handleAskTutor(q.id, 'simpler')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <HelpCircle className="w-3.5 h-3.5 text-blue-700" />
                      {tutorLoadingId === q.id ? 'Thinking...' : 'Explain this to me'}
                    </button>
                    <button
                      type="button"
                      disabled={tutorLoadingId === q.id}
                      onClick={() => handleAskTutor(q.id, 'example')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Give an example
                    </button>
                  </div>

                  {tutorExplanations[q.id] && (
                    <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 p-3 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                      <span className="font-semibold text-blue-800 dark:text-blue-400">AI Tutor: </span>
                      {tutorExplanations[q.id]}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

      </div>
    );
  }

  // --- Active Quiz Taking UI ---
  const currentEntry = answersMap[currentQuestion.id]?.answer || '';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {quiz.title} · {mode === 'exam' ? 'Exam Mode' : 'Practice Mode'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Question {currentIndex + 1} of {questions.length} · {currentQuestion.subject} / {currentQuestion.chapter}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300">
            Activity monitored{activities.length > 0 ? ` (${activities.length})` : ''}
          </span>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
          {assignment && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              Focus switches: {violations}/{assignment.maxViolations}
            </span>
          )}
          {mode === 'exam' && secondsLeft > 0 && (
            <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums">
              <Clock className="w-4 h-4 text-blue-700" />
              {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
            </span>
          )}
          <button
            type="button"
            onClick={() => handleFinishQuiz()}
            className="px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
          >
            Submit Quiz
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div
          style={{ width: `${Math.round(((currentIndex + 1) / questions.length) * 100)}%` }}
          className="h-full bg-blue-800 transition-all"
        />
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Question Card */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {currentQuestion.stage && (
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                    currentQuestion.stage === 'Understanding'
                      ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200'
                      : currentQuestion.stage === 'Applicative'
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                        : 'bg-red-100 dark:bg-red-950/60 text-red-900 dark:text-red-200'
                  }`}
                >
                  {currentQuestion.stage} Stage
                </span>
              )}
              <span className="text-xs text-slate-500">
                {currentQuestion.type} · {currentQuestion.difficulty} · {currentQuestion.bloomLevel}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                setFlaggedIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(currentQuestion.id)) next.delete(currentQuestion.id);
                  else next.add(currentQuestion.id);
                  return next;
                })
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border ${
                flaggedIds.has(currentQuestion.id)
                  ? 'border-amber-500 text-amber-700 bg-amber-50 dark:bg-amber-950/30'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              {flaggedIds.has(currentQuestion.id) ? 'Flagged' : 'Flag for review'}
            </button>
          </div>

          <h2 className="font-display text-lg font-semibold leading-snug text-slate-900 dark:text-slate-100">
            {currentQuestion.question}
          </h2>

          {/* Answer Input by Question Type */}
          {(currentQuestion.type === 'MCQ' || currentQuestion.type === 'True/False') && (
            <div className="space-y-2.5">
              {(currentQuestion.options.length ? currentQuestion.options : ['True', 'False']).map((opt) => {
                const selected = currentEntry === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => recordAnswer(currentQuestion.id, opt)}
                    className={`w-full text-left px-4 py-3 rounded-xl border text-sm transition-colors ${
                      selected
                        ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40 font-medium text-blue-950 dark:text-blue-100'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          )}

          {(currentQuestion.type === 'Fill in the blank' || currentQuestion.type === 'Short answer') && (
            <div className="space-y-3">
              <textarea
                rows={currentQuestion.type === 'Short answer' ? 4 : 2}
                value={currentEntry}
                onChange={(e) => recordAnswer(currentQuestion.id, e.target.value)}
                placeholder={
                  currentQuestion.type === 'Short answer'
                    ? 'Write a concise academic response...'
                    : 'Type the missing term...'
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm"
              />
            </div>
          )}

          {currentQuestion.type === 'Integers' && (
            <div className="space-y-2">
              <label htmlFor="integer-answer-input" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Numerical Integer Answer
              </label>
              <input
                id="integer-answer-input"
                type="text"
                inputMode="numeric"
                value={currentEntry}
                onChange={(e) => recordAnswer(currentQuestion.id, e.target.value)}
                placeholder="Enter an exact integer (e.g. 42 or -5)"
                className="w-full max-w-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono"
              />
            </div>
          )}

          {currentQuestion.type === 'Match the following' && currentQuestion.matchPairs && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Match each item on the left with its corresponding option on the right:
              </p>
              {currentQuestion.matchPairs.map((pair) => {
                const parsed: Record<string, string> = (() => {
                  try {
                    return JSON.parse(currentEntry || '{}');
                  } catch {
                    return {};
                  }
                })();
                const rights = getShuffledMatchRightOptions(
                  currentQuestion.id,
                  currentQuestion.matchPairs!
                );
                return (
                  <div key={pair.left} className="grid sm:grid-cols-2 gap-3 items-center">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs font-medium bg-slate-50/70 dark:bg-slate-950">
                      {pair.left}
                    </div>
                    <select
                      aria-label={`Match for ${pair.left}`}
                      value={parsed[pair.left] || ''}
                      onChange={(e) => {
                        const next = { ...parsed, [pair.left]: e.target.value };
                        recordAnswer(currentQuestion.id, JSON.stringify(next));
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                    >
                      <option value="">Select match...</option>
                      {rights.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          )}

          {mode === 'practice' && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setShowHint((h) => !h)}
                className="text-xs font-medium text-blue-800 dark:text-blue-400 hover:underline"
              >
                {showHint ? 'Hide Hint' : 'Show Topic Hint'}
              </button>
              {showHint && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Focus on {currentQuestion.topic} ({currentQuestion.bloomLevel} level).
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => {
                setCurrentIndex((i) => i - 1);
                setShowHint(false);
                questionStartRef.current = Date.now();
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium disabled:opacity-40"
            >
              Previous
            </button>
            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => {
                  setCurrentIndex((i) => i + 1);
                  setShowHint(false);
                  questionStartRef.current = Date.now();
                }}
                className="px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
              >
                Next Question
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleFinishQuiz()}
                className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
              >
                Finish & View Results
              </button>
            )}
          </div>
        </div>

        {/* Question Palette */}
        <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 h-fit">
          <h3 className="font-display text-sm font-semibold">Question Palette</h3>
          <div className="grid grid-cols-5 gap-2">
            {questions.map((q, idx) => {
              const answered = Boolean(answersMap[q.id]?.answer?.trim());
              const flagged = flaggedIds.has(q.id);
              const active = idx === currentIndex;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setCurrentIndex(idx);
                    setShowHint(false);
                  }}
                  className={`h-9 rounded-lg border text-xs font-mono font-semibold transition-colors ${
                    active
                      ? 'border-blue-800 ring-2 ring-blue-700/30 bg-blue-800 text-white'
                      : flagged
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                        : answered
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div className="text-[11px] text-slate-500 space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
            <p>Answered: {Object.values(answersMap).filter((a) => a.answer.trim()).length} / {questions.length}</p>
            <p>Flagged: {flaggedIds.size}</p>
          </div>
        </aside>
      </div>
    </div>
  );
};
