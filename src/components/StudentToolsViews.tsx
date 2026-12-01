import React, { useState } from 'react';
import {
  Award,
  BarChart3,
  Database,
  Megaphone,
  Plus,
  Printer,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  Announcement,
  DifficultyLevel,
  QuestionBankItem,
  Quiz,
  QuizMode,
} from '../types';
import { computeWeakTopics } from '../utils/quizScoring';
import { canChangeDisplayName, getPasswordStrength, validateDisplayName } from '../utils/idGenerator';
import { computeStudentLevelingSummary } from '../utils/leveling';
import { GlobalLeaderboardCard } from './GlobalLeaderboardCard';
import { StudentLevelProgressCard } from './StudentLevelProgressCard';
import { StudyStreakWidget } from './StudyStreakWidget';
import type { WorkspaceTab } from './WorkspaceShell';

export const StudentDashboardView: React.FC<{
  onNavigate: (tab: WorkspaceTab) => void;
  onLaunchQuiz: (quiz: Quiz, mode: QuizMode) => void;
}> = ({ onNavigate, onLaunchQuiz }) => {
  const {
    currentUser,
    institute,
    users,
    batches,
    quizzes,
    attempts,
    assignments,
    submissions,
    leaderboardEntries,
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
  const levelingSummary = computeStudentLevelingSummary(
    currentUser.xp,
    myAttempts,
    currentUser.battleWins ?? 0
  );
  const { level, title: levelTitle, totalXp } = levelingSummary.levelProgress;

  const tourSteps = [
    {
      title: '1. Teacher Docs & Complete Reading',
      body: 'Open full faculty PDF topics, read the complete detailed material, and take randomized Bloom evaluations.',
    },
    {
      title: '2. AI Quiz Studio',
      body: 'Upload notes or images to synthesize tagged Bloom’s taxonomy quizzes and high-yield summaries.',
    },
    {
      title: '3. Pending Assignments & Battles',
      body: 'Complete monitored batch assignments or challenge classmates in live Battle Rooms with power-ups.',
    },
    {
      title: '4. Level Progress & CLAN',
      body: 'Earn XP from quizzes and battle wins to climb CLAN ranks and the global student leaderboard.',
    },
  ];

  const lastQuiz = quizzes.find((q) => q.id === myAttempts[0]?.quizId) || quizzes[0];

  return (
    <div className="space-y-6">
      {showTour && (
        <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <div className="space-y-1">
            <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
              Welcome Tour ({tourStep + 1}/{tourSteps.length})
            </p>
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
              {tourSteps[tourStep].title}
            </h2>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">{tourSteps[tourStep].body}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {tourStep < tourSteps.length - 1 ? (
              <button
                type="button"
                onClick={() => setTourStep((s) => s + 1)}
                className="px-3.5 py-1.5 rounded-lg bg-[#00242b] dark:bg-[#006a61] text-white text-xs font-semibold"
              >
                Next Tip
              </button>
            ) : (
              <button
                type="button"
                onClick={dismissTour}
                className="px-3.5 py-1.5 rounded-lg bg-[#006a61] text-white text-xs font-semibold"
              >
                Got It
              </button>
            )}
            <button type="button" onClick={dismissTour} aria-label="Close welcome tour" className="p-1.5 text-[#71787a] hover:text-[#00242b] dark:hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#0e3a43] text-[#86f2e4] font-display text-[10px] font-bold uppercase tracking-wider">
              Student Workspace
            </span>
            <span className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb]">
              {currentUser.batchIds.map((id) => batches.find((b) => b.id === id)?.name).filter(Boolean).join(' · ') || 'KVSR I B.Pharm'}
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1">
            Welcome back, {currentUser.displayName || currentUser.fullName}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {lastQuiz && (
            <button
              type="button"
              onClick={() => onLaunchQuiz(lastQuiz, 'practice')}
              className="px-3.5 py-2 rounded-lg bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold shadow-xs hover:bg-[#dce9ff] transition-colors"
            >
              Continue where you left off
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-[#0d212b] text-[#006a61] dark:text-[#6bd8cb] text-xs font-semibold shadow-xs hover:bg-[#dce9ff] transition-colors"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Bloom Standing
          </button>
          <button
            type="button"
            onClick={() => onNavigate('clan')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#ffddb8]/70 dark:bg-[#4d2e00]/60 text-[#653e00] dark:text-[#ffb95f] text-xs font-semibold hover:bg-[#ffddb8] transition-colors"
          >
            <Shield className="w-3.5 h-3.5" />
            CLAN Standing
          </button>
          <button
            type="button"
            onClick={() => onNavigate('study_docs')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#dce9ff] transition-colors"
          >
            Teacher Docs &amp; Topics
          </button>
          <button
            type="button"
            onClick={() => onNavigate('quiz_studio')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#006a61] text-white text-xs font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#005049] shadow-xs transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#86f2e4]" />
            New AI Quiz
          </button>
        </div>
      </div>

      {/* Gamification & Progress Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-5">
          <p className="text-[11px] font-display font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
            Level · {levelTitle}
          </p>
          <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#00242b] dark:text-[#eaf1ff]">
            Lv.{level} · {totalXp} XP
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-5">
          <p className="text-[11px] font-display font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd] flex items-center gap-1.5">
            <span className="gyan-streak-flame inline-flex text-sm leading-none" aria-hidden="true">🔥</span>
            Daily Streak
          </p>
          <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#db8c00] dark:text-[#ffb95f]">
            {currentUser.streak} {currentUser.streak === 1 ? 'day' : 'days'}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-5">
          <p className="text-[11px] font-display font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
            Pending Assignments
          </p>
          <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#006a61] dark:text-[#6bd8cb]">
            {pendingAssignments.length}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-5">
          <p className="text-[11px] font-display font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
            Battle Wins
          </p>
          <p className="font-mono text-2xl font-bold mt-1.5 tabular-nums text-[#00242b] dark:text-[#eaf1ff]">
            {levelingSummary.battleWins} / {levelingSummary.battlePlayed}
          </p>
        </div>
      </div>

      {/* Level Progress Bar Card */}
      <StudentLevelProgressCard
        summary={levelingSummary}
        onPracticeQuiz={() => onNavigate('quiz_studio')}
        onEnterBattle={() => onNavigate('battle_rooms')}
      />

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Recent Quizzes & Score Trend */}
        <div className="lg:col-span-7 min-w-0 rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
            Recent Quiz History &amp; Accuracy Trend
          </h2>
          {myAttempts.length === 0 ? (
            <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-6 text-sm text-[#41484a] dark:text-[#9eb5bd]">
              No quiz attempts yet. Open Study &amp; Topics or AI Quiz Studio to start your first quiz.
            </div>
          ) : (
            <div className="space-y-2">
              {myAttempts.slice(0, 6).map((att) => (
                <div key={att.id} className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-4 py-3 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff] truncate">{att.quizTitle}</p>
                    <p className="text-[#41484a] dark:text-[#9eb5bd] mt-0.5 truncate">
                      {att.params.subject} · {att.params.chapter} · {new Date(att.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono font-bold tabular-nums shrink-0 ${
                      att.accuracy >= 70
                        ? 'bg-[#86f2e4]/60 dark:bg-[#005049]/60 text-[#005049] dark:text-[#86f2e4]'
                        : 'bg-[#ffddb8]/70 dark:bg-[#4d2e00]/60 text-[#653e00] dark:text-[#ffb95f]'
                    }`}
                  >
                    {att.accuracy}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Study Streak Calendar + Weak Topics */}
        <div className="lg:col-span-5 min-w-0 space-y-6">
          <StudyStreakWidget
            userId={currentUser.uid}
            recordedStreak={currentUser.streak}
            attempts={attempts}
            flashcards={[]}
            submissions={submissions}
            onPracticeToday={() => onNavigate('quiz_studio')}
          />

          <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
              Weak Topics &amp; Badges
            </h2>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3">
              {weakTopics.length > 0
                ? weakTopics.slice(0, 3).map((w) => `${w.topic} (${w.accuracy}%)`).join(' · ')
                : 'No weak topics flagged above 70% threshold.'}
            </p>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
              Earned Badges: {currentUser.badges.length ? currentUser.badges.join(' · ') : 'Complete your first quiz to earn badges'}
            </p>
          </div>
        </div>
      </div>

      {/* Global Leaderboard (Quiz + Battle Room XP) */}
      <GlobalLeaderboardCard
        users={users}
        attempts={attempts}
        batches={batches}
        instituteCode={institute.code}
        currentUser={currentUser}
        remoteEntries={leaderboardEntries}
        onPracticeQuiz={() => onNavigate('quiz_studio')}
        onEnterBattle={() => onNavigate('battle_rooms')}
      />
    </div>
  );
};

export const CertificatesView: React.FC = () => {
  const { currentUser, institute, attempts } = useApp();
  if (!currentUser) return null;
  const highAttempts = attempts.filter((a) => a.userId === currentUser.uid && a.accuracy >= 75);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">Merit Certificates</h1>
          <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
            Printable certificates awarded for scoring 75%+ on quizzes and assignments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#006a61] text-white text-xs font-semibold hover:bg-[#0e3a43]"
        >
          <Printer className="w-4 h-4" /> Print Certificate
        </button>
      </div>

      {highAttempts.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-8 text-sm text-[#41484a] dark:text-[#9eb5bd]">
          Score 75% or above in any quiz to unlock your first Merit Certificate.
        </div>
      ) : (
        <div className="grid gap-6">
          {highAttempts.slice(0, 2).map((att) => (
            <div key={att.id} className="rounded-2xl border-2 border-[#0e3a43]/25 bg-white text-[#00242b] p-8 sm:p-10 text-center space-y-4 shadow-md">
              <Award className="w-10 h-10 text-[#db8c00] mx-auto" />
              <p className="text-xs font-display font-bold uppercase tracking-widest text-[#006a61]">{institute.name}</p>
              <h2 className="font-display text-2xl font-bold">Certificate of Academic Achievement</h2>
              <p className="text-sm text-[#41484a]">This certifies that</p>
              <p className="font-display text-2xl font-bold text-[#00242b]">{currentUser.fullName}</p>
              <p className="text-sm text-[#41484a]">
                achieved <span className="font-mono font-bold text-[#006a61]">{att.accuracy}%</span> accuracy in <strong>{att.quizTitle}</strong> on {new Date(att.createdAt).toLocaleDateString()}.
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
      <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">College &amp; Batch Announcements</h1>
      {isStaff && (
        <form onSubmit={handlePost} className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-3">
          <h2 className="font-display text-base font-bold flex items-center gap-2 text-[#00242b] dark:text-[#eaf1ff]">
            <Megaphone className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" /> Post Announcement
          </h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Announcement title" required className="sm:col-span-2 rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-sm" />
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-sm">
              <option value="">All Batches</option>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write message to students..." required className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] p-3 text-xs" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#006a61] text-white text-xs font-semibold hover:bg-[#0e3a43]">Publish</button>
        </form>
      )}
      <div className="space-y-3">
        {announcements.map((a) => (
          <div key={a.id} className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#41484a] dark:text-[#9eb5bd]">
              <span className="font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                {a.authorName} {a.batchId ? `· ${batches.find((b) => b.id === a.batchId)?.name}` : '· College-wide'}
              </span>
              <span className="font-mono">{new Date(a.createdAt).toLocaleDateString()}</span>
            </div>
            <h3 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">{a.title}</h3>
            <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">{a.body}</p>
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
      <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">Faculty Question Bank</h1>
      <form onSubmit={handleSave} className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-3">
        <h2 className="font-display text-base font-bold flex items-center gap-2 text-[#00242b] dark:text-[#eaf1ff]">
          <Plus className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" /> Save Tagged Question
        </h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <input type="text" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" required className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-xs" />
          <input type="text" value={chapter} onChange={(e) => setChapter(e.target.value)} placeholder="Chapter" required className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-xs" />
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-xs">
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>
        </div>
        <input type="text" value={questionText} onChange={(e) => setQuestionText(e.target.value)} placeholder="Question stem" required className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-sm" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <input type="text" value={optA} onChange={(e) => setOptA(e.target.value)} placeholder="Option A" required className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-2.5 py-2 text-xs" />
          <input type="text" value={optB} onChange={(e) => setOptB(e.target.value)} placeholder="Option B" required className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-2.5 py-2 text-xs" />
          <input type="text" value={optC} onChange={(e) => setOptC(e.target.value)} placeholder="Option C" className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-2.5 py-2 text-xs" />
          <input type="text" value={optD} onChange={(e) => setOptD(e.target.value)} placeholder="Option D" className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-2.5 py-2 text-xs" />
          <input type="text" value={correct} onChange={(e) => setCorrect(e.target.value)} placeholder="Exact correct answer" required className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-2.5 py-2 text-xs" />
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#006a61] text-white text-xs font-semibold hover:bg-[#0e3a43]">Add to Question Bank</button>
      </form>

      <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Saved Questions ({items.length})</h2>
          <select value={filterSub} onChange={(e) => setFilterSub(e.target.value)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-2.5 py-1.5 text-xs">
            <option value="all">All Subjects</option>
            {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.id} className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3.5 text-xs space-y-1">
              <p className="text-[#006a61] dark:text-[#6bd8cb] font-semibold">{item.subject} · {item.chapter} · {item.difficulty}</p>
              <p className="text-sm font-semibold text-[#00242b] dark:text-[#eaf1ff]">{item.question.question}</p>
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
      <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">Profile &amp; Offline Settings</h1>
      <form onSubmit={handleSave} className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-4">
        <div>
          <label htmlFor="set-dn" className="block text-xs font-display font-semibold mb-1 text-[#00242b] dark:text-[#eaf1ff]">
            Display Name ({cooldown.allowed ? 'Editable now' : `Next change in ${cooldown.daysLeft} days`})
          </label>
          <input
            id="set-dn"
            type="text"
            disabled={!cooldown.allowed}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-sm disabled:opacity-60"
          />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="set-curpw" className="block text-xs font-display font-semibold mb-1 text-[#00242b] dark:text-[#eaf1ff]">Current Password (if changing)</label>
            <input id="set-curpw" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="set-newpw" className="block text-xs font-display font-semibold mb-1 text-[#00242b] dark:text-[#eaf1ff]">New Password (min 8 chars)</label>
            <input id="set-newpw" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-sm" />
          </div>
        </div>
        <div>
          <label htmlFor="set-lang" className="block text-xs font-display font-semibold mb-1 text-[#00242b] dark:text-[#eaf1ff]">Preferred Language</label>
          <select id="set-lang" value={preferredLanguage} onChange={(e) => setPreferredLanguage(e.target.value)} className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3 py-2 text-sm">
            <option value="en">English</option>
            <option value="hi">Hindi (हिंदी)</option>
          </select>
        </div>
        <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#00242b] dark:bg-[#006a61] text-white text-xs font-semibold hover:bg-[#0e3a43]">
          Save Changes
        </button>
      </form>

      <div className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] p-6 space-y-2">
        <h2 className="font-display text-base font-bold flex items-center gap-2 text-[#00242b] dark:text-[#eaf1ff]">
          <Database className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" /> Offline PWA Cache
        </h2>
        <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
          {quizzes.length} previously loaded quizzes are cached locally in this browser for offline practice.
        </p>
      </div>
    </div>
  );
};
