import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Flag,
  Microscope,
  Printer,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Attempt, BloomLevel, DifficultyLevel, QuestionType, QuizSource } from '../types';
import { downloadCsvFile, exportRowsToCsv } from '../utils/csvAndExport';
import { computeStudentCurriculumProgress, getAccessibleStudyDocs } from '../utils/docTopics';
import {
  computeBloomBreakdown,
  computeStageBreakdown,
  detectPerformanceAlerts,
  formatDurationCompact,
  summarizeQuizActivities,
} from '../utils/quizScoring';
import { safeFetchJson } from '../utils/safeJson';
import type { WorkspaceTab } from './WorkspaceShell';

interface AnalyticsViewProps {
  onNavigate?: (tab: WorkspaceTab) => void;
  onStartTargetedDrill?: () => void;
}

const BLOOM_DESCRIPTIONS: Record<BloomLevel, string> = {
  Remember: 'Anatomical Nomenclature & Core Fact Recall',
  Understand: 'Physiological Mechanisms & Conceptual Loops',
  Apply: 'Drug Receptor Binding & Clinical Application',
  Analyze: 'Pathophysiological Localization & Case Diagnosis',
  Evaluate: 'Therapeutic Decision & Synthesis Evaluation',
};

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  onNavigate,
  onStartTargetedDrill,
}) => {
  const { currentUser, institute, users, batches, attempts, studyDocs, addToast } = useApp();
  const isStaff = currentUser?.role === 'admin' || currentUser?.role === 'teacher';

  const [roleViewMode, setRoleViewMode] = useState<'student' | 'staff'>(
    isStaff ? 'staff' : 'student'
  );
  const [rosterFilter, setRosterFilter] = useState<'all' | 'at-risk' | 'proficient' | 'top'>('all');

  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const [filterBatch, setFilterBatch] = useState('all');
  const [filterStudent, setFilterStudent] = useState('all');
  const [filterSubject, setFilterSubject] = useState('all');
  const [filterChapter, setFilterChapter] = useState('all');
  const [filterDiff, setFilterDiff] = useState<'all' | DifficultyLevel>('all');
  const [filterType, setFilterType] = useState<'all' | QuestionType>('all');
  const [filterBloom, setFilterBloom] = useState<'all' | BloomLevel>('all');
  const [filterSource, setFilterSource] = useState<'all' | QuizSource>('all');
  const [filterDays, setFilterDays] = useState<number>(90);

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [expandedAttemptId, setExpandedAttemptId] = useState<string | null>(null);
  const [aiInsight, setAiInsight] = useState<string>('');
  const [aiLoading, setAiLoading] = useState(false);

  const allSubjects = useMemo(
    () => Array.from(new Set(batches.flatMap((b) => b.subjects))),
    [batches]
  );
  const allChapters = useMemo(
    () => Array.from(new Set(batches.flatMap((b) => b.chapters))),
    [batches]
  );

  const filteredAttempts = useMemo(() => {
    const cutoffMs = Date.now() - filterDays * 24 * 60 * 60 * 1000;
    return attempts.filter((att) => {
      if (Date.parse(att.createdAt) < cutoffMs) return false;
      if (filterStudent !== 'all' && att.userId !== filterStudent) return false;
      if (filterSource !== 'all' && att.source !== filterSource) return false;
      if (filterBatch !== 'all') {
        const stu = students.find((s) => s.uid === att.userId);
        if (!stu || !stu.batchIds.includes(filterBatch)) return false;
      }
      if (filterSubject !== 'all' && att.params.subject !== filterSubject && !att.answers.some((a) => a.subject === filterSubject)) {
        return false;
      }
      if (filterChapter !== 'all' && att.params.chapter !== filterChapter && !att.answers.some((a) => a.chapter === filterChapter)) {
        return false;
      }
      if (filterDiff !== 'all' && !att.answers.some((a) => a.difficulty === filterDiff)) return false;
      if (filterType !== 'all' && !att.answers.some((a) => a.type === filterType)) return false;
      if (filterBloom !== 'all' && !att.answers.some((a) => a.bloomLevel === filterBloom)) return false;
      return true;
    });
  }, [attempts, students, filterBatch, filterStudent, filterSubject, filterChapter, filterDiff, filterType, filterBloom, filterSource, filterDays]);

  const batchFilteredStudents = useMemo(
    () => (filterBatch === 'all' ? students : students.filter((s) => s.batchIds.includes(filterBatch))),
    [students, filterBatch]
  );

  const classAverage = useMemo(() => {
    if (filteredAttempts.length === 0) return 0;
    return Math.round(filteredAttempts.reduce((s, a) => s + a.accuracy, 0) / filteredAttempts.length);
  }, [filteredAttempts]);

  // Cohort standings & bell-curve data
  const studentStandingSummary = useMemo(() => {
    const targetStudent =
      !isStaff && currentUser
        ? currentUser
        : students.find((s) => s.uid === filterStudent) || students[0] || null;
    const targetUid = targetStudent?.uid || '';

    const perStudent = students.map((stu) => {
      const stuAtts = attempts.filter((a) => a.userId === stu.uid);
      const avgAcc = stuAtts.length
        ? Math.round(stuAtts.reduce((s, a) => s + a.accuracy, 0) / stuAtts.length)
        : 0;
      const docs = getAccessibleStudyDocs(studyDocs, 'student', stu.batchIds || []);
      const prog = computeStudentCurriculumProgress(docs, attempts, stu.uid);
      const blooms = computeBloomBreakdown(stuAtts.flatMap((a) => a.answers));
      const analyzeAcc = blooms.find((b) => b.bloomLevel === 'Analyze')?.accuracy ?? avgAcc;
      return {
        stu,
        avgAcc,
        attemptsCount: stuAtts.length,
        avgTimeSec: stuAtts.length
          ? Math.round(stuAtts.reduce((s, a) => s + a.timeTakenSec, 0) / stuAtts.length)
          : 0,
        completionPct: prog.completionPercent,
        completedTopics: prog.completedTopics,
        totalTopics: prog.totalTopics,
        analyzeAcc,
        status: avgAcc >= 90 ? 'top' : avgAcc >= 50 ? 'proficient' : 'at-risk',
      } as const;
    });

    const sortedByAcc = [...perStudent].sort((a, b) => b.avgAcc - a.avgAcc || b.completionPct - a.completionPct);
    const targetEntry = perStudent.find((p) => p.stu.uid === targetUid) || sortedByAcc[0] || null;
    const rank = targetEntry
      ? sortedByAcc.findIndex((p) => p.stu.uid === targetEntry.stu.uid) + 1
      : 1;

    const cohortAvgCoverage = perStudent.length
      ? Math.round(perStudent.reduce((s, p) => s + p.completionPct, 0) / perStudent.length)
      : 0;
    const cohortAvgAcc = perStudent.length
      ? Math.round(perStudent.reduce((s, p) => s + p.avgAcc, 0) / perStudent.length)
      : 0;

    // Cohort Bloom averages
    const cohortBloom = computeBloomBreakdown(attempts.flatMap((a) => a.answers));
    const targetBloom = targetEntry
      ? computeBloomBreakdown(
          attempts.filter((a) => a.userId === targetEntry.stu.uid).flatMap((a) => a.answers)
        )
      : cohortBloom;

    const weakestBloom = [...targetBloom]
      .filter((b) => b.attempted > 0)
      .sort((a, b) => a.accuracy - b.accuracy)[0] || targetBloom[3];

    return {
      targetEntry,
      rank,
      totalStudents: Math.max(1, sortedByAcc.length),
      cohortAvgCoverage,
      cohortAvgAcc,
      cohortBloom,
      targetBloom,
      weakestBloom,
      roster: sortedByAcc,
    };
  }, [students, attempts, studyDocs, currentUser, isStaff, filterStudent]);

  // Chapter-wise Heatmap Matrix (students x chapters)
  const heatmapChapters = useMemo(() => {
    const fromAttempts = Array.from(
      new Set(filteredAttempts.flatMap((a) => a.answers.map((ans) => ans.chapter)))
    );
    return (fromAttempts.length ? fromAttempts : allChapters).slice(0, 6);
  }, [filteredAttempts, allChapters]);

  const getCellAccuracy = (stuUid: string, chapter: string): number | null => {
    const relevant = filteredAttempts
      .filter((a) => a.userId === stuUid)
      .flatMap((a) => a.answers)
      .filter((ans) => ans.chapter === chapter);
    if (relevant.length === 0) return null;
    const correct = relevant.filter((r) => r.correct).length;
    return Math.round((correct / relevant.length) * 100);
  };

  // Parameter insights: accuracy by Difficulty and by Chapter
  const difficultyBreakdown = useMemo(() => {
    const diffs: DifficultyLevel[] = ['Easy', 'Medium', 'Hard'];
    return diffs.map((d) => {
      const answers = filteredAttempts.flatMap((a) => a.answers).filter((ans) => ans.difficulty === d);
      const acc = answers.length ? Math.round((answers.filter((x) => x.correct).length / answers.length) * 100) : 0;
      return { label: d, count: answers.length, accuracy: acc };
    });
  }, [filteredAttempts]);

  const chapterBreakdown = useMemo(() => {
    const map = new Map<string, { attempted: number; correct: number }>();
    for (const ans of filteredAttempts.flatMap((a) => a.answers)) {
      const cur = map.get(ans.chapter) || { attempted: 0, correct: 0 };
      cur.attempted += 1;
      if (ans.correct) cur.correct += 1;
      map.set(ans.chapter, cur);
    }
    return Array.from(map.entries())
      .map(([chapter, val]) => ({
        chapter,
        attempted: val.attempted,
        accuracy: val.attempted ? Math.round((val.correct / val.attempted) * 100) : 0,
      }))
      .sort((a, b) => a.accuracy - b.accuracy);
  }, [filteredAttempts]);

  const alerts = useMemo(
    () => detectPerformanceAlerts(batchFilteredStudents.map((s) => s.uid), attempts),
    [batchFilteredStudents, attempts]
  );

  // Per-student drill-down profile data
  const profileStudent = students.find((s) => s.uid === selectedStudentId) || null;
  const profileAttempts = useMemo(
    () =>
      profileStudent
        ? attempts
            .filter((a) => a.userId === profileStudent.uid)
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        : [],
    [attempts, profileStudent]
  );

  const profileStats = useMemo(() => {
    if (!profileStudent) return null;
    const avg = profileAttempts.length
      ? Math.round(profileAttempts.reduce((s, a) => s + a.accuracy, 0) / profileAttempts.length)
      : 0;
    const totalSec = profileAttempts.reduce((s, a) => s + a.timeTakenSec, 0);
    const answers = profileAttempts.flatMap((a) => a.answers);
    const byDimension = (key: 'subject' | 'chapter' | 'difficulty' | 'bloomLevel' | 'type') => {
      const m = new Map<string, { total: number; correct: number }>();
      for (const a of answers) {
        const k = String(a[key] || 'General');
        const c = m.get(k) || { total: 0, correct: 0 };
        c.total += 1;
        if (a.correct) c.correct += 1;
        m.set(k, c);
      }
      return Array.from(m.entries()).map(([label, v]) => ({
        label,
        accuracy: v.total ? Math.round((v.correct / v.total) * 100) : 0,
        count: v.total,
      }));
    };
    return {
      avg,
      totalMinutes: Math.round(totalSec / 60),
      bySubject: byDimension('subject'),
      byChapter: byDimension('chapter').sort((a, b) => a.accuracy - b.accuracy),
      byDifficulty: byDimension('difficulty'),
      byBloom: byDimension('bloomLevel'),
      byType: byDimension('type'),
    };
  }, [profileStudent, profileAttempts]);

  const handleGenerateAiInsight = async (scope: 'student' | 'batch') => {
    setAiLoading(true);
    try {
      const label = scope === 'student' && profileStudent ? profileStudent.fullName : institute.name;
      const summaryText =
        scope === 'student' && profileStats
          ? `Average: ${profileStats.avg}%, Attempts: ${profileAttempts.length}, Chapters: ${profileStats.byChapter.map((c) => `${c.label}:${c.accuracy}%`).join(', ')}, Blooms: ${profileStats.byBloom.map((b) => `${b.label}:${b.accuracy}%`).join(', ')}`
          : `Class Average: ${classAverage}%, Students: ${batchFilteredStudents.length}, Chapters: ${chapterBreakdown.map((c) => `${c.chapter}:${c.accuracy}%`).join(', ')}, Difficulty: ${difficultyBreakdown.map((d) => `${d.label}:${d.accuracy}%`).join(', ')}`;

      const res = await safeFetchJson<{ insight?: string; error?: string }>(
        '/api/ai/analytics-insight',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope, label, statsSummary: summaryText }),
        }
      );
      if (!res.ok) {
        setAiInsight(res.error || 'No insight generated.');
      } else {
        setAiInsight(res.data?.insight || res.error || 'No insight generated.');
      }
    } catch {
      addToast('error', 'Failed to generate AI insight.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleExportCsv = () => {
    const csv = exportRowsToCsv(
      ['Student', 'Student ID', 'Quiz', 'Source', 'Subject', 'Chapter', 'Difficulty', 'Score', 'Accuracy %', 'Activity Flags', 'Date'],
      filteredAttempts.map((a) => {
        const stu = users.find((u) => u.uid === a.userId);
        const act = a.activitySummary || summarizeQuizActivities(a.activities || []);
        return [
          stu?.fullName || a.userId,
          stu?.studentId || '',
          a.quizTitle,
          a.source,
          a.params.subject,
          a.params.chapter,
          a.params.difficulty,
          `${a.score}/${a.maxScore}`,
          a.accuracy,
          act.totalFlaggedEvents,
          new Date(a.createdAt).toLocaleDateString(),
        ];
      })
    );
    downloadCsvFile(`${institute.code}-analytics-report.csv`, csv);
  };

  // --- Per-Student Profile Drilldown View ---
  if (profileStudent && profileStats) {
    const radarAxes = profileStats.bySubject.length >= 3
      ? profileStats.bySubject
      : [
          ...profileStats.bySubject,
          ...profileStats.byBloom.slice(0, Math.max(0, 3 - profileStats.bySubject.length)),
        ].slice(0, 5);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <div>
            <button
              type="button"
              onClick={() => {
                setSelectedStudentId(null);
                setAiInsight('');
              }}
              className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb] hover:underline mb-1"
            >
              ← Back to Analytics &amp; Bloom Matrix
            </button>
            <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
              {profileStudent.fullName} · <span className="font-mono text-lg">{profileStudent.studentId}</span>
            </h1>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
              {profileStudent.batchIds.map((id) => batches.find((b) => b.id === id)?.name || id).join(', ')} · Streak {profileStudent.streak}d · {profileStudent.xp} XP
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleGenerateAiInsight('student')}
              disabled={aiLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {aiLoading ? 'Analyzing...' : 'AI Progress Insight'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Progress Report
            </button>
          </div>
        </div>

        {/* Printable Report Header */}
        <div className="hidden print-only border-b border-slate-300 pb-4 mb-4">
          <h2 className="text-xl font-bold">{institute.name} — Student Progress Report Card</h2>
          <p className="text-sm">{profileStudent.fullName} ({profileStudent.studentId})</p>
        </div>

        {aiInsight && (
          <div className="rounded-xl bg-[#e5eeff] dark:bg-[#163645] p-5 text-sm text-[#00242b] dark:text-[#eaf1ff]">
            <p className="text-xs font-display font-bold text-[#006a61] dark:text-[#6bd8cb] mb-1">
              AI Diagnostic Summary
            </p>
            {aiInsight}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Overall Average</p>
            <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
              {profileStats.avg}%
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Total Attempts</p>
            <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
              {profileAttempts.length}
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Time Spent</p>
            <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
              {profileStats.totalMinutes} min
            </p>
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Last Active</p>
            <p className="font-mono text-sm font-semibold text-[#00242b] dark:text-[#eaf1ff] mt-2">
              {profileAttempts[0] ? new Date(profileAttempts[0].createdAt).toLocaleDateString() : 'Never'}
            </p>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Chapter Accuracy Bar Chart */}
          <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
              Accuracy by Chapter (Weakest to Strongest)
            </h2>
            <div className="space-y-3">
              {profileStats.byChapter.map((ch) => (
                <div key={ch.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium truncate text-[#00242b] dark:text-[#eaf1ff]">{ch.label}</span>
                    <span className="font-mono tabular-nums text-[#41484a] dark:text-[#9eb5bd]">
                      {ch.accuracy}% ({ch.count} {ch.count === 1 ? 'Q' : 'Qs'})
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#e5eeff] dark:bg-[#163645] overflow-hidden">
                    <div
                      style={{ width: `${ch.accuracy}%` }}
                      className={`h-full rounded-full ${
                        ch.accuracy >= 75 ? 'bg-[#006a61] dark:bg-[#6bd8cb]' : ch.accuracy >= 55 ? 'bg-[#db8c00]' : 'bg-[#ba1a1a]'
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* SVG Radar / Competency Polygon */}
          <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Competency Radar</h2>
            {radarAxes.length >= 3 ? (
              <svg viewBox="0 0 260 220" className="w-full max-w-[280px] mx-auto" aria-label="Competency radar chart">
                {[0.25, 0.5, 0.75, 1].map((r) => (
                  <circle key={r} cx="130" cy="110" r={72 * r} fill="none" stroke="currentColor" className="text-[#dce9ff] dark:text-[#1c4252]" />
                ))}
                <polygon
                  points={radarAxes
                    .map((ax, i) => {
                      const angle = (Math.PI * 2 * i) / radarAxes.length - Math.PI / 2;
                      const rad = (ax.accuracy / 100) * 72;
                      return `${130 + Math.cos(angle) * rad},${110 + Math.sin(angle) * rad}`;
                    })
                    .join(' ')}
                  fill="rgba(0, 106, 97, 0.24)"
                  stroke="#006a61"
                  strokeWidth="2"
                />
                {radarAxes.map((ax, i) => {
                  const angle = (Math.PI * 2 * i) / radarAxes.length - Math.PI / 2;
                  const x = 130 + Math.cos(angle) * 90;
                  const y = 110 + Math.sin(angle) * 90;
                  return (
                    <text
                      key={ax.label}
                      x={x}
                      y={y}
                      textAnchor="middle"
                      className="fill-[#41484a] dark:fill-[#9eb5bd] text-[9px] font-medium"
                    >
                      {ax.label.slice(0, 14)} ({ax.accuracy}%)
                    </text>
                  );
                })}
              </svg>
            ) : (
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">More attempts across subjects needed for radar plot.</p>
            )}
          </div>
        </div>

        {/* Difficulty, Bloom, Type Breakdown */}
        <div className="grid md:grid-cols-3 gap-4">
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-2 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">By Difficulty</h3>
            {profileStats.byDifficulty.map((d) => (
              <div key={d.label} className="flex justify-between text-xs">
                <span className="text-[#41484a] dark:text-[#9eb5bd]">{d.label}</span>
                <span className="font-mono font-semibold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">{d.accuracy}%</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-2 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">By Bloom Level</h3>
            {profileStats.byBloom.map((d) => (
              <div key={d.label} className="flex justify-between text-xs">
                <span className="text-[#41484a] dark:text-[#9eb5bd]">{d.label}</span>
                <span className="font-mono font-semibold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">{d.accuracy}%</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-2 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">By Question Type</h3>
            {profileStats.byType.map((d) => (
              <div key={d.label} className="flex justify-between text-xs">
                <span className="text-[#41484a] dark:text-[#9eb5bd]">{d.label}</span>
                <span className="font-mono font-semibold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">{d.accuracy}%</span>
              </div>
            ))}
          </div>
        </div>

        {/* Attempt Log */}
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Attempt Log &amp; Parameters</h2>
          <div className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
            {profileAttempts.map((att) => {
              const actSummary = att.activitySummary || summarizeQuizActivities(att.activities || []);
              const stageBreakdown = computeStageBreakdown(att.answers);
              return (
                <div key={att.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#00242b] dark:text-[#eaf1ff]">{att.quizTitle}</p>
                      <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                        {new Date(att.createdAt).toLocaleDateString()} · Source: {att.source} · Diff: {att.params.difficulty} · Bloom: {att.params.bloomLevel}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          actSummary.totalFlaggedEvents > 0
                            ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                            : 'bg-[#86f2e4]/40 dark:bg-[#005049]/50 text-[#005049] dark:text-[#86f2e4]'
                        }`}
                      >
                        {actSummary.totalFlaggedEvents} activity flags
                      </span>
                      <span className="font-mono text-sm font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
                        {att.score}/{att.maxScore} ({att.accuracy}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedAttemptId(expandedAttemptId === att.id ? null : att.id)}
                        className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb] hover:underline no-print"
                      >
                        {expandedAttemptId === att.id ? 'Hide Details' : 'Inspect Answers & Activity'}
                      </button>
                    </div>
                  </div>
                  {expandedAttemptId === att.id && (
                    <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 space-y-3 text-xs">
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="rounded-lg bg-white dark:bg-[#0d212b] p-2.5 space-y-1">
                          <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">Stage Breakdown</p>
                          <div className="grid grid-cols-3 gap-2 text-[11px]">
                            {stageBreakdown.map((sb) => (
                              <div key={sb.stage}>
                                <p className="text-[#41484a] dark:text-[#9eb5bd]">{sb.stage}</p>
                                <p className="font-mono font-bold">
                                  {sb.attempted > 0 ? `${sb.correct}/${sb.attempted} (${sb.accuracy}%)` : '—'}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="rounded-lg bg-white dark:bg-[#0d212b] p-2.5 space-y-1">
                          <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">Noticed Activities</p>
                          <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd]">
                            Tab switches: {actSummary.tabSwitches} · Focus loss: {actSummary.windowBlurs} · Fullscreen exits: {actSummary.fullscreenExits} · Copy: {actSummary.copyAttempts}
                          </p>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {att.answers.map((ans, idx) => (
                          <div key={ans.questionId} className="flex items-center justify-between gap-2">
                            <span className="truncate text-[#0b1c30] dark:text-[#eaf1ff]">
                              Q{idx + 1}{ans.stage ? ` [${ans.stage}]` : ''}. {ans.questionText || ans.topic} ({ans.chapter} · {ans.difficulty})
                            </span>
                            <span className={`font-mono font-semibold shrink-0 ${ans.correct ? 'text-[#006a61] dark:text-[#6bd8cb]' : 'text-[#ba1a1a]'}`}>
                              {ans.correct ? 'Correct' : 'Wrong'} · {ans.timeSpentSec}s
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Bell curve computation for Standing view
  const avgScore = studentStandingSummary.cohortAvgAcc;
  const targetScore = studentStandingSummary.targetEntry?.avgAcc ?? avgScore;
  const bellX = (pct: number) => 20 + (Math.max(0, Math.min(100, pct)) / 100) * 280;
  const avgMarkerX = bellX(avgScore);
  const targetMarkerX = bellX(targetScore);
  const bellY = (pct: number) => {
    const z = (pct - 50) / 22;
    return 80 - 58 * Math.exp(-0.5 * z * z);
  };

  const targetEntry = studentStandingSummary.targetEntry;
  const filteredRosterCards = studentStandingSummary.roster.filter((item) => {
    if (rosterFilter === 'all') return true;
    return item.status === rosterFilter;
  });

  return (
    <div className="space-y-6">
      {/* Header + Academic Intelligence Segmented Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb] flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" />
            Academic Intelligence
          </p>
          <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5">
            Analytics &amp; Bloom&apos;s Cognitive Matrix
          </h1>
          <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
            Real-time cohort bell curve standing, Bloom level mastery, and clinical diagnostic drills.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="p-1 rounded-xl bg-[#e5eeff] dark:bg-[#102a36] flex items-center shadow-xs">
            <button
              type="button"
              onClick={() => setRoleViewMode('student')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold flex items-center gap-1.5 transition-all ${
                roleViewMode === 'student'
                  ? 'bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] shadow-xs'
                  : 'text-[#41484a] dark:text-[#9eb5bd]'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              My Standing
            </button>
            <button
              type="button"
              onClick={() => setRoleViewMode('staff')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-display font-semibold flex items-center gap-1.5 transition-all ${
                roleViewMode === 'staff'
                  ? 'bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] shadow-xs'
                  : 'text-[#41484a] dark:text-[#9eb5bd]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Staff / Class View
            </button>
          </div>
          {isStaff && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#e5eeff] dark:hover:bg-[#163645]"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#e5eeff] dark:hover:bg-[#163645]"
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </button>
            </>
          )}
        </div>
      </div>

      {/* SECTION 1: Individual vs Cohort Standing (Screen 3 Student Standing & Bell Curve) */}
      {(roleViewMode === 'student' || !isStaff) && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
                  Coverage
                </span>
                <span className="px-2 py-0.5 rounded bg-[#e5eeff] dark:bg-[#163645] text-[#006a61] dark:text-[#6bd8cb] font-mono text-[10px] font-bold">
                  {targetEntry ? `${targetEntry.completedTopics}/${targetEntry.totalTopics} Done` : '0/0'}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
                  {targetEntry?.completionPct ?? 0}%
                </span>
                <span className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                  {targetEntry && targetEntry.completionPct >= studentStandingSummary.cohortAvgCoverage
                    ? `+${targetEntry.completionPct - studentStandingSummary.cohortAvgCoverage}% vs avg`
                    : `${(targetEntry?.completionPct ?? 0) - studentStandingSummary.cohortAvgCoverage}% vs avg`}
                </span>
              </div>
              <div className="w-full bg-[#e5eeff] dark:bg-[#163645] h-2 rounded-full overflow-hidden">
                <div
                  className="bg-[#006a61] dark:bg-[#6bd8cb] h-full rounded-full transition-all duration-500"
                  style={{ width: `${targetEntry?.completionPct ?? 0}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
                  Class Rank
                </span>
                <Award className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" />
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
                  #{String(studentStandingSummary.rank).padStart(2, '0')}
                </span>
                <span className="text-xs font-mono text-[#41484a] dark:text-[#9eb5bd]">
                  / {studentStandingSummary.totalStudents}
                </span>
              </div>
              <span className="inline-flex w-fit px-2 py-0.5 rounded bg-[#86f2e4] dark:bg-[#005049] text-[#005049] dark:text-[#86f2e4] font-display text-[10px] font-bold">
                {targetEntry && targetEntry.avgAcc >= 90
                  ? 'STAR Tier'
                  : targetEntry && targetEntry.avgAcc >= 70
                    ? 'SPARK Tier'
                    : 'Cohort Standing'}
              </span>
            </div>

            <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#d3e4fe] dark:bg-[#1c4252] flex items-center justify-center text-[#00242b] dark:text-[#eaf1ff] shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd] block">
                  Avg Quiz Time
                </span>
                <span className="font-mono text-lg font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
                  {targetEntry?.avgTimeSec ? formatDurationCompact(targetEntry.avgTimeSec) : '0m 00s'}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#86f2e4]/40 dark:bg-[#005049]/50 flex items-center justify-center text-[#006a61] dark:text-[#6bd8cb] shrink-0">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd] block">
                  Accuracy Rate
                </span>
                <span className="font-mono text-lg font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">
                  {targetEntry?.avgAcc ?? 0}%
                </span>
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            {/* Cohort Bell Curve Placement SVG */}
            <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                    Cohort Bell Curve Placement
                  </h2>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                    {institute.name} · {allSubjects[0] || 'Core Curriculum'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                </span>
              </div>

              <div className="pt-2">
                {(() => {
                  const labelsClose = Math.abs(targetMarkerX - avgMarkerX) < 88;
                  const avgAnchor = avgMarkerX < 75 ? 'start' : avgMarkerX > 245 ? 'end' : 'middle';
                  const stuAnchor = targetMarkerX < 75 ? 'start' : targetMarkerX > 245 ? 'end' : 'middle';
                  const avgY = bellY(avgScore);
                  const stuY = bellY(targetScore);
                  const stuLabelY = Math.max(12, stuY - 11);
                  const avgLabelY = labelsClose
                    ? Math.min(104, avgY + 18)
                    : Math.max(12, avgY - 10);
                  return (
                    <svg className="w-full h-32 overflow-visible" fill="none" viewBox="0 0 320 110">
                      <line stroke="#d3e4fe" strokeDasharray="2 3" strokeWidth="1.5" x1="20" x2="300" y1="80" y2="80" />
                      <path
                        d="M 20 80 Q 80 80, 110 60 T 160 20 T 210 60 Q 240 80, 300 80"
                        fill="none"
                        stroke="#a5cdd8"
                        strokeLinecap="round"
                        strokeWidth="2.5"
                      />
                      <path
                        d="M 20 80 Q 80 80, 110 60 T 160 20 T 210 60 Q 240 80, 300 80 L 300 80 L 20 80 Z"
                        fill="url(#clinicalBellGrad)"
                        opacity="0.35"
                      />
                      <defs>
                        <linearGradient id="clinicalBellGrad" x1="160" x2="160" y1="20" y2="80" gradientUnits="userSpaceOnUse">
                          <stop stopColor="#6bd8cb" stopOpacity="0.8" />
                          <stop stopColor="#f8f9ff" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      {/* Cohort Avg Marker */}
                      <line
                        stroke="#71787a"
                        strokeDasharray="3 3"
                        strokeWidth="1.5"
                        x1={avgMarkerX}
                        x2={avgMarkerX}
                        y1={avgY}
                        y2="80"
                      />
                      <circle cx={avgMarkerX} cy={avgY} fill="#71787a" r="3.5" />
                      <text
                        x={avgMarkerX}
                        y={avgLabelY}
                        textAnchor={avgAnchor}
                        fill="#71787a"
                        fontFamily="'Plus Jakarta Sans'"
                        fontSize="9"
                        fontWeight="600"
                      >
                        Class Avg ({avgScore}%)
                      </text>
                      {/* Student Current Marker */}
                      <line
                        stroke="#006a61"
                        strokeWidth="2"
                        x1={targetMarkerX}
                        x2={targetMarkerX}
                        y1={stuY}
                        y2="80"
                      />
                      <circle cx={targetMarkerX} cy={stuY} fill="#006a61" r="5" />
                      <circle cx={targetMarkerX} cy={stuY} fill="#ffffff" r="2.2" />
                      <text
                        x={targetMarkerX}
                        y={stuLabelY}
                        textAnchor={stuAnchor}
                        className="fill-[#00242b] dark:fill-[#eaf1ff]"
                        fontFamily="'Plus Jakarta Sans'"
                        fontSize="10"
                        fontWeight="700"
                      >
                        You ({targetScore}%)
                      </text>
                    </svg>
                  );
                })()}
                <div className="flex justify-between items-center text-[#41484a] dark:text-[#9eb5bd] font-display text-[10px] font-bold pt-1">
                  <span>0% Basics</span>
                  <span>50% Baseline</span>
                  <span>100% Mastery</span>
                </div>
              </div>

              {/* Prescriptive Action Engine Card (#00242b) */}
              <div className="relative rounded-xl overflow-hidden bg-[#00242b] p-5 text-white shadow-md">
                <Microscope className="w-24 h-24 text-white/10 absolute -right-4 -bottom-4 pointer-events-none" />
                <div className="relative z-10 space-y-2.5">
                  <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[#6bd8cb]">
                    Prescriptive Action Engine
                  </span>
                  <h3 className="font-display text-base font-bold">
                    Focus on {studentStandingSummary.weakestBloom?.bloomLevel || 'Analyze'} &amp;{' '}
                    {chapterBreakdown[0]?.chapter || 'Core Concepts'}
                  </h3>
                  <p className="text-xs text-[#a5cdd8] leading-relaxed">
                    Your {studentStandingSummary.weakestBloom?.bloomLevel || 'Analyze'} accuracy is currently{' '}
                    {studentStandingSummary.weakestBloom?.accuracy ?? 0}%. Launch a targeted diagnostic quiz to strengthen this cognitive level.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (onStartTargetedDrill) onStartTargetedDrill();
                      else onNavigate?.('quiz_studio');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#006a61] hover:bg-[#005049] text-white text-xs font-display font-semibold transition-colors"
                  >
                    <span>Launch Targeted Diagnostic Drill</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Bloom's Cognitive Matrix Dual-Track Bars */}
            <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                    Bloom&apos;s Cognitive Matrix
                  </h2>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                    Student mastery (emerald-teal) overlaid against cohort average (ice-cyan)
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {studentStandingSummary.targetBloom.map((tb, idx) => {
                  const cb = studentStandingSummary.cohortBloom[idx];
                  const myAcc = tb.attempted > 0 ? tb.accuracy : 0;
                  const cohortAcc = cb && cb.attempted > 0 ? cb.accuracy : 0;
                  const diff = myAcc - cohortAcc;
                  const isAttention = tb.attempted > 0 && myAcc < 70;
                  return (
                    <div key={tb.bloomLevel} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff] truncate">
                            {tb.bloomLevel}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#e5eeff] dark:bg-[#163645] text-[#41484a] dark:text-[#9eb5bd] font-display text-[10px] font-bold">
                            Level {idx + 1}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-sm font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
                            {tb.attempted > 0 ? `${myAcc}%` : '—'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded font-display text-[10px] font-bold ${
                              tb.attempted === 0
                                ? 'bg-[#e5eeff] dark:bg-[#163645] text-[#41484a] dark:text-[#9eb5bd]'
                                : isAttention
                                  ? 'bg-[#ffdad6] dark:bg-[#93000a]/40 text-[#93000a] dark:text-[#ffdad6]'
                                  : 'bg-[#86f2e4] dark:bg-[#005049] text-[#005049] dark:text-[#86f2e4]'
                            }`}
                          >
                            {tb.attempted === 0
                              ? 'Pending'
                              : isAttention
                                ? 'Attention'
                                : myAcc >= 85
                                  ? 'Strong'
                                  : 'Proficient'}
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd]">
                        {BLOOM_DESCRIPTIONS[tb.bloomLevel]}
                      </p>
                      <div className="w-full bg-[#e5eeff] dark:bg-[#163645] h-3 rounded-full relative overflow-hidden">
                        <div
                          className="bg-[#a5cdd8] dark:bg-[#3d646e] h-full absolute left-0 top-0 rounded-full"
                          style={{ width: `${cohortAcc}%` }}
                          title={`Cohort Avg: ${cohortAcc}%`}
                        />
                        <div
                          className={`h-full absolute left-0 top-0 rounded-full transition-all duration-700 ${
                            isAttention ? 'bg-[#db8c00]' : 'bg-[#006a61] dark:bg-[#6bd8cb]'
                          }`}
                          style={{ width: `${myAcc}%` }}
                          title={`You: ${myAcc}%`}
                        />
                      </div>
                      <div className="flex justify-between font-display text-[10px] font-bold text-[#41484a] dark:text-[#9eb5bd]">
                        <span>Cohort Avg: {cohortAcc}%</span>
                        <span className={diff >= 0 ? 'text-[#006a61] dark:text-[#6bd8cb]' : 'text-[#db8c00]'}>
                          {diff >= 0 ? `+${diff}% differential` : `${diff}% vs cohort`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: Staff / Class View (Roster Cards, Multi-Parameter Filters, Heatmap & Attempt Logs) */}
      {(roleViewMode === 'staff' || !isStaff) && (
        <div className="space-y-6">
          {/* Class Sessional Roster Snapshot */}
          {roleViewMode === 'staff' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
                    Class Sessional Roster
                  </h2>
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                    Click any student card to open their individual diagnostic report
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-[#ffdad6] dark:bg-[#93000a]/40 text-[#93000a] dark:text-[#ffdad6] font-display text-xs font-bold inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {studentStandingSummary.roster.filter((r) => r.status === 'at-risk').length} At-Risk
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {([
                  { id: 'all', label: `All (${studentStandingSummary.roster.length})` },
                  { id: 'at-risk', label: `At Risk (<50%)` },
                  { id: 'proficient', label: `Proficient (50–89%)` },
                  { id: 'top', label: `Top Scorers (90%+)` },
                ] as const).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setRosterFilter(pill.id)}
                    className={`px-3 py-1.5 rounded-lg font-display text-xs font-semibold transition-colors ${
                      rosterFilter === pill.id
                        ? 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26]'
                        : 'bg-[#e5eeff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd] hover:bg-[#dce9ff]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredRosterCards.slice(0, 9).map((item) => {
                  const isRisk = item.status === 'at-risk';
                  const isTop = item.status === 'top';
                  return (
                    <button
                      key={item.stu.uid}
                      type="button"
                      onClick={() => setSelectedStudentId(item.stu.uid)}
                      className="text-left p-4 rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] hover:bg-[#eff4ff] dark:hover:bg-[#102a36] transition-colors space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-full flex items-center justify-center font-display text-xs font-bold shrink-0 ${
                              isRisk
                                ? 'bg-[#ffdad6] text-[#93000a]'
                                : isTop
                                  ? 'bg-[#86f2e4] text-[#005049]'
                                  : 'bg-[#d3e4fe] text-[#00242b]'
                            }`}
                          >
                            {item.stu.fullName.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff] truncate">
                              {item.stu.fullName}
                            </p>
                            <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] flex items-center gap-1">
                              {isRisk ? (
                                <span className="text-[#ba1a1a] font-semibold inline-flex items-center gap-1">
                                  <Flag className="w-3 h-3" /> Flagged Intervention
                                </span>
                              ) : isTop ? (
                                <span className="text-[#006a61] dark:text-[#6bd8cb] font-semibold">
                                  STAR Clan Mastery
                                </span>
                              ) : (
                                'On Schedule · Proficient'
                              )}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold shrink-0 ${
                            isRisk
                              ? 'bg-[#ffdad6] text-[#93000a]'
                              : isTop
                                ? 'bg-[#86f2e4] text-[#005049]'
                                : 'bg-[#e5eeff] dark:bg-[#163645] text-[#006a61] dark:text-[#6bd8cb]'
                          }`}
                        >
                          {item.completionPct}% Done
                        </span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] space-y-1.5">
                        <div className="flex justify-between text-[11px] font-display font-bold">
                          <span className="text-[#41484a] dark:text-[#9eb5bd]">Overall Accuracy</span>
                          <span className={isRisk ? 'text-[#ba1a1a]' : 'text-[#006a61] dark:text-[#6bd8cb]'}>
                            {item.avgAcc}%
                          </span>
                        </div>
                        <div className="w-full bg-[#dce9ff] dark:bg-[#1c4252] h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${isRisk ? 'bg-[#ba1a1a]' : 'bg-[#006a61] dark:bg-[#6bd8cb]'}`}
                            style={{ width: `${item.avgAcc}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {roleViewMode === 'staff' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 no-print">
                <h2 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Institute Diagnostic Filters &amp; Mastery Heatmap
                </h2>
                <button
                  type="button"
                  onClick={() => handleGenerateAiInsight('batch')}
                  disabled={aiLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiLoading ? 'Analyzing...' : 'AI Batch Diagnostic'}
                </button>
              </div>

              {aiInsight && (
                <div className="rounded-xl bg-[#e5eeff] dark:bg-[#163645] p-5 text-sm text-[#00242b] dark:text-[#eaf1ff]">
                  <p className="text-xs font-display font-bold text-[#006a61] dark:text-[#6bd8cb] mb-1">
                    AI Batch Summary
                  </p>
                  {aiInsight}
                </div>
              )}

              {/* Multi-Parameter Filters */}
              <div className="no-print rounded-xl bg-white dark:bg-[#0d212b] p-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                <select aria-label="Filter Batch" value={filterBatch} onChange={(e) => setFilterBatch(e.target.value)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Batches</option>
                  {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <select aria-label="Filter Student" value={filterStudent} onChange={(e) => setFilterStudent(e.target.value)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Students</option>
                  {batchFilteredStudents.map((s) => <option key={s.uid} value={s.uid}>{s.fullName}</option>)}
                </select>
                <select aria-label="Filter Subject" value={filterSubject} onChange={(e) => setFilterSubject(e.target.value)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Subjects</option>
                  {allSubjects.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <select aria-label="Filter Chapter" value={filterChapter} onChange={(e) => setFilterChapter(e.target.value)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Chapters</option>
                  {allChapters.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select aria-label="Filter Difficulty" value={filterDiff} onChange={(e) => setFilterDiff(e.target.value as 'all' | DifficultyLevel)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Difficulties</option>
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
                <select aria-label="Filter Question Type" value={filterType} onChange={(e) => setFilterType(e.target.value as 'all' | QuestionType)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Question Types</option>
                  <option value="MCQ">MCQ</option>
                  <option value="Integers">Integers</option>
                  <option value="True/False">True/False</option>
                  <option value="Fill in the blank">Fill in the blank</option>
                  <option value="Short answer">Short answer</option>
                  <option value="Match the following">Match the following</option>
                </select>
                <select aria-label="Filter Bloom Level" value={filterBloom} onChange={(e) => setFilterBloom(e.target.value as 'all' | BloomLevel)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Bloom Levels</option>
                  <option value="Remember">Remember</option>
                  <option value="Understand">Understand</option>
                  <option value="Apply">Apply</option>
                  <option value="Analyze">Analyze</option>
                  <option value="Evaluate">Evaluate</option>
                </select>
                <select aria-label="Filter Quiz Source" value={filterSource} onChange={(e) => setFilterSource(e.target.value as 'all' | QuizSource)} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value="all">All Sources</option>
                  <option value="self">Self-Generated</option>
                  <option value="doc_topic">Teacher Doc Topics</option>
                  <option value="assignment">Assignment</option>
                  <option value="battle">Battle Room</option>
                </select>
                <select aria-label="Filter Date Range" value={filterDays} onChange={(e) => setFilterDays(Number(e.target.value))} className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-2 text-[#00242b] dark:text-[#eaf1ff]">
                  <option value={7}>Last 7 Days</option>
                  <option value={30}>Last 30 Days</option>
                  <option value={90}>Last 90 Days</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setFilterBatch('all');
                    setFilterStudent('all');
                    setFilterSubject('all');
                    setFilterChapter('all');
                    setFilterDiff('all');
                    setFilterType('all');
                    setFilterBloom('all');
                    setFilterSource('all');
                    setFilterDays(90);
                  }}
                  className="rounded-lg bg-[#e5eeff] dark:bg-[#163645] px-2.5 py-2 font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] transition-colors"
                >
                  Reset Filters
                </button>
              </div>

              {/* Parameter Insights Strip */}
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Filtered Class Average</p>
                  <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">{classAverage}%</p>
                  <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] mt-1">{filteredAttempts.length} matching attempts</p>
                </div>
                <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Hardest Difficulty</p>
                  {(() => {
                    const sorted = [...difficultyBreakdown].filter((d) => d.count > 0).sort((a, b) => a.accuracy - b.accuracy);
                    const hardest = sorted[0];
                    return (
                      <>
                        <p className="font-display text-xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1">{hardest ? hardest.label : '—'}</p>
                        <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] mt-1">{hardest ? `${hardest.accuracy}% accuracy` : 'No data'}</p>
                      </>
                    );
                  })()}
                </div>
                <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Chapter Needing Re-Teaching</p>
                  <p className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 truncate">{chapterBreakdown[0]?.chapter || '—'}</p>
                  <p className="text-[11px] text-[#ba1a1a] mt-1">
                    {chapterBreakdown[0] ? `${chapterBreakdown[0].accuracy}% class accuracy` : 'No data'}
                  </p>
                </div>
                <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                  <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Active Alerts</p>
                  <p className="font-mono text-2xl font-bold mt-1 tabular-nums text-[#db8c00]">{alerts.length}</p>
                  <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] mt-1">15%+ drops &amp; 7d+ inactive</p>
                </div>
              </div>

              {/* Chapter-wise Heatmap */}
              <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                    Chapter-Wise Mastery Heatmap
                  </h2>
                  <span className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                    Click any student to open their full performance profile
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#e5eeff] dark:border-[#163645] text-[#41484a] dark:text-[#9eb5bd]">
                        <th className="py-2.5 pr-4">Student</th>
                        {heatmapChapters.map((ch) => (
                          <th key={ch} className="py-2.5 px-2 text-center max-w-[120px] truncate">{ch}</th>
                        ))}
                        <th className="py-2.5 pl-4 text-right">Overall Avg</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
                      {batchFilteredStudents.map((stu) => {
                        const stuAtts = filteredAttempts.filter((a) => a.userId === stu.uid);
                        const avg = stuAtts.length
                          ? Math.round(stuAtts.reduce((s, a) => s + a.accuracy, 0) / stuAtts.length)
                          : null;
                        return (
                          <tr key={stu.uid} className="hover:bg-[#eff4ff] dark:hover:bg-[#102a36]">
                            <td className="py-2.5 pr-4 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setSelectedStudentId(stu.uid)}
                                className="font-semibold text-[#006a61] dark:text-[#6bd8cb] hover:underline text-left"
                              >
                                {stu.fullName}
                              </button>
                              <span className="block text-[10px] font-mono text-[#41484a] dark:text-[#9eb5bd]">{stu.studentId}</span>
                            </td>
                            {heatmapChapters.map((ch) => {
                              const val = getCellAccuracy(stu.uid, ch);
                              const bg =
                                val === null
                                  ? 'bg-[#eff4ff] dark:bg-[#102a36] text-[#71787a]'
                                  : val >= 75
                                    ? 'bg-[#86f2e4]/45 dark:bg-[#005049]/60 text-[#005049] dark:text-[#86f2e4]'
                                    : val >= 55
                                      ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                                      : 'bg-[#ffdad6] dark:bg-[#93000a]/40 text-[#93000a] dark:text-[#ffdad6]';
                              return (
                                <td key={ch} className="py-1.5 px-1.5 text-center">
                                  <span className={`inline-block w-14 py-1 rounded font-mono font-semibold tabular-nums ${bg}`}>
                                    {val === null ? '—' : `${val}%`}
                                  </span>
                                </td>
                              );
                            })}
                            <td className="py-2.5 pl-4 text-right font-mono font-bold tabular-nums text-[#00242b] dark:text-[#eaf1ff]">
                              {avg === null ? '—' : `${avg}%`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Filtered Attempt Table */}
              <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
                <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Filtered Attempts ({filteredAttempts.length})
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#e5eeff] dark:border-[#163645] text-[#41484a] dark:text-[#9eb5bd]">
                        <th className="py-2 pr-4">Student</th>
                        <th className="py-2 pr-4">Quiz</th>
                        <th className="py-2 pr-4">Subject / Chapter</th>
                        <th className="py-2 pr-4">Source</th>
                        <th className="py-2 pr-4">Difficulty</th>
                        <th className="py-2 pr-4">Noticed Activity</th>
                        <th className="py-2 pr-4 text-right">Score</th>
                        <th className="py-2 pr-4 text-right">Accuracy</th>
                        <th className="py-2 text-right no-print">Report</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
                      {filteredAttempts.slice(0, 25).map((att: Attempt) => {
                        const stu = users.find((u) => u.uid === att.userId);
                        const actSummary = att.activitySummary || summarizeQuizActivities(att.activities || []);
                        const stageBreakdown = computeStageBreakdown(att.answers);
                        const isExpanded = expandedAttemptId === att.id;
                        return (
                          <React.Fragment key={att.id}>
                            <tr>
                              <td className="py-2.5 pr-4 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setSelectedStudentId(att.userId)}
                                  className="font-semibold text-[#006a61] dark:text-[#6bd8cb] hover:underline"
                                >
                                  {stu?.fullName || att.userId}
                                </button>
                              </td>
                              <td className="py-2.5 pr-4 max-w-[220px] truncate text-[#00242b] dark:text-[#eaf1ff]">
                                {att.quizTitle}
                              </td>
                              <td className="py-2.5 pr-4 whitespace-nowrap text-[#41484a] dark:text-[#9eb5bd]">
                                {att.params.subject} · {att.params.chapter}
                              </td>
                              <td className="py-2.5 pr-4 capitalize">{att.source}</td>
                              <td className="py-2.5 pr-4">{att.params.difficulty}</td>
                              <td className="py-2.5 pr-4 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                                    actSummary.totalFlaggedEvents > 0
                                      ? 'bg-[#ffddb8] dark:bg-[#4d2e00] text-[#653e00] dark:text-[#ffb95f]'
                                      : 'bg-[#86f2e4]/40 dark:bg-[#005049]/50 text-[#005049] dark:text-[#86f2e4]'
                                  }`}
                                >
                                  {actSummary.totalFlaggedEvents} noticed
                                </span>
                              </td>
                              <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{att.score}/{att.maxScore}</td>
                              <td className="py-2.5 pr-4 text-right font-mono font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
                                {att.accuracy}%
                              </td>
                              <td className="py-2.5 text-right whitespace-nowrap no-print">
                                <button
                                  type="button"
                                  onClick={() => setExpandedAttemptId(isExpanded ? null : att.id)}
                                  className="text-[#006a61] dark:text-[#6bd8cb] hover:underline font-semibold"
                                >
                                  {isExpanded ? 'Hide' : 'Inspect'}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr>
                                <td colSpan={9} className="p-3 bg-[#eff4ff] dark:bg-[#102a36]">
                                  <div className="grid md:grid-cols-2 gap-3 text-xs">
                                    <div className="rounded-lg bg-white dark:bg-[#0d212b] p-3 space-y-1.5">
                                      <p className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">
                                        Progressive Stage Performance
                                      </p>
                                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                                        {stageBreakdown.map((sb) => (
                                          <div key={sb.stage} className="rounded bg-[#eff4ff] dark:bg-[#102a36] p-2">
                                            <p className="text-[#41484a] dark:text-[#9eb5bd]">{sb.stage}</p>
                                            <p className="font-mono font-bold text-[#00242b] dark:text-[#eaf1ff]">
                                              {sb.attempted > 0 ? `${sb.correct}/${sb.attempted} (${sb.accuracy}%)` : '—'}
                                            </p>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                    <div className="rounded-lg bg-white dark:bg-[#0d212b] p-3 space-y-1.5">
                                      <p className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">
                                        Noticed Quiz Activities
                                      </p>
                                      <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd]">
                                        Tab switches: <strong>{actSummary.tabSwitches}</strong> · Focus loss:{' '}
                                        <strong>{actSummary.windowBlurs}</strong> · Fullscreen exits:{' '}
                                        <strong>{actSummary.fullscreenExits}</strong> · Copy:{' '}
                                        <strong>{actSummary.copyAttempts}</strong>
                                      </p>
                                      {att.activities && att.activities.length > 0 ? (
                                        <ul className="space-y-0.5 text-[11px] text-[#db8c00] max-h-24 overflow-y-auto">
                                          {att.activities.map((ev) => (
                                            <li key={ev.id}>
                                              {new Date(ev.timestamp).toLocaleTimeString()} — {ev.label}
                                              {ev.questionIndex ? ` (Q${ev.questionIndex})` : ''}
                                            </li>
                                          ))}
                                        </ul>
                                      ) : (
                                        <p className="text-[11px] text-[#006a61] dark:text-[#6bd8cb]">
                                          No unusual activity noticed.
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
