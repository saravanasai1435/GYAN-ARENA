import React, { useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Layers,
  Megaphone,
  Plus,
  Printer,
  Share2,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  Announcement,
  DifficultyLevel,
  QuestionBankItem,
  Quiz,
  QuizMode,
  QuizShare,
  StudyPlanDay,
} from '../types';
import { getDueFlashcards, scheduleNextLeitnerBox } from '../utils/leitner';
import { computeWeakTopics } from '../utils/quizScoring';
import { canChangeDisplayName, getPasswordStrength, validateDisplayName } from '../utils/idGenerator';
import { StudyStreakWidget } from './StudyStreakWidget';
import type { WorkspaceTab } from './WorkspaceShell';

export const StudentDashboardView: React.FC<{
  onNavigate: (tab: WorkspaceTab) => void;
  onLaunchQuiz: (quiz: Quiz, mode: QuizMode) => void;
}> = ({ onNavigate, onLaunchQuiz }) => {
  const {
    currentUser,
    users,
    batches,
    quizzes,
    attempts,
    flashcards,
    assignments,
    submissions,
    showTour,
    dismissTour,
  } = useApp();

  const [tourStep, setTourStep] = useState(0);
  if (!currentUser) return null;

  const myAttempts = attempts
    .filter((a) => a.userId === currentUser.uid)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  const pendingAssignments = assignments.filter(
    (a) =>
      a.batchIds.some((bid) => currentUser.batchIds.includes(bid)) &&
      !submissions.some((s) => s.assignmentId === a.id && s.userId === currentUser.uid && s.status !== 'retry_granted')
  );

  const weakTopics = computeWeakTopics(myAttempts.flatMap((a) => a.answers), 70);
  const battleAttempts = myAttempts.filter((a) => a.source === 'battle');
  const level = Math.floor(currentUser.xp / 250) + 1;

  // Weekly batch leaderboard (display names only!)
  const batchPeers = users
    .filter(
      (u) =>
        u.role === 'student' &&
        u.onboardingComplete &&
        u.batchIds.some((bid) => currentUser.batchIds.includes(bid))
    )
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 5);

  const tourSteps = [
    {
      title: '1. AI Quiz Studio',
      body: 'Upload PDFs, DOCX files, or page photos to generate tagged quizzes, summaries, and flashcards.',
    },
    {
      title: '2. Pending Assignments',
      body: 'Check batch deadlines in Assignments and launch monitored exams before the due date.',
    },
    {
      title: '3. Live Battle Rooms',
      body: 'Challenge classmates with a 6-character code, power-ups, and real-time leaderboards.',
    },
    {
      title: '4. Weak Topics & Planner',
      body: 'Every quiz tracks chapter & Bloom accuracy so you can drill weak topics or generate a 7-day study plan.',
    },
  ];

  const lastQuiz = quizzes.find((q) => q.id === myAttempts[0]?.quizId) || quizzes[0];

  return (
    <div className="space-y-8">
      {showTour && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-blue-800 dark:text-blue-400">
              Welcome Tour ({tourStep + 1}/{tourSteps.length})
            </p>
            <h2 className="font-display text-base font-bold">{tourSteps[tourStep].title}</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">{tourSteps[tourStep].body}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {tourStep < tourSteps.length - 1 ? (
              <button
                type="button"
                onClick={() => setTourStep((s) => s + 1)}
                className="px-3.5 py-1.5 rounded-lg bg-blue-800 text-white text-xs font-semibold"
              >
                Next Tip
              </button>
            ) : (
              <button
                type="button"
                onClick={dismissTour}
                className="px-3.5 py-1.5 rounded-lg bg-blue-800 text-white text-xs font-semibold"
              >
                Got It
              </button>
            )}
            <button type="button" onClick={dismissTour} aria-label="Close welcome tour" className="p-1.5 text-slate-500">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            Welcome back, {currentUser.displayName || currentUser.fullName}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            {currentUser.batchIds.map((id) => batches.find((b) => b.id === id)?.name).filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {lastQuiz && (
            <button
              type="button"
              onClick={() => onLaunchQuiz(lastQuiz, 'practice')}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              Continue where you left off
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('study_docs')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-blue-800 text-blue-800 dark:text-blue-400 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/30"
          >
            Teacher Docs & Topics
          </button>
          <button
            type="button"
            onClick={() => onNavigate('quiz_studio')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
          >
            <Sparkles className="w-4 h-4" />
            New AI Quiz
          </button>
        </div>
      </div>

      {/* Gamification & Progress Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">XP & Level</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">Lv.{level} · {currentUser.xp} XP</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <span className="gyan-streak-flame inline-flex text-sm leading-none" aria-hidden="true">🔥</span>
            Daily Streak
          </p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">
            {currentUser.streak} {currentUser.streak === 1 ? 'day' : 'days'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Pending Assignments</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{pendingAssignments.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Battles Played</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{battleAttempts.length}</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Recent Quizzes & Score Trend */}
        <div className="lg:col-span-7 min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="font-display text-base font-semibold">Recent Quiz History & Accuracy Trend</h2>
          {myAttempts.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">No quiz attempts yet. Open AI Quiz Studio to generate your first quiz.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {myAttempts.slice(0, 6).map((att) => (
                <div key={att.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{att.quizTitle}</p>
                    <p className="text-slate-500 mt-0.5 truncate">
                      {att.params.subject} · {att.params.chapter} · {new Date(att.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="font-mono font-bold tabular-nums shrink-0">{att.accuracy}%</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Study Streak Calendar + Weekly Batch Leaderboard & Weak Topics */}
        <div className="lg:col-span-5 min-w-0 space-y-6">
          <StudyStreakWidget
            userId={currentUser.uid}
            recordedStreak={currentUser.streak}
            attempts={attempts}
            flashcards={flashcards}
            submissions={submissions}
            onPracticeToday={() => onNavigate('quiz_studio')}
          />

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-600" />
              Weekly Batch Leaderboard
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {batchPeers.map((peer, idx) => (
                <div key={peer.uid} className="py-2 flex items-center justify-between text-xs">
                  <span>
                    <strong className="font-mono mr-2">#{idx + 1}</strong>
                    {peer.displayName || 'Scholar'}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">{peer.xp} XP</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h2 className="font-display text-base font-semibold">Weak Topics & Badges</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {weakTopics.length > 0
                ? weakTopics.slice(0, 3).map((w) => `${w.topic} (${w.accuracy}%)`).join(' · ')
                : 'No weak topics flagged above 70% threshold.'}
            </p>
            <p className="text-xs text-slate-500">
              Earned Badges: {currentUser.badges.length ? currentUser.badges.join(' · ') : 'Complete your first quiz to earn badges'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export const FlashcardsView: React.FC = () => {
  const { currentUser, flashcards, updateFlashcard, addToast } = useApp();
  const [flipped, setFlipped] = useState(false);

  const myCards = useMemo(
    () => flashcards.filter((c) => c.userId === currentUser?.uid),
    [flashcards, currentUser]
  );
  const dueCards = useMemo(() => getDueFlashcards(myCards), [myCards]);
  const activeCard = dueCards[0] || myCards[0] || null;

  const handleReview = async (correct: boolean) => {
    if (!activeCard) return;
    const next = scheduleNextLeitnerBox(activeCard.box, correct);
    await updateFlashcard(activeCard.id, { ...next, lastReviewedAt: new Date().toISOString() });
    setFlipped(false);
    addToast('info', correct ? `Moved to Leitner Box ${next.box}.` : 'Reset to Box 1 for tomorrow.');
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Leitner Flashcards</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {dueCards.length} cards due for spaced-repetition review out of {myCards.length} total cards.
        </p>
      </div>

      <div className="grid grid-cols-5 gap-2 text-center text-xs">
        {[1, 2, 3, 4, 5].map((boxNum) => (
          <div key={boxNum} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
            <p className="text-slate-500">Box {boxNum}</p>
            <p className="font-mono font-bold text-base mt-0.5 tabular-nums">
              {myCards.filter((c) => c.box === boxNum).length}
            </p>
          </div>
        ))}
      </div>

      {activeCard ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-6">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{activeCard.subject} · {activeCard.chapter}</span>
            <span className="font-mono">Box {activeCard.box}</span>
          </div>
          <div
            onClick={() => setFlipped((f) => !f)}
            className="min-h-[160px] flex items-center justify-center text-center cursor-pointer rounded-xl bg-slate-50 dark:bg-slate-950 p-6 border border-slate-200 dark:border-slate-800"
          >
            <p className="font-display text-lg font-semibold leading-relaxed">
              {flipped ? activeCard.back : activeCard.front}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              {flipped ? 'Show Question' : 'Flip Card'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleReview(false)}
                className="px-4 py-2 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 text-xs font-semibold"
              >
                Need Review
              </button>
              <button
                type="button"
                onClick={() => handleReview(true)}
                className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
          Generate flashcards from your notes inside AI Quiz Studio.
        </div>
      )}
    </div>
  );
};

export const StudyPlannerView: React.FC = () => {
  const { currentUser, batches, attempts, addToast } = useApp();
  const [examDate, setExamDate] = useState(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  const [dailyMinutes, setDailyMinutes] = useState(45);
  const [plan, setPlan] = useState<StudyPlanDay[]>([]);
  const [loading, setLoading] = useState(false);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setLoading(true);
    const myBatches = batches.filter((b) => currentUser.batchIds.includes(b.id));
    const subjects = Array.from(new Set(myBatches.flatMap((b) => b.subjects)));
    const myWeak = computeWeakTopics(
      attempts.filter((a) => a.userId === currentUser.uid).flatMap((a) => a.answers)
    ).map((w) => `${w.chapter}: ${w.topic}`);

    try {
      const resp = await fetch('/api/ai/study-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examDate, weakTopics: myWeak, subjects, dailyMinutes }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        addToast('error', json.error || 'Could not generate plan.');
      } else {
        setPlan(json.days || []);
      }
    } catch {
      addToast('error', 'Failed to reach study planner service.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">AI Study Planner</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Set your upcoming exam date and receive a daily quiz and revision schedule tailored to your weak chapters.
        </p>
      </div>
      <form onSubmit={handleGenerate} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="sp-date" className="block text-xs font-medium mb-1">Exam Date</label>
          <input id="sp-date" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        </div>
        <div>
          <label htmlFor="sp-min" className="block text-xs font-medium mb-1">Daily Study Minutes</label>
          <input id="sp-min" type="number" min={15} max={240} value={dailyMinutes} onChange={(e) => setDailyMinutes(Number(e.target.value))} className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
        </div>
        <button type="submit" disabled={loading} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900">
          <Calendar className="w-4 h-4" />
          {loading ? 'Building Schedule...' : 'Generate 7-Day Plan'}
        </button>
      </form>

      {plan.length > 0 && (
        <div className="grid md:grid-cols-2 gap-4">
          {plan.map((day) => (
            <div key={day.day} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-mono font-semibold">Day {day.day} · {day.date}</span>
                <span>{day.recommendedQuizCount} quiz(zes)</span>
              </div>
              <h3 className="font-display text-base font-bold">{day.focusSubject} — {day.focusChapter}</h3>
              <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                {day.tasks.map((task, idx) => <li key={idx}>· {task}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const SharedQuizzesView: React.FC<{
  onLaunchShared: (quiz: Quiz, share: QuizShare) => void;
}> = ({ onLaunchShared }) => {
  const { currentUser, quizzes, shares, addToast } = useApp();
  const [codeInput, setCodeInput] = useState('');

  const handleOpenCode = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = codeInput.trim().toUpperCase();
    const share = shares.find((s) => s.code === clean);
    const quiz = quizzes.find((q) => q.id === share?.quizId || q.shareCode === clean);
    if (!quiz || !share) {
      addToast('error', 'Shared quiz code not found.');
      return;
    }
    onLaunchShared(quiz, share);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Shared Quizzes</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Attempt peer-shared quizzes via 6-character code without exposing original uploaded study notes.
        </p>
      </div>

      <form onSubmit={handleOpenCode} className="flex gap-2 max-w-md">
        <input
          type="text"
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
          placeholder="Enter 6-char share code (e.g. ANS206)"
          maxLength={6}
          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase"
        />
        <button type="submit" className="px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold">
          Open Quiz
        </button>
      </form>

      <div className="grid md:grid-cols-2 gap-4">
        {shares.map((s) => {
          const quiz = quizzes.find((q) => q.id === s.quizId);
          const isOwner = s.ownerId === currentUser?.uid;
          return (
            <div key={s.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-blue-800 dark:text-blue-400">Code: {s.code}</span>
                <span className="text-xs text-slate-500 capitalize">{s.visibility.replace('_', ' ')}</span>
              </div>
              <h2 className="font-display text-base font-bold">{s.quizTitle}</h2>
              <p className="text-xs text-slate-500">
                {s.attemptCount} attempts · Average score: {s.avgScore}%
              </p>
              {isOwner && s.attemptors.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-2">
                  Recent attemptors: {s.attemptors.slice(0, 3).map((a) => `${a.displayName} (${a.score}%)`).join(', ')}
                </div>
              )}
              {quiz && (
                <button
                  type="button"
                  onClick={() => onLaunchShared(quiz, s)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Attempt Shared Quiz
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const BookmarksView: React.FC = () => {
  const { currentUser, bookmarks, updateBookmarkNote, toggleBookmark } = useApp();
  const mine = bookmarks.filter((b) => b.userId === currentUser?.uid);
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Bookmarked Questions & Revision Notes</h1>
      {mine.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500">
          Bookmark tricky questions after any quiz to review them here with personal notes.
        </div>
      ) : (
        <div className="space-y-4">
          {mine.map((bm) => (
            <div key={bm.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">{bm.question.subject} · {bm.question.chapter}</p>
                  <p className="text-sm font-semibold mt-1">{bm.question.question}</p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">Answer: {bm.question.correctAnswer}</p>
                </div>
                <button type="button" onClick={() => toggleBookmark(bm)} className="text-xs text-red-700 hover:underline">
                  Remove
                </button>
              </div>
              <textarea
                rows={2}
                value={bm.note}
                onChange={(e) => updateBookmarkNote(bm.id, e.target.value)}
                placeholder="Write a personal revision note..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-xs"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const CertificatesView: React.FC = () => {
  const { currentUser, institute, attempts } = useApp();
  if (!currentUser) return null;
  const highAttempts = attempts.filter((a) => a.userId === currentUser.uid && a.accuracy >= 75);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between no-print">
        <div>
          <h1 className="font-display text-2xl font-bold">Merit Certificates</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Printable certificates awarded for scoring 75%+ on quizzes and assignments.
          </p>
        </div>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold">
          <Printer className="w-4 h-4" /> Print Certificate
        </button>
      </div>

      {highAttempts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500">
          Score 75% or above in any quiz to unlock your first Merit Certificate.
        </div>
      ) : (
        <div className="grid gap-6">
          {highAttempts.slice(0, 2).map((att) => (
            <div key={att.id} className="rounded-2xl border-2 border-slate-300 dark:border-slate-700 bg-white text-slate-900 p-8 sm:p-10 text-center space-y-4">
              <Award className="w-10 h-10 text-amber-600 mx-auto" />
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">{institute.name}</p>
              <h2 className="font-display text-2xl font-bold">Certificate of Academic Achievement</h2>
              <p className="text-sm text-slate-600">This certifies that</p>
              <p className="font-display text-2xl font-bold text-blue-900">{currentUser.fullName}</p>
              <p className="text-sm text-slate-700">
                achieved <span className="font-mono font-bold">{att.accuracy}%</span> accuracy in <strong>{att.quizTitle}</strong> on {new Date(att.createdAt).toLocaleDateString()}.
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AnnouncementsView: React.FC = () => {
  const { currentUser, institute, batches, announcements, createAnnouncement, addToast } = useApp();
  const isStaff = currentUser?.role === 'admin' || currentUser?.role === 'teacher';
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [batchId, setBatchId] = useState('');

  const handlePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const ann: Announcement = {
      id: `ann_${Date.now()}`,
      instituteId: institute.id,
      instituteAdminUid: institute.adminUid,
      authorId: currentUser.uid,
      authorName: currentUser.fullName,
      batchId: batchId || undefined,
      title: title.trim(),
      body: body.trim(),
      createdAt: new Date().toISOString(),
    };
    await createAnnouncement(ann);
    setTitle('');
    setBody('');
    addToast('success', 'Announcement posted and notifications sent.');
  };

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Institute & Batch Announcements</h1>
      {isStaff && (
        <form onSubmit={handlePost} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
          <h2 className="font-display text-base font-semibold flex items-center gap-2"><Megaphone className="w-4 h-4 text-blue-700" /> Post Announcement</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Announcement title" required className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="">All Batches</option>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write message to students..." required className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold">Publish</button>
        </form>
      )}
      <div className="space-y-3">
        {announcements.map((a) => (
          <div key={a.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{a.authorName} {a.batchId ? `· ${batches.find((b) => b.id === a.batchId)?.name}` : '· Institute-wide'}</span>
              <span>{new Date(a.createdAt).toLocaleDateString()}</span>
            </div>
            <h3 className="font-display text-base font-bold">{a.title}</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">{a.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export const QuestionBankView: React.FC = () => {
  const { currentUser, institute, questionBank, addQuestionToBank, addToast } = useApp();
  const [subject, setSubject] = useState('Pharmacology');
  const [chapter, setChapter] = useState('Autonomic Nervous System');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Medium');
  const [questionText, setQuestionText] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correct, setCorrect] = useState('');
  const [filterSub, setFilterSub] = useState('all');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const item: QuestionBankItem = {
      id: `qb_${Date.now()}`,
      instituteId: institute.id,
      instituteAdminUid: institute.adminUid,
      authorId: currentUser.uid,
      subject,
      chapter,
      difficulty,
      question: {
        id: `q_${Date.now()}`,
        question: questionText.trim(),
        type: 'MCQ',
        options: [optA, optB, optC, optD].filter(Boolean),
        correctAnswer: correct || optA,
        explanation: 'Curated faculty question bank item.',
        difficulty,
        bloomLevel: 'Understand',
        subject,
        chapter,
        topic: chapter,
      },
      createdAt: new Date().toISOString(),
    };
    await addQuestionToBank(item);
    setQuestionText('');
    setOptA('');
    setOptB('');
    setOptC('');
    setOptD('');
    addToast('success', 'Saved question to institute bank.');
  };

  const subjects = Array.from(new Set(questionBank.map((q) => q.subject)));
  const items = questionBank.filter((q) => filterSub === 'all' || q.subject === filterSub);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold">Faculty Question Bank</h1>
      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <h2 className="font-display text-base font-semibold flex items-center gap-2"><Plus className="w-4 h-4 text-blue-700" /> Save Tagged Question</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          <input type="text" value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="Chapter" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs" />
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs">
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>
        </div>
        <input type="text" value={questionText} onChange={(e) => setQuestionText(e.target.value)} placeholder="Question stem" required className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <input type="text" value={optA} onChange={(e) => setOptA(e.target.value)} placeholder="Option A" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
          <input type="text" value={optB} onChange={(e) => setOptB(e.target.value)} placeholder="Option B" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
          <input type="text" value={optC} onChange={(e) => setOptC(e.target.value)} placeholder="Option C" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
          <input type="text" value={optD} onChange={(e) => setOptD(e.target.value)} placeholder="Option D" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
          <input type="text" value={correct} onChange={(e) => setCorrect(e.target.value)} placeholder="Exact correct answer" required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs" />
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold">Add to Question Bank</button>
      </form>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Saved Questions ({items.length})</h2>
          <select value={filterSub} onChange={(e) => setFilterSub(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs">
            <option value="all">All Subjects</option>
            {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => (
            <div key={item.id} className="py-3 text-xs space-y-1">
              <p className="text-slate-500">{item.subject} · {item.chapter} · {item.difficulty}</p>
              <p className="text-sm font-medium">{item.question.question}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const StudentSettingsView: React.FC = () => {
  const { currentUser, quizzes, updateStudentSettings, addToast } = useApp();
  const [displayName, setDisplayName] = useState(currentUser?.displayName || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState(currentUser?.preferredLanguage || 'en');

  if (!currentUser) return null;
  const cooldown = canChangeDisplayName(currentUser.lastDisplayNameChangeAt);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (displayName.trim() !== (currentUser.displayName || '')) {
      const check = validateDisplayName(displayName);
      if (!check.valid) {
        addToast('error', check.reason || 'Invalid display name.');
        return;
      }
    }
    if (newPassword) {
      const strength = getPasswordStrength(newPassword);
      if (!strength.valid) {
        addToast('error', strength.errors.join('. '));
        return;
      }
    }
    const res = await updateStudentSettings({
      displayName,
      currentPassword: currentPassword || undefined,
      newPassword: newPassword || undefined,
      preferredLanguage,
    });
    if (!res.ok) {
      addToast('error', res.error || 'Could not update settings.');
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    addToast('success', 'Account settings updated.');
  };

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="font-display text-2xl font-bold">Profile & Offline Settings</h1>
      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <label htmlFor="set-dn" className="block text-xs font-medium mb-1">
            Display Name ({cooldown.allowed ? 'Editable now' : `Next change in ${cooldown.daysLeft} days`})
          </label>
          <input
            id="set-dn"
            type="text"
            disabled={!cooldown.allowed}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
          />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="set-curpw" className="block text-xs font-medium mb-1">Current Password (if changing)</label>
            <input id="set-curpw" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="set-newpw" className="block text-xs font-medium mb-1">New Password (min 8 chars)</label>
            <input id="set-newpw" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
        </div>
        <div>
          <label htmlFor="set-lang" className="block text-xs font-medium mb-1">Preferred Language</label>
          <select id="set-lang" value={preferredLanguage} onChange={(e) => setPreferredLanguage(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
            <option value="en">English</option>
            <option value="hi">Hindi (हिंदी)</option>
          </select>
        </div>
        <button type="submit" className="px-5 py-2.5 rounded-lg bg-blue-800 text-white text-xs font-semibold">
          Save Changes
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2">
        <h2 className="font-display text-base font-semibold flex items-center gap-2">
          <Layers className="w-4 h-4 text-blue-700" /> Offline PWA Cache
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {quizzes.length} previously loaded quizzes are cached locally in this browser for offline practice.
        </p>
      </div>
    </div>
  );
};
