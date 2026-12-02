import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Flag,
  HelpCircle,
  Maximize2,
  MessageSquareText,
  Minimize2,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Timer,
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
import {
  computeAttemptXpGain,
} from '../utils/leveling';
import {
  buildAdaptiveHapRetakeQuestions,
  decideAdaptiveDifficulty,
} from '../utils/hapAdaptiveFallback';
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

type ConfidenceLevel = 'guess' | 'moderate' | 'high';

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
  const [confidenceMap, setConfidenceMap] = useState<Record<string, ConfidenceLevel>>({});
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
  const [elapsedPracticeSec, setElapsedPracticeSec] = useState(0);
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

  // Timer tick & auto-submit in Exam mode (or elapsed ticker in Practice mode)
  useEffect(() => {
    if (submittedAttempt) return;
    if (mode !== 'exam' || (quiz.params.timerMode === 'none' && !assignment)) {
      const practiceTimer = setInterval(() => {
        setElapsedPracticeSec((s) => s + 1);
      }, 1000);
      return () => clearInterval(practiceTimer);
    }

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
      const isLate = assignment.noDeadline ? false : Date.now() > Date.parse(assignment.dueAt);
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
      const recommendedDifficulty = decideAdaptiveDifficulty([liveAttempt, ...matchingPrior]);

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
              difficulty: recommendedDifficulty,
              numQuestions: quiz.questions.length,
            },
            sourceText,
            excludeQuestions,
            adaptiveTargets,
            attemptNumber: nextAttemptNo,
          }),
        }
      );

      let freshQuestions =
        res.ok && res.data?.questions?.length
          ? dedupeNonRepeatingQuestions(res.data.questions, excludeQuestions)
          : [];

      if (freshQuestions.length < Math.min(4, quiz.questions.length)) {
        const curatedFallback = buildAdaptiveHapRetakeQuestions({
          quiz,
          docId: resolvedDocId,
          topicIds: resolvedTopicIds,
          topicTitles: resolvedTopicTitles,
          subject: quiz.params.subject,
          chapter: quiz.params.chapter,
          previousAttempts: [liveAttempt, ...matchingPrior],
          desiredCount: quiz.questions.length,
          preferredDifficulty: recommendedDifficulty,
        });
        if (curatedFallback.questions.length > 0) {
          freshQuestions = curatedFallback.questions;
        }
      }

      if (freshQuestions.length === 0) {
        addToast('error', res.error || 'Could not generate adaptive retake quiz.');
        setRetakeGenerating(false);
        return;
      }

      const nextQuiz: Quiz = {
        ...quiz,
        id: `quiz_adapt_${Date.now()}`,
        title: `${quiz.title.replace(/\s*\(Adaptive Attempt #\d+\)$/i, '')} (Adaptive Attempt #${nextAttemptNo})`,
        params: {
          ...quiz.params,
          difficulty: recommendedDifficulty,
          numQuestions: freshQuestions.length,
        },
        questions: freshQuestions,
        createdAt: new Date().toISOString(),
      };
      await saveQuiz(nextQuiz);
      addToast(
        'success',
        `Loaded ${freshQuestions.length} fresh ${recommendedDifficulty} Bloom questions (Attempt #${nextAttemptNo}).`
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
      !assignment.noDeadline &&
      assignment.resultsVisibleMode === 'after_due' &&
      Date.now() < Date.parse(assignment.dueAt);

    return (
      <div className="space-y-6">
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 sm:p-6 shadow-[0_1px_8px_rgba(0,0,0,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
              {quiz.params.subject} · {quiz.params.chapter} · {mode.toUpperCase()} MODE
              {liveAttempt.attemptNumber ? ` · ATTEMPT #${liveAttempt.attemptNumber}` : ''}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5">{quiz.title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onRetakeAdaptive && (
              <button
                type="button"
                disabled={retakeGenerating}
                onClick={handleRetakeAdaptiveQuiz}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049] disabled:opacity-60 transition-colors"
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
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#e5eeff] dark:hover:bg-[#163645] transition-colors"
              >
                <Sparkles className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" />
                Back to Topics
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] transition-colors"
            >
              Back to Workspace
            </button>
          </div>
        </div>

        {/* Score Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
              Accuracy & Score
            </p>
            <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
              {submittedAttempt.accuracy}%
            </p>
            <p className="font-mono text-[11px] text-[#41484a] dark:text-[#9eb5bd] mt-1 tabular-nums">
              {submittedAttempt.score} / {submittedAttempt.maxScore} ·{' '}
              <span className="font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                +{computeAttemptXpGain(submittedAttempt)} XP
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
              Time Taken to Answer
            </p>
            <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
              {formatDurationCompact(submittedAttempt.timeTakenSec)}
            </p>
            <p className="font-mono text-[11px] text-[#41484a] dark:text-[#9eb5bd] mt-1 tabular-nums">
              Avg {Math.round(submittedAttempt.timeTakenSec / Math.max(1, questions.length))}s / question
              {submittedAttempt.readingTimeSec
                ? ` · Read ${formatDurationCompact(submittedAttempt.readingTimeSec)}`
                : ''}
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
              Curriculum Standing
            </p>
            <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
              {curriculumProgress && curriculumProgress.totalTopics > 0
                ? `${curriculumProgress.completedTopics} / ${curriculumProgress.totalTopics}`
                : `${questions.length - weakTopics.length} / ${questions.length}`}
            </p>
            <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] mt-1">
              {curriculumProgress && curriculumProgress.totalTopics > 0
                ? `Topics completed (${curriculumProgress.completionPercent}%)`
                : 'Sections cleared'}
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
              Attempts to Complete
            </p>
            <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
              {primaryTopicItem
                ? primaryTopicItem.attemptsToComplete !== null
                  ? `${primaryTopicItem.attemptsToComplete}`
                  : `${primaryTopicItem.attemptsCount}`
                : `${submittedAttempt.attemptNumber || 1}`}
            </p>
            <p className="text-[11px] mt-1">
              {primaryTopicItem ? (
                primaryTopicItem.completed ? (
                  <span className="font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                    Completed in {primaryTopicItem.attemptsToComplete} attempt(s)
                  </span>
                ) : (
                  <span className="font-semibold text-[#db8c00] dark:text-[#ffb95f]">
                    Need {TOPIC_COMPLETION_MIN_ACCURACY}%+ to complete
                  </span>
                )
              ) : (
                <span className="text-[#41484a] dark:text-[#9eb5bd]">
                  {topicPassed ? 'Passing evaluation' : 'Retry recommended'}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Topic Completion & Where to Improve Card */}
        <div
          className={`rounded-xl p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)] ${
            topicPassed
              ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/60'
              : 'bg-[#ffddb8]/35 dark:bg-[#4d2e00]/30 border border-[#db8c00]/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                Topic Evaluation Standing & Where to Improve
              </h2>
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-0.5">
                {topicPassed
                  ? `Topic marked Completed (${submittedAttempt.accuracy}% achieved; ${TOPIC_COMPLETION_MIN_ACCURACY}%+ required). Completed topics now appear green in your Topic Library.`
                  : `Score ${submittedAttempt.accuracy}% is below the ${TOPIC_COMPLETION_MIN_ACCURACY}% completion threshold — topic remains uncompleted. Review below and re-attempt with fresh questions.`}
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-lg text-xs font-semibold shrink-0 inline-flex items-center gap-1.5 ${
                topicPassed
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#db8c00] text-white'
              }`}
            >
              {topicPassed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
              {topicPassed ? 'Completed' : 'Uncompleted — Needs Retry'}
            </span>
          </div>

          <ul className="space-y-1.5 text-xs text-[#0b1c30] dark:text-[#eaf1ff]">
            {improveAdvice.suggestions.map((tip, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono font-bold text-[#006a61] dark:text-[#6bd8cb]">•</span>
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Respected Faculty Review & Adaptive Difficulty Card */}
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff] flex items-center gap-2">
                <MessageSquareText className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" />
                Respected Faculty Review & Adaptive Progression ({myMergedAttempts.length} Played · {myClanTier} Clan)
              </h2>
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-0.5">
                Next retake never repeats questions: missed areas stay at their current difficulty, while correctly answered sections step up in difficulty.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                liveAttempt.facultyReview
                  ? 'bg-[#86f2e4] dark:bg-[#005049] text-[#005049] dark:text-[#86f2e4]'
                  : 'bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff]'
              }`}
            >
              {liveAttempt.facultyReview
                ? `Faculty Rating: ${liveAttempt.facultyReview.rating}`
                : `Baseline Rating: ${attemptInsight.suggestedRating}`}
            </span>
          </div>

          {liveAttempt.facultyReview ? (
            <div className="rounded-lg bg-[#86f2e4]/20 dark:bg-[#005049]/30 p-3.5 text-xs space-y-1">
              <p className="font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                Reviewed by {liveAttempt.facultyReview.reviewerName} on{' '}
                {new Date(liveAttempt.facultyReview.reviewedAt).toLocaleDateString()}
              </p>
              <p className="text-[#0b1c30] dark:text-[#eaf1ff] leading-relaxed">
                {liveAttempt.facultyReview.comment}
              </p>
            </div>
          ) : (
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3.5 text-xs text-[#41484a] dark:text-[#9eb5bd] space-y-1">
              <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                Preliminary Performance Insight (Pending Faculty Signature)
              </p>
              <p>{attemptInsight.summaryLine}</p>
              <p>{attemptInsight.guidanceLine}</p>
            </div>
          )}
        </div>

        {/* Bloom's Taxonomy Evaluation Breakdown */}
        {bloomBreakdown.some((b) => b.attempted > 0) && (
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <div>
              <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                Bloom&apos;s Taxonomy Understanding Breakdown
              </h2>
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                Measures recall, conceptual understanding, application, analysis, and evaluation skills.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {bloomBreakdown.map((bb) => (
                <div
                  key={bb.bloomLevel}
                  className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-display font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                      {bb.bloomLevel}
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        bb.attempted === 0
                          ? 'text-[#71787a]'
                          : bb.accuracy >= 70
                            ? 'text-[#006a61] dark:text-[#6bd8cb]'
                            : 'text-[#db8c00] dark:text-[#ffb95f]'
                      }`}
                    >
                      {bb.attempted > 0 ? `${bb.accuracy}%` : '—'}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#dce9ff] dark:bg-[#1c4252] overflow-hidden">
                    <div
                      style={{ width: `${bb.attempted > 0 ? bb.accuracy : 0}%` }}
                      className={`h-full rounded-full ${
                        bb.accuracy >= 70 ? 'bg-[#006a61] dark:bg-[#6bd8cb]' : 'bg-[#db8c00]'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-[#41484a] dark:text-[#9eb5bd] tabular-nums">
                    {bb.correct} / {bb.attempted} correct
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Progressive Stage Performance */}
        {stageBreakdown.some((s) => s.attempted > 0) && (
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <div>
              <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                Progressive Stage Performance
              </h2>
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                Breakdown across Understanding, Applicative reasoning, and Hard Capability check questions.
              </p>
            </div>
            <div className="grid sm:grid-cols-3 gap-4">
              {stageBreakdown.map((sb) => (
                <div
                  key={sb.stage}
                  className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-display font-semibold text-[#00242b] dark:text-[#eaf1ff]">{sb.stage}</span>
                    <span className="font-mono font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">
                      {sb.attempted > 0 ? `${sb.accuracy}%` : '—'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] font-mono tabular-nums">
                    {sb.correct} / {sb.attempted} correct
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Noticed Activities Report */}
        <div
          className={`rounded-xl p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)] ${
            activitySummary.totalFlaggedEvents > 0
              ? 'bg-[#ffddb8]/35 dark:bg-[#4d2e00]/30'
              : 'bg-white dark:bg-[#0d212b]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {activitySummary.totalFlaggedEvents > 0 ? (
                <ShieldAlert className="w-5 h-5 text-[#db8c00] dark:text-[#ffb95f] shrink-0" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-[#006a61] dark:text-[#6bd8cb] shrink-0" />
              )}
              <div>
                <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Noticed Activities During Quiz
                </h2>
                <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                  This activity log is shared with your teacher and institute along with your score.
                </p>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                activitySummary.totalFlaggedEvents > 0
                  ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                  : 'bg-[#86f2e4] dark:bg-[#005049] text-[#005049] dark:text-[#86f2e4]'
              }`}
            >
              {activitySummary.totalFlaggedEvents > 0
                ? `${activitySummary.totalFlaggedEvents} event(s) noticed`
                : 'No unusual activity noticed'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
              <p className="text-[#41484a] dark:text-[#9eb5bd]">Tab Switches</p>
              <p className="font-mono text-lg font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5 tabular-nums">
                {activitySummary.tabSwitches}
              </p>
            </div>
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
              <p className="text-[#41484a] dark:text-[#9eb5bd]">Window Focus Loss</p>
              <p className="font-mono text-lg font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5 tabular-nums">
                {activitySummary.windowBlurs}
              </p>
            </div>
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
              <p className="text-[#41484a] dark:text-[#9eb5bd]">Fullscreen Exits</p>
              <p className="font-mono text-lg font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5 tabular-nums">
                {activitySummary.fullscreenExits}
              </p>
            </div>
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
              <p className="text-[#41484a] dark:text-[#9eb5bd]">Copy Attempts</p>
              <p className="font-mono text-lg font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5 tabular-nums">
                {activitySummary.copyAttempts}
              </p>
            </div>
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
              <p className="text-[#41484a] dark:text-[#9eb5bd]">Fullscreen Used</p>
              <p className="font-mono text-lg font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5">
                {activitySummary.usedFullscreen ? 'Yes' : 'No'}
              </p>
            </div>
          </div>

          {recordedEvents.length > 0 && (
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3.5 space-y-2">
              <p className="text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff]">Activity Timeline</p>
              <div className="divide-y divide-[#d3e4fe] dark:divide-[#1c4252] max-h-44 overflow-y-auto text-xs">
                {recordedEvents.map((ev) => (
                  <div key={ev.id} className="py-1.5 flex items-center justify-between gap-3">
                    <span className="text-[#0b1c30] dark:text-[#eaf1ff]">
                      {ev.label}
                      {ev.questionIndex ? ` (Q${ev.questionIndex})` : ''}
                    </span>
                    <span className="font-mono text-[11px] text-[#41484a] dark:text-[#9eb5bd] shrink-0">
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
          <div className="rounded-xl bg-[#00242b] text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
            <div className="space-y-1">
              <p className="font-display text-[10px] font-bold uppercase tracking-wider text-[#6bd8cb]">
                Prescriptive Remediation
              </p>
              <h2 className="font-display text-base font-bold">Weak Topics Breakdown</h2>
              <p className="text-xs text-[#a5cdd8]">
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
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049] whitespace-nowrap shrink-0 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              Generate a new quiz on my weak topics
            </button>
          </div>
        )}

        {/* Per-Question Review */}
        {hideAnswersUntilDue ? (
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-8 text-center text-sm text-[#41484a] dark:text-[#9eb5bd] shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            Your submission has been recorded. Detailed answers and explanations will unlock after the due date ({new Date(assignment!.dueAt).toLocaleString()}).
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
              Per-Question Review & AI Tutor
            </h2>
            {questions.map((q, idx) => {
              const ans = submittedAttempt.answers.find((a) => a.questionId === q.id);
              return (
                <div
                  key={q.id}
                  className="rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="font-display text-[11px] font-semibold text-[#41484a] dark:text-[#9eb5bd]">
                        Q{idx + 1}{q.stage ? ` · ${q.stage}` : ''} · {q.subject} · {q.chapter} · {q.difficulty} · {q.bloomLevel}
                      </p>
                      <p className="text-sm font-semibold text-[#00242b] dark:text-[#eaf1ff]">{q.question}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {ans?.correct ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#86f2e4]/40 dark:bg-[#005049]/50 text-xs font-semibold text-[#005049] dark:text-[#86f2e4]">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ffdad6] dark:bg-[#93000a]/40 text-xs font-semibold text-[#93000a] dark:text-[#ffdad6]">
                          <XCircle className="w-3.5 h-3.5" /> Incorrect
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
                      <span className="text-[#41484a] dark:text-[#9eb5bd]">Your Answer: </span>
                      <span className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                        {formatReadableAnswer(ans?.selectedAnswer)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
                      <span className="text-[#41484a] dark:text-[#9eb5bd]">Correct Answer: </span>
                      <span className="font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                        {formatReadableAnswer(q.correctAnswer)}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] leading-relaxed">
                    <span className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">Explanation:</span> {q.explanation}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={tutorLoadingId === q.id}
                      onClick={() => handleAskTutor(q.id, 'simpler')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#e5eeff] dark:hover:bg-[#163645] transition-colors"
                    >
                      <HelpCircle className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
                      {tutorLoadingId === q.id ? 'Thinking...' : 'Explain this to me'}
                    </button>
                    <button
                      type="button"
                      disabled={tutorLoadingId === q.id}
                      onClick={() => handleAskTutor(q.id, 'example')}
                      className="px-3 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#e5eeff] dark:hover:bg-[#163645] transition-colors"
                    >
                      Give an example
                    </button>
                  </div>

                  {tutorExplanations[q.id] && (
                    <div className="rounded-lg bg-[#e5eeff] dark:bg-[#163645] p-3 text-xs text-[#0b1c30] dark:text-[#eaf1ff] leading-relaxed">
                      <span className="font-semibold text-[#006a61] dark:text-[#6bd8cb]">AI Tutor: </span>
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

  // --- Active Quiz Taking UI (Screen 2 Clinical Architecture) ---
  const currentEntry = answersMap[currentQuestion.id]?.answer || '';
  const currentConfidence = confidenceMap[currentQuestion.id] || 'moderate';
  const answeredCount = Object.values(answersMap).filter((a) => a.answer.trim()).length;
  const completedPct = Math.round((answeredCount / Math.max(1, questions.length)) * 100);
  const timerTotal = Math.max(1, initialSeconds || 600);
  const timerOffset =
    mode === 'exam' && initialSeconds > 0
      ? ((timerTotal - Math.max(0, secondsLeft)) / timerTotal) * 100
      : 0;
  const displayMinutes =
    mode === 'exam' && secondsLeft > 0
      ? Math.floor(secondsLeft / 60)
      : Math.floor(elapsedPracticeSec / 60);
  const displaySecs =
    mode === 'exam' && secondsLeft > 0 ? secondsLeft % 60 : elapsedPracticeSec % 60;
  const isCriticalTime = mode === 'exam' && secondsLeft > 0 && secondsLeft <= 60;
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];

  return (
    <div className="space-y-5">
      {/* Assessment Context & Progress Bar Card */}
      <section className="rounded-xl bg-white dark:bg-[#0d212b] p-4 sm:p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm sm:text-base font-bold text-[#00242b] dark:text-[#eaf1ff] truncate">
                {quiz.title}
              </span>
              <span className="px-2 py-0.5 rounded bg-[#0e3a43] text-[#c0e9f5] font-display text-[10px] font-bold uppercase tracking-wider">
                {mode === 'exam' ? 'Exam Mode' : 'Practice Mode'}
              </span>
            </div>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-0.5">
              Question {currentIndex + 1} of {questions.length} · {currentQuestion.subject} / {currentQuestion.chapter}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[11px] font-medium text-[#41484a] dark:text-[#9eb5bd]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
              Activity monitored{activities.length > 0 ? ` (${activities.length})` : ''}
            </span>
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#e5eeff] dark:hover:bg-[#163645] transition-colors"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            </button>
            {assignment && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ffddb8] dark:bg-[#4d2e00] text-xs font-semibold text-[#653e00] dark:text-[#ffb95f]">
                <AlertTriangle className="w-3.5 h-3.5" />
                Switches: {violations}/{assignment.maxViolations}
              </span>
            )}
            <button
              type="button"
              onClick={() => handleFinishQuiz()}
              className="px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] transition-colors"
            >
              Submit Quiz
            </button>
          </div>
        </div>

        {/* Countdown Timer Ring & Pace Well */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#eff4ff] dark:bg-[#102a36] rounded-lg p-3">
          <div className="flex items-center gap-3">
            <div className="relative w-9 h-9 flex items-center justify-center shrink-0">
              <svg className="w-9 h-9 -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-[#dce9ff] dark:text-[#1c4252]"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3.5"
                />
                <path
                  className={`transition-all duration-700 ${
                    isCriticalTime ? 'text-[#ba1a1a]' : 'text-[#006a61] dark:text-[#6bd8cb]'
                  }`}
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="100, 100"
                  strokeDashoffset={timerOffset}
                  strokeLinecap="round"
                  strokeWidth="3.5"
                />
              </svg>
              <Timer className={`w-3.5 h-3.5 absolute ${isCriticalTime ? 'text-[#ba1a1a]' : 'text-[#006a61] dark:text-[#6bd8cb]'}`} />
            </div>
            <div className="flex flex-col">
              <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd] leading-none">
                {mode === 'exam' && secondsLeft > 0 ? 'Time Remaining' : 'Elapsed Time'}
              </span>
              <span
                className={`font-mono text-lg font-bold tracking-tight tabular-nums ${
                  isCriticalTime ? 'text-[#ba1a1a]' : 'text-[#00242b] dark:text-[#eaf1ff]'
                }`}
              >
                {String(displayMinutes).padStart(2, '0')}:{String(displaySecs).padStart(2, '0')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0d212b] text-[#006a61] dark:text-[#6bd8cb] shadow-xs">
            <Clock className="w-3.5 h-3.5" />
            <span className="font-display text-[11px] font-bold uppercase tracking-wider">
              {isCriticalTime ? 'Final Minute' : 'Standard Pace'}
            </span>
          </div>
        </div>

        {/* Clickable Question Matrix Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-display font-semibold text-[#41484a] dark:text-[#9eb5bd]">
              Question {currentIndex + 1} of {questions.length}
            </span>
            <span className="font-mono font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">
              {completedPct}% Answered ({answeredCount}/{questions.length})
            </span>
          </div>
          <div
            className="grid gap-1.5 w-full"
            style={{ gridTemplateColumns: `repeat(${Math.min(questions.length, 15)}, minmax(0, 1fr))` }}
          >
            {questions.map((q, idx) => {
              const isAnswered = Boolean(answersMap[q.id]?.answer?.trim());
              const isActive = idx === currentIndex;
              const isFlagged = flaggedIds.has(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  aria-label={`Go to question ${idx + 1}`}
                  title={`Q${idx + 1}${isFlagged ? ' - Flagged' : isAnswered ? ' - Answered' : ' - Pending'}`}
                  onClick={() => {
                    setCurrentIndex(idx);
                    setShowHint(false);
                    questionStartRef.current = Date.now();
                  }}
                  className={`h-2 rounded-full transition-all relative flex items-center justify-center ${
                    isActive
                      ? 'bg-[#0e3a43] dark:bg-[#a5cdd8]'
                      : isFlagged
                        ? 'bg-[#db8c00]'
                        : isAnswered
                          ? 'bg-[#006a61] dark:bg-[#6bd8cb]'
                          : 'bg-[#dce9ff] dark:bg-[#1c4252]'
                  }`}
                >
                  {isActive && (
                    <span className="w-2.5 h-2.5 rounded-full bg-[#00242b] dark:bg-[#eaf1ff] ring-2 ring-white dark:ring-[#0d212b]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Bloom & Clinical Stage Badges */}
      <section className="flex flex-wrap items-center gap-2">
        <span className="px-2.5 py-1 rounded bg-[#e5eeff] dark:bg-[#163645] font-display text-[11px] font-bold uppercase tracking-wider text-[#00242b] dark:text-[#eaf1ff]">
          Bloom Level: {currentQuestion.bloomLevel}
        </span>
        {currentQuestion.stage && (
          <span
            className={`px-2.5 py-1 rounded font-display text-[11px] font-bold uppercase tracking-wider ${
              currentQuestion.stage === 'Understanding'
                ? 'bg-[#86f2e4]/40 dark:bg-[#005049]/50 text-[#005049] dark:text-[#86f2e4]'
                : currentQuestion.stage === 'Applicative'
                  ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                  : 'bg-[#ffdad6] dark:bg-[#93000a]/40 text-[#93000a] dark:text-[#ffdad6]'
            }`}
          >
            {currentQuestion.stage} Stage
          </span>
        )}
        <span className="px-2.5 py-1 rounded bg-[#dce9ff] dark:bg-[#1c4252] text-[11px] font-semibold text-[#41484a] dark:text-[#9eb5bd] ml-auto">
          {currentQuestion.type} · {currentQuestion.difficulty} · +1 Mark
        </span>
      </section>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Main Question Card */}
        <article className="lg:col-span-8 rounded-xl bg-white dark:bg-[#0d212b] p-5 sm:p-6 shadow-[0_1px_8px_rgba(0,0,0,0.04)] space-y-5">
          <div className="flex items-center justify-between gap-3">
            <span className="font-display text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd]">
              {currentQuestion.topic || currentQuestion.chapter}
            </span>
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
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                flaggedIds.has(currentQuestion.id)
                  ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                  : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd] hover:bg-[#e5eeff] dark:hover:bg-[#163645]'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              {flaggedIds.has(currentQuestion.id) ? 'Flagged' : 'Flag for review'}
            </button>
          </div>

          <h2 className="font-display text-lg font-bold leading-snug text-[#00242b] dark:text-[#eaf1ff]">
            {currentQuestion.question}
          </h2>

          {/* Answer Input by Question Type */}
          {(currentQuestion.type === 'MCQ' || currentQuestion.type === 'True/False') && (
            <div className="space-y-2.5">
              {(currentQuestion.options.length ? currentQuestion.options : ['True', 'False']).map((opt, idx) => {
                const selected = currentEntry === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => recordAnswer(currentQuestion.id, opt)}
                    className={`w-full text-left flex items-start gap-3 px-4 py-3.5 rounded-lg text-sm transition-all ${
                      selected
                        ? 'bg-[#86f2e4]/25 dark:bg-[#005049]/45 ring-1 ring-[#006a61]/40 shadow-xs text-[#00242b] dark:text-[#eaf1ff] font-semibold'
                        : 'bg-[#eff4ff] dark:bg-[#102a36] hover:bg-[#e5eeff] dark:hover:bg-[#163645] text-[#0b1c30] dark:text-[#eaf1ff]'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[11px] font-display font-bold ${
                        selected
                          ? 'bg-[#006a61] text-white'
                          : 'bg-[#d3e4fe] dark:bg-[#1c4252] text-[#41484a] dark:text-[#9eb5bd]'
                      }`}
                    >
                      {selected ? <Check className="w-3.5 h-3.5" /> : letters[idx] || idx + 1}
                    </span>
                    <span className="leading-relaxed">{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {(currentQuestion.type === 'Fill in the blank' || currentQuestion.type === 'Short answer') && (
            <div className="space-y-2">
              <textarea
                rows={currentQuestion.type === 'Short answer' ? 4 : 2}
                value={currentEntry}
                onChange={(e) => recordAnswer(currentQuestion.id, e.target.value)}
                placeholder={
                  currentQuestion.type === 'Short answer'
                    ? 'Write a concise academic response...'
                    : 'Type the missing term...'
                }
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] p-3 text-sm text-[#00242b] dark:text-[#eaf1ff]"
              />
            </div>
          )}

          {currentQuestion.type === 'Integers' && (
            <div className="space-y-2">
              <label htmlFor="integer-answer-input" className="block text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd]">
                Numerical Integer Answer
              </label>
              <input
                id="integer-answer-input"
                type="text"
                inputMode="numeric"
                value={currentEntry}
                onChange={(e) => recordAnswer(currentQuestion.id, e.target.value)}
                placeholder="Enter an exact integer (e.g. 42 or -5)"
                className="w-full max-w-xs rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3.5 py-2.5 text-sm font-mono text-[#00242b] dark:text-[#eaf1ff]"
              />
            </div>
          )}

          {currentQuestion.type === 'Match the following' && currentQuestion.matchPairs && (
            <div className="space-y-3">
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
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
                    <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                      {pair.left}
                    </div>
                    <select
                      aria-label={`Match for ${pair.left}`}
                      value={parsed[pair.left] || ''}
                      onChange={(e) => {
                        const next = { ...parsed, [pair.left]: e.target.value };
                        recordAnswer(currentQuestion.id, JSON.stringify(next));
                      }}
                      className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2.5 text-xs text-[#00242b] dark:text-[#eaf1ff]"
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

          {/* Diagnostic Confidence Level Meter */}
          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd] flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
                Diagnostic Confidence Level
              </span>
              <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
                Self-Calibration
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([
                { key: 'guess', label: 'Guess', Icon: HelpCircle },
                { key: 'moderate', label: 'Moderate', Icon: Scale },
                { key: 'high', label: 'High Sure', Icon: Target },
              ] as const).map(({ key, label, Icon }) => {
                const active = currentConfidence === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      setConfidenceMap((prev) => ({
                        ...prev,
                        [currentQuestion.id]: key,
                      }))
                    }
                    className={`py-2 px-3 rounded-lg text-xs font-display font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[#86f2e4] dark:bg-[#005049] text-[#005049] dark:text-[#86f2e4] font-bold'
                        : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd] hover:bg-[#e5eeff] dark:hover:bg-[#163645]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {mode === 'practice' && (
            <div className="space-y-1.5 pt-1">
              <button
                type="button"
                onClick={() => setShowHint((h) => !h)}
                className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb] hover:underline"
              >
                {showHint ? 'Hide Topic Hint' : 'Show Topic Hint'}
              </button>
              {showHint && (
                <p className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-xs text-[#41484a] dark:text-[#9eb5bd]">
                  Focus on {currentQuestion.topic} ({currentQuestion.bloomLevel} level).
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#e5eeff] dark:border-[#163645]">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => {
                setCurrentIndex((i) => i - 1);
                setShowHint(false);
                questionStartRef.current = Date.now();
              }}
              className="inline-flex items-center gap-1 px-4 py-2.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#e5eeff] dark:hover:bg-[#163645] disabled:opacity-40 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            {currentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => {
                  setCurrentIndex((i) => i + 1);
                  setShowHint(false);
                  questionStartRef.current = Date.now();
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#0e3a43] hover:bg-[#00242b] dark:bg-[#6bd8cb] dark:hover:bg-[#86f2e4] text-white dark:text-[#001f26] text-xs font-semibold transition-colors"
              >
                <span>Save &amp; Next ({currentIndex + 1}/{questions.length})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleFinishQuiz()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#006a61] hover:bg-[#005049] text-white text-xs font-semibold transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                Finish &amp; View Results
              </button>
            )}
          </div>
        </article>

        {/* Question Palette Sidebar */}
        <aside className="lg:col-span-4 rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-4 h-fit shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">Question Palette</h3>
            <span className="font-mono text-xs text-[#006a61] dark:text-[#6bd8cb] font-bold">
              {answeredCount}/{questions.length}
            </span>
          </div>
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
                    questionStartRef.current = Date.now();
                  }}
                  className={`h-9 rounded-lg text-xs font-mono font-bold transition-all ${
                    active
                      ? 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] ring-2 ring-[#006a61]/40'
                      : flagged
                        ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                        : answered
                          ? 'bg-[#86f2e4]/45 dark:bg-[#005049]/60 text-[#005049] dark:text-[#86f2e4]'
                          : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2 text-[11px] text-[#41484a] dark:text-[#9eb5bd] pt-2 border-t border-[#e5eeff] dark:border-[#163645]">
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-2 py-1.5 text-center">
              <p className="font-mono font-bold text-[#006a61] dark:text-[#6bd8cb]">{answeredCount}</p>
              <p>Answered</p>
            </div>
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-2 py-1.5 text-center">
              <p className="font-mono font-bold text-[#db8c00]">{flaggedIds.size}</p>
              <p>Flagged</p>
            </div>
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-2 py-1.5 text-center">
              <p className="font-mono font-bold text-[#00242b] dark:text-[#eaf1ff]">
                {Math.max(0, questions.length - answeredCount)}
              </p>
              <p>Pending</p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
