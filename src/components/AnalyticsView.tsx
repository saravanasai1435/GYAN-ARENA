import React, { useMemo, useState } from 'react';
import { Download, Printer, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Attempt, BloomLevel, DifficultyLevel, QuestionType, QuizSource } from '../types';
import { downloadCsvFile, exportRowsToCsv } from '../utils/csvAndExport';
import {
  computeStageBreakdown,
  detectPerformanceAlerts,
  summarizeQuizActivities,
} from '../utils/quizScoring';
import { safeFetchJson } from '../utils/safeJson';

export const AnalyticsView: React.FC = () => {
  const { institute, users, batches, attempts, addToast } = useApp();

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
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <div>
            <button
              type="button"
              onClick={() => {
                setSelectedStudentId(null);
                setAiInsight('');
              }}
              className="text-xs font-medium text-blue-800 dark:text-blue-400 hover:underline mb-1"
            >
              ← Back to Institute Analytics
            </button>
            <h1 className="font-display text-2xl font-bold">
              {profileStudent.fullName} · <span className="font-mono text-lg">{profileStudent.studentId}</span>
            </h1>
            <p className="text-xs text-slate-500">
              {profileStudent.batchIds.map((id) => batches.find((b) => b.id === id)?.name || id).join(', ')} · Streak {profileStudent.streak}d · {profileStudent.xp} XP
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleGenerateAiInsight('student')}
              disabled={aiLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {aiLoading ? 'Analyzing...' : 'AI Progress Insight'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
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
          <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 p-5 text-sm text-slate-800 dark:text-slate-200">
            <p className="text-xs font-semibold text-blue-800 dark:text-blue-400 mb-1">AI Diagnostic Summary</p>
            {aiInsight}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Overall Average</p>
            <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{profileStats.avg}%</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Total Attempts</p>
            <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{profileAttempts.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Time Spent</p>
            <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{profileStats.totalMinutes} min</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <p className="text-xs text-slate-500">Last Active</p>
            <p className="font-mono text-sm font-semibold mt-2">
              {profileAttempts[0] ? new Date(profileAttempts[0].createdAt).toLocaleDateString() : 'Never'}
            </p>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Chapter Accuracy Bar Chart */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-semibold">Accuracy by Chapter (Weakest to Strongest)</h2>
            <div className="space-y-3">
              {profileStats.byChapter.map((ch) => (
                <div key={ch.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium truncate">{ch.label}</span>
                    <span className="font-mono tabular-nums">{ch.accuracy}% ({ch.count} {ch.count === 1 ? 'Q' : 'Qs'})</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      style={{ width: `${ch.accuracy}%` }}
                      className={`h-full rounded-full ${
                        ch.accuracy >= 75 ? 'bg-emerald-600' : ch.accuracy >= 55 ? 'bg-amber-600' : 'bg-red-600'
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* SVG Radar / Competency Polygon */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-semibold">Competency Radar</h2>
            {radarAxes.length >= 3 ? (
              <svg viewBox="0 0 260 220" className="w-full max-w-[280px] mx-auto" aria-label="Competency radar chart">
                {[0.25, 0.5, 0.75, 1].map((r) => (
                  <circle key={r} cx="130" cy="110" r={72 * r} fill="none" stroke="currentColor" className="text-slate-200 dark:text-slate-800" />
                ))}
                <polygon
                  points={radarAxes
                    .map((ax, i) => {
                      const angle = (Math.PI * 2 * i) / radarAxes.length - Math.PI / 2;
                      const rad = (ax.accuracy / 100) * 72;
                      return `${130 + Math.cos(angle) * rad},${110 + Math.sin(angle) * rad}`;
                    })
                    .join(' ')}
                  fill="rgba(30, 64, 175, 0.22)"
                  stroke="#1E40AF"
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
                      className="fill-slate-600 dark:fill-slate-300 text-[9px] font-medium"
                    >
                      {ax.label.slice(0, 14)} ({ax.accuracy}%)
                    </text>
                  );
                })}
              </svg>
            ) : (
              <p className="text-xs text-slate-500">More attempts across subjects needed for radar plot.</p>
            )}
          </div>
        </div>

        {/* Difficulty, Bloom, Type Breakdown + Trend */}
        <div className="grid md:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <h3 className="font-display text-sm font-semibold">By Difficulty</h3>
            {profileStats.byDifficulty.map((d) => (
              <div key={d.label} className="flex justify-between text-xs">
                <span>{d.label}</span>
                <span className="font-mono font-semibold tabular-nums">{d.accuracy}%</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <h3 className="font-display text-sm font-semibold">By Bloom Level</h3>
            {profileStats.byBloom.map((d) => (
              <div key={d.label} className="flex justify-between text-xs">
                <span>{d.label}</span>
                <span className="font-mono font-semibold tabular-nums">{d.accuracy}%</span>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <h3 className="font-display text-sm font-semibold">By Question Type</h3>
            {profileStats.byType.map((d) => (
              <div key={d.label} className="flex justify-between text-xs">
                <span>{d.label}</span>
                <span className="font-mono font-semibold tabular-nums">{d.accuracy}%</span>
              </div>
            ))}
          </div>
        </div>

        {/* Full Attempt History with Parameter Drill-Down */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="font-display text-base font-semibold">Attempt Log & Parameters</h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {profileAttempts.map((att) => {
              const actSummary = att.activitySummary || summarizeQuizActivities(att.activities || []);
              const stageBreakdown = computeStageBreakdown(att.answers);
              return (
                <div key={att.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{att.quizTitle}</p>
                      <p className="text-xs text-slate-500">
                        {new Date(att.createdAt).toLocaleDateString()} · Source: {att.source} · Diff: {att.params.difficulty} · Bloom: {att.params.bloomLevel} · Negative: {att.params.negativeMarking ? `-${att.params.negativeValue}` : 'Off'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          actSummary.totalFlaggedEvents > 0
                            ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                            : 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {actSummary.totalFlaggedEvents} activity flags
                      </span>
                      <span className="font-mono text-sm font-bold tabular-nums">
                        {att.score}/{att.maxScore} ({att.accuracy}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedAttemptId(expandedAttemptId === att.id ? null : att.id)}
                        className="text-xs font-medium text-blue-800 dark:text-blue-400 hover:underline no-print"
                      >
                        {expandedAttemptId === att.id ? 'Hide Details' : 'Inspect Answers & Activity'}
                      </button>
                    </div>
                  </div>
                  {expandedAttemptId === att.id && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-3 space-y-3 text-xs">
                      <div className="grid sm:grid-cols-2 gap-3">
                        <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1">
                          <p className="font-semibold">Stage Breakdown</p>
                          <div className="grid grid-cols-3 gap-2 text-[11px]">
                            {stageBreakdown.map((sb) => (
                              <div key={sb.stage}>
                                <p className="text-slate-500">{sb.stage}</p>
                                <p className="font-mono font-bold">
                                  {sb.attempted > 0 ? `${sb.correct}/${sb.attempted} (${sb.accuracy}%)` : '—'}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                        <div className="rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-1">
                          <p className="font-semibold">Noticed Activities</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            Tab switches: {actSummary.tabSwitches} · Focus loss: {actSummary.windowBlurs} · Fullscreen exits: {actSummary.fullscreenExits} · Copy: {actSummary.copyAttempts}
                          </p>
                          {att.activities && att.activities.length > 0 && (
                            <ul className="text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5 max-h-24 overflow-y-auto">
                              {att.activities.map((ev) => (
                                <li key={ev.id}>
                                  {new Date(ev.timestamp).toLocaleTimeString()} — {ev.label}
                                  {ev.questionIndex ? ` (Q${ev.questionIndex})` : ''}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {att.answers.map((ans, idx) => (
                          <div key={ans.questionId} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              Q{idx + 1}{ans.stage ? ` [${ans.stage}]` : ''}. {ans.questionText || ans.topic} ({ans.chapter} · {ans.difficulty})
                            </span>
                            <span className={`font-mono font-semibold shrink-0 ${ans.correct ? 'text-emerald-700' : 'text-red-700'}`}>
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

  // --- Institute & Batch Analytics View ---
  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold">Institute Performance Analytics</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Filter every attempt by batch, subject, chapter, difficulty, Bloom level, question type, and source.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleGenerateAiInsight('batch')}
            disabled={aiLoading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {aiLoading ? 'Analyzing...' : 'AI Batch Diagnostic'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {aiInsight && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 p-5 text-sm text-slate-800 dark:text-slate-200">
          <p className="text-xs font-semibold text-blue-800 dark:text-blue-400 mb-1">AI Batch Summary</p>
          {aiInsight}
        </div>
      )}

      {/* Multi-Parameter Filters */}
      <div className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
        <select aria-label="Filter Batch" value={filterBatch} onChange={(e) => setFilterBatch(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Batches</option>
          {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select aria-label="Filter Student" value={filterStudent} onChange={(e) => setFilterStudent(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Students</option>
          {batchFilteredStudents.map((s) => <option key={s.uid} value={s.uid}>{s.fullName}</option>)}
        </select>
        <select aria-label="Filter Subject" value={filterSubject} onChange={(e) => setFilterSubject(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Subjects</option>
          {allSubjects.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select aria-label="Filter Chapter" value={filterChapter} onChange={(e) => setFilterChapter(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Chapters</option>
          {allChapters.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Filter Difficulty" value={filterDiff} onChange={(e) => setFilterDiff(e.target.value as 'all' | DifficultyLevel)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Difficulties</option>
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
        </select>
        <select aria-label="Filter Question Type" value={filterType} onChange={(e) => setFilterType(e.target.value as 'all' | QuestionType)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Question Types</option>
          <option value="MCQ">MCQ</option>
          <option value="Integers">Integers</option>
          <option value="True/False">True/False</option>
          <option value="Fill in the blank">Fill in the blank</option>
          <option value="Short answer">Short answer</option>
          <option value="Match the following">Match the following</option>
        </select>
        <select aria-label="Filter Bloom Level" value={filterBloom} onChange={(e) => setFilterBloom(e.target.value as 'all' | BloomLevel)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Bloom Levels</option>
          <option value="Remember">Remember</option>
          <option value="Understand">Understand</option>
          <option value="Apply">Apply</option>
          <option value="Analyze">Analyze</option>
          <option value="Evaluate">Evaluate</option>
        </select>
        <select aria-label="Filter Quiz Source" value={filterSource} onChange={(e) => setFilterSource(e.target.value as 'all' | QuizSource)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
          <option value="all">All Sources</option>
          <option value="self">Self-Generated</option>
          <option value="doc_topic">Teacher Doc Topics</option>
          <option value="assignment">Assignment</option>
          <option value="battle">Battle Room</option>
        </select>
        <select aria-label="Filter Date Range" value={filterDays} onChange={(e) => setFilterDays(Number(e.target.value))} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2">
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
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
        >
          Reset Filters
        </button>
      </div>

      {/* Parameter Insights Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Filtered Class Average</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{classAverage}%</p>
          <p className="text-[11px] text-slate-500 mt-1">{filteredAttempts.length} matching attempts</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Hardest Difficulty</p>
          {(() => {
            const sorted = [...difficultyBreakdown].filter((d) => d.count > 0).sort((a, b) => a.accuracy - b.accuracy);
            const hardest = sorted[0];
            return (
              <>
                <p className="font-display text-xl font-bold mt-1">{hardest ? hardest.label : '—'}</p>
                <p className="text-[11px] text-slate-500 mt-1">{hardest ? `${hardest.accuracy}% accuracy` : 'No data'}</p>
              </>
            );
          })()}
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Chapter Needing Re-Teaching</p>
          <p className="font-display text-base font-bold mt-1 truncate">{chapterBreakdown[0]?.chapter || '—'}</p>
          <p className="text-[11px] text-red-700 dark:text-red-400 mt-1">
            {chapterBreakdown[0] ? `${chapterBreakdown[0].accuracy}% class accuracy` : 'No data'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500">Active Alerts</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums text-amber-700 dark:text-amber-400">{alerts.length}</p>
          <p className="text-[11px] text-slate-500 mt-1">15%+ drops & 7d+ inactive</p>
        </div>
      </div>

      {/* Chapter-wise Heatmap (Students x Chapters) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Chapter-Wise Mastery Heatmap</h2>
          <span className="text-xs text-slate-500">Click any student to open their full performance profile</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 pr-4">Student</th>
                {heatmapChapters.map((ch) => (
                  <th key={ch} className="py-2.5 px-2 text-center max-w-[120px] truncate">{ch}</th>
                ))}
                <th className="py-2.5 pl-4 text-right">Overall Avg</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {batchFilteredStudents.map((stu) => {
                const stuAtts = filteredAttempts.filter((a) => a.userId === stu.uid);
                const avg = stuAtts.length
                  ? Math.round(stuAtts.reduce((s, a) => s + a.accuracy, 0) / stuAtts.length)
                  : null;
                return (
                  <tr key={stu.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedStudentId(stu.uid)}
                        className="font-medium text-blue-800 dark:text-blue-400 hover:underline text-left"
                      >
                        {stu.fullName}
                      </button>
                      <span className="block text-[10px] font-mono text-slate-500">{stu.studentId}</span>
                    </td>
                    {heatmapChapters.map((ch) => {
                      const val = getCellAccuracy(stu.uid, ch);
                      const bg =
                        val === null
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                          : val >= 75
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                            : val >= 55
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                              : 'bg-red-100 dark:bg-red-950/60 text-red-900 dark:text-red-200';
                      return (
                        <td key={ch} className="py-1.5 px-1.5 text-center">
                          <span className={`inline-block w-14 py-1 rounded font-mono font-semibold tabular-nums ${bg}`}>
                            {val === null ? '—' : `${val}%`}
                          </span>
                        </td>
                      );
                    })}
                    <td className="py-2.5 pl-4 text-right font-mono font-bold tabular-nums">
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
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="font-display text-base font-semibold">Filtered Attempts ({filteredAttempts.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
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
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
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
                          className="font-medium text-blue-800 dark:text-blue-400 hover:underline"
                        >
                          {stu?.fullName || att.userId}
                        </button>
                      </td>
                      <td className="py-2.5 pr-4 max-w-[220px] truncate">{att.quizTitle}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {att.params.subject} · {att.params.chapter}
                      </td>
                      <td className="py-2.5 pr-4 capitalize">{att.source}</td>
                      <td className="py-2.5 pr-4">{att.params.difficulty}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                            actSummary.totalFlaggedEvents > 0
                              ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                              : 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {actSummary.totalFlaggedEvents} noticed
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{att.score}/{att.maxScore}</td>
                      <td className="py-2.5 pr-4 text-right font-mono font-semibold tabular-nums">{att.accuracy}%</td>
                      <td className="py-2.5 text-right whitespace-nowrap no-print">
                        <button
                          type="button"
                          onClick={() => setExpandedAttemptId(isExpanded ? null : att.id)}
                          className="text-blue-800 dark:text-blue-400 hover:underline font-medium"
                        >
                          {isExpanded ? 'Hide' : 'Inspect'}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={9} className="p-3 bg-slate-50 dark:bg-slate-950">
                          <div className="grid md:grid-cols-2 gap-3 text-xs">
                            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                              <p className="font-semibold">Progressive Stage Performance</p>
                              <div className="grid grid-cols-3 gap-2 text-[11px]">
                                {stageBreakdown.map((sb) => (
                                  <div key={sb.stage} className="rounded bg-slate-50 dark:bg-slate-950 p-2">
                                    <p className="text-slate-500">{sb.stage}</p>
                                    <p className="font-mono font-bold">
                                      {sb.attempted > 0 ? `${sb.correct}/${sb.attempted} (${sb.accuracy}%)` : '—'}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                              <p className="font-semibold">Noticed Quiz Activities</p>
                              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                Tab switches: <strong>{actSummary.tabSwitches}</strong> · Focus loss:{' '}
                                <strong>{actSummary.windowBlurs}</strong> · Fullscreen exits:{' '}
                                <strong>{actSummary.fullscreenExits}</strong> · Copy:{' '}
                                <strong>{actSummary.copyAttempts}</strong>
                              </p>
                              {att.activities && att.activities.length > 0 ? (
                                <ul className="space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300 max-h-24 overflow-y-auto">
                                  {att.activities.map((ev) => (
                                    <li key={ev.id}>
                                      {new Date(ev.timestamp).toLocaleTimeString()} — {ev.label}
                                      {ev.questionIndex ? ` (Q${ev.questionIndex})` : ''}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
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
    </div>
  );
};
