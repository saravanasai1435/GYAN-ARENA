import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  KeyRound,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { UserProfile } from '../types';
import { downloadCsvFile, exportRowsToCsv, parseStudentsCsv } from '../utils/csvAndExport';
import { downloadStudentDirectoryDocx } from '../utils/docxExport';
import { computeAllStudentsTopicProgress } from '../utils/docTopics';
import { detectPerformanceAlerts, formatDurationCompact } from '../utils/quizScoring';
import { computeMissingSequenceIds } from '../utils/idGenerator';
import type { RosterReconciliationPlan } from '../utils/rosterVerify';
import { PREAUTHORIZED_TEACHER_EMAILS } from '../utils/staffAuth';
import { QRCodeBox } from './QRCodeBox';
import type { WorkspaceTab } from './WorkspaceShell';

export const AdminTeacherDashboard: React.FC<{ onNavigate: (tab: WorkspaceTab) => void }> = ({ onNavigate }) => {
  const { currentUser, institute, users, batches, quizzes, attempts, assignments, studyDocs, addToast } = useApp();

  const students = useMemo(() => {
    const allStudents = users.filter((u) => u.role === 'student');
    if (currentUser?.role === 'teacher') {
      const myBatchIds = new Set(batches.filter((b) => b.teacherIds.includes(currentUser.uid)).map((b) => b.id));
      return allStudents.filter((s) => s.batchIds.some((bid) => myBatchIds.has(bid)));
    }
    return allStudents;
  }, [users, batches, currentUser]);

  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const myBatches = useMemo(() => {
    if (currentUser?.role === 'teacher') {
      return batches.filter((b) => b.teacherIds.includes(currentUser.uid));
    }
    return batches;
  }, [batches, currentUser]);

  const alerts = useMemo(
    () => detectPerformanceAlerts(students.map((s) => s.uid), attempts),
    [students, attempts]
  );

  // Build 7-day attempt activity chart
  const dailyActivity = useMemo(() => {
    const days: Array<{ label: string; count: number }> = [];
    const now = Date.now();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 24 * 60 * 60 * 1000);
      const isoPrefix = d.toISOString().slice(0, 10);
      const count = attempts.filter((a) => a.createdAt.startsWith(isoPrefix)).length;
      days.push({ label: d.toLocaleDateString(undefined, { weekday: 'short' }), count });
    }
    return days;
  }, [attempts]);

  const maxDaily = Math.max(1, ...dailyActivity.map((d) => d.count));

  const [progressSearch, setProgressSearch] = useState('');
  const [progressBatchFilter, setProgressBatchFilter] = useState('all');
  const [progressStatusFilter, setProgressStatusFilter] = useState<
    'all' | 'completed_all' | 'in_progress' | 'not_started'
  >('all');
  const [progressPage, setProgressPage] = useState(1);
  const [showAllProgressRows, setShowAllProgressRows] = useState(false);
  const [expandedProgressUid, setExpandedProgressUid] = useState<string | null>(null);

  const allStudentProgress = useMemo(
    () => computeAllStudentsTopicProgress(studyDocs, students, attempts),
    [studyDocs, students, attempts]
  );

  const filteredStudentProgress = useMemo(() => {
    const q = progressSearch.trim().toLowerCase();
    return allStudentProgress.filter((row) => {
      if (progressBatchFilter !== 'all' && !row.student.batchIds.includes(progressBatchFilter)) {
        return false;
      }
      if (progressStatusFilter !== 'all' && row.status !== progressStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.student.fullName.toLowerCase().includes(q) ||
        (row.student.studentId || '').toLowerCase().includes(q) ||
        (row.student.rollNo || '').toLowerCase().includes(q)
      );
    });
  }, [allStudentProgress, progressBatchFilter, progressStatusFilter, progressSearch]);

  const pageSize = 15;
  const totalProgressPages = Math.max(1, Math.ceil(filteredStudentProgress.length / pageSize));
  const safeProgressPage = Math.min(progressPage, totalProgressPages);
  const visibleProgressRows = showAllProgressRows
    ? filteredStudentProgress
    : filteredStudentProgress.slice((safeProgressPage - 1) * pageSize, safeProgressPage * pageSize);

  const staffProgressTotals = useMemo(() => {
    const started = allStudentProgress.filter((r) => r.totalAttempts > 0).length;
    const completedAll = allStudentProgress.filter((r) => r.status === 'completed_all').length;
    const avgCompletion = allStudentProgress.length
      ? Math.round(
          allStudentProgress.reduce((s, r) => s + r.completionPercent, 0) / allStudentProgress.length
        )
      : 0;
    return { started, completedAll, avgCompletion };
  }, [allStudentProgress]);

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 sm:p-6 shadow-[0_1px_8px_rgba(0,0,0,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
            Faculty &amp; Curriculum Command
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#00242b] dark:text-[#eaf1ff]">
            {currentUser?.role === 'admin' ? `${institute.name} — Admin Overview` : `Faculty Workspace — ${currentUser?.fullName}`}
          </h1>
          <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] mt-0.5">
            College Code: <span className="font-mono font-semibold text-[#00242b] dark:text-[#eaf1ff]">{institute.code}</span> · Daily AI quota: {institute.dailyAiLimitPerStudent}/student
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('study_docs')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs sm:text-sm font-display font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Upload Doc &amp; Topics
          </button>
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs sm:text-sm font-semibold hover:bg-[#e5eeff] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Student
          </button>
          <button
            type="button"
            onClick={() => onNavigate('batches')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs sm:text-sm font-semibold hover:bg-[#e5eeff] whitespace-nowrap"
          >
            Create Batch
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('analytics');
              addToast('info', 'Viewing full institute analytics.');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-[#006a61] dark:text-[#6bd8cb] text-xs sm:text-sm font-semibold hover:bg-[#dce9ff] whitespace-nowrap"
          >
            Deep Analytics
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
            Active Students
          </p>
          <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">{students.length}</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
            {currentUser?.role === 'admin' ? 'Teachers & Batches' : 'My Assigned Batches'}
          </p>
          <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
            {currentUser?.role === 'admin' ? `${teachers.length} / ${batches.length}` : myBatches.length}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
            Quizzes &amp; Assignments
          </p>
          <p className="font-mono text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-1 tabular-nums">
            {quizzes.length} / {assignments.length}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
            Recorded Attempts
          </p>
          <p className="font-mono text-2xl font-bold text-[#006a61] dark:text-[#6bd8cb] mt-1 tabular-nums">{attempts.length}</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* 7-Day Activity Chart */}
        <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">7-Day Quiz Activity</h2>
            <span className="text-xs text-[#41484a] dark:text-[#9eb5bd] font-mono tabular-nums">
              {attempts.length} total attempts
            </span>
          </div>
          <div className="h-44 flex items-end justify-between gap-3 pt-4">
            {dailyActivity.map((day) => {
              const heightPct = Math.max(8, Math.round((day.count / maxDaily) * 100));
              return (
                <div key={day.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-xs font-mono text-[#41484a] dark:text-[#9eb5bd] tabular-nums">{day.count}</span>
                  <div className="w-full max-w-[44px] bg-[#eff4ff] dark:bg-[#102a36] rounded-md h-28 flex items-end overflow-hidden">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full bg-[#006a61] dark:bg-[#6bd8cb] rounded-t-md transition-all"
                    />
                  </div>
                  <span className="text-xs text-[#41484a] dark:text-[#9eb5bd]">{day.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Students Needing Attention */}
        <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Students Needing Attention</h2>
            <span className="text-xs font-mono font-bold text-[#db8c00] tabular-nums">
              {alerts.length} alerts
            </span>
          </div>
          {alerts.length === 0 ? (
            <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] py-8 text-center">No score drops or inactivity alerts detected.</p>
          ) : (
            <div className="divide-y divide-[#eff4ff] dark:divide-[#102a36] max-h-56 overflow-y-auto">
              {alerts.slice(0, 6).map((alert, idx) => {
                const stu = users.find((u) => u.uid === alert.userId);
                return (
                  <div key={`${alert.userId}-${idx}`} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] truncate">
                        {stu?.fullName || alert.userId} · <span className="font-mono">{stu?.studentId}</span>
                      </p>
                      <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-0.5">{alert.message}</p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        alert.severity === 'high' ? 'text-[#ba1a1a]' : 'text-[#db8c00]'
                      }`}
                    >
                      {alert.type === 'score_drop' ? '15%+ Drop' : 'Inactive 7d+'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Every Student Topic Progress Table */}
      <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
              Every Student Topic Progress ({filteredStudentProgress.length} of {students.length} students)
            </h2>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-0.5">
              {staffProgressTotals.started} active · {staffProgressTotals.completedAll} mastered all topics · {staffProgressTotals.avgCompletion}% avg topic completion
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="search"
              aria-label="Search student progress"
              value={progressSearch}
              onChange={(e) => {
                setProgressSearch(e.target.value);
                setProgressPage(1);
              }}
              placeholder="Search name, ID, roll..."
              className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-1.5 w-44 text-[#00242b] dark:text-[#eaf1ff]"
            />
            <select
              aria-label="Filter progress by batch"
              value={progressBatchFilter}
              onChange={(e) => {
                setProgressBatchFilter(e.target.value);
                setProgressPage(1);
              }}
              className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-1.5 text-[#00242b] dark:text-[#eaf1ff]"
            >
              <option value="all">All Batches</option>
              {myBatches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter progress by completion status"
              value={progressStatusFilter}
              onChange={(e) => {
                setProgressStatusFilter(
                  e.target.value as 'all' | 'completed_all' | 'in_progress' | 'not_started'
                );
                setProgressPage(1);
              }}
              className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-2.5 py-1.5 text-[#00242b] dark:text-[#eaf1ff]"
            >
              <option value="all">All Statuses</option>
              <option value="in_progress">In Progress</option>
              <option value="completed_all">All Topics Completed</option>
              <option value="not_started">Pending Start</option>
            </select>
            <button
              type="button"
              onClick={() => {
                const csv = exportRowsToCsv(
                  [
                    'Student ID',
                    'Full Name',
                    'Roll No',
                    'Completed Topics',
                    'Total Topics',
                    'Completion %',
                    'Avg Accuracy %',
                    'Total Attempts',
                    'Eval Time Taken',
                    'Read Time Logged',
                    'Where to Improve / Focus',
                  ],
                  filteredStudentProgress.map((r) => [
                    r.student.studentId || r.student.uid,
                    r.student.fullName,
                    r.student.rollNo || '',
                    r.completedTopics,
                    r.totalTopics,
                    r.completionPercent,
                    r.avgAccuracy,
                    r.totalAttempts,
                    formatDurationCompact(r.totalTimeTakenSec),
                    formatDurationCompact(r.totalReadingTimeSec),
                    r.weakestFocus,
                  ])
                );
                downloadCsvFile('every-student-topic-progress.csv', csv);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] font-semibold hover:bg-[#e5eeff]"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#e5eeff] dark:border-[#163645] text-[#41484a] dark:text-[#9eb5bd]">
                <th className="py-2 pr-3">Student</th>
                <th className="py-2 pr-3">Topics Completed</th>
                <th className="py-2 pr-3 text-right">Avg Accuracy</th>
                <th className="py-2 pr-3 text-right">Attempts</th>
                <th className="py-2 pr-3 text-right">Time Taken</th>
                <th className="py-2 pr-3">Where to Improve</th>
                <th className="py-2 text-right">Breakdown</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
              {visibleProgressRows.map((row) => {
                const isExpanded = expandedProgressUid === row.student.uid;
                return (
                  <React.Fragment key={row.student.uid}>
                    <tr className="hover:bg-[#eff4ff]/70 dark:hover:bg-[#102a36]/50">
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                          {row.student.fullName}
                        </p>
                        <p className="text-[11px] font-mono text-[#41484a] dark:text-[#9eb5bd]">
                          {row.student.studentId} {row.student.rollNo ? `· ${row.student.rollNo}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 min-w-[150px]">
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span
                            className={
                              row.completedTopics > 0
                                ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                                : 'text-[#41484a] dark:text-[#9eb5bd]'
                            }
                          >
                            {row.completedTopics} / {row.totalTopics}
                          </span>
                          <span className="text-[#41484a] dark:text-[#9eb5bd]">{row.completionPercent}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-[#e5eeff] dark:bg-[#163645] overflow-hidden">
                          <div
                            style={{ width: `${row.completionPercent}%` }}
                            className={`h-full rounded-full ${
                              row.completedTopics > 0 ? 'bg-emerald-600' : 'bg-[#0e3a43]'
                            }`}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
                        {row.totalAttempts > 0 ? `${row.avgAccuracy}%` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {row.totalAttempts}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#41484a] dark:text-[#9eb5bd]">
                        {row.totalTimeTakenSec > 0 ? formatDurationCompact(row.totalTimeTakenSec) : '—'}
                      </td>
                      <td className="py-2.5 pr-3 max-w-[220px] truncate text-[#41484a] dark:text-[#9eb5bd]">
                        {row.weakestFocus}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedProgressUid(isExpanded ? null : row.student.uid)
                          }
                          className="inline-flex items-center gap-1 text-[#006a61] dark:text-[#6bd8cb] hover:underline font-semibold"
                        >
                          {isExpanded ? (
                            <>
                              Hide <ChevronUp className="w-3.5 h-3.5" />
                            </>
                          ) : (
                            <>
                              Topics <ChevronDown className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr>
                        <td colSpan={7} className="py-3 px-4 bg-[#eff4ff] dark:bg-[#102a36]">
                          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {row.summary.perTopic.map((item) => (
                              <div
                                key={item.topic.id}
                                className={`rounded-lg p-3 text-xs space-y-1 ${
                                  item.completed
                                    ? 'bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-400'
                                    : item.status === 'needs_retry'
                                      ? 'bg-[#ffddb8]/45 dark:bg-[#4d2e00]/35 border border-[#db8c00]/40'
                                      : 'bg-white dark:bg-[#0d212b]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#00242b] dark:text-[#eaf1ff] truncate">
                                    #{item.topic.order} {item.topic.title}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                      item.completed
                                        ? 'bg-emerald-600 text-white'
                                        : item.status === 'needs_retry'
                                          ? 'bg-[#db8c00] text-white'
                                          : 'bg-[#e5eeff] dark:bg-[#163645] text-[#00242b] dark:text-[#eaf1ff]'
                                    }`}
                                  >
                                    {item.completed && <CheckCircle2 className="w-2.5 h-2.5" />}
                                    {item.completed
                                      ? 'Completed'
                                      : item.status === 'needs_retry'
                                        ? 'Needs Retry'
                                        : 'Pending'}
                                  </span>
                                </div>
                                <p className="text-[11px] font-mono text-[#41484a] dark:text-[#9eb5bd]">
                                  Attempts: {item.attemptsCount}
                                  {item.attemptsToComplete ? ` (Done in ${item.attemptsToComplete})` : ''} · Best:{' '}
                                  {item.bestAccuracy !== null ? `${item.bestAccuracy}%` : '—'} · Time:{' '}
                                  {item.totalTimeTakenSec > 0 ? formatDurationCompact(item.totalTimeTakenSec) : '—'}
                                </p>
                                {item.whereToImprove[0] && (
                                  <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] truncate">
                                    {item.whereToImprove[0]}
                                  </p>
                                )}
                              </div>
                            ))}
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

        {filteredStudentProgress.length > pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#e5eeff] dark:border-[#163645] text-xs">
            <span className="text-[#41484a] dark:text-[#9eb5bd]">
              {showAllProgressRows
                ? `Showing all ${filteredStudentProgress.length} students`
                : `Page ${safeProgressPage} of ${totalProgressPages} (${filteredStudentProgress.length} students)`}
            </span>
            <div className="flex items-center gap-2">
              {!showAllProgressRows && (
                <>
                  <button
                    type="button"
                    disabled={safeProgressPage <= 1}
                    onClick={() => setProgressPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded bg-[#eff4ff] dark:bg-[#102a36] disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safeProgressPage >= totalProgressPages}
                    onClick={() => setProgressPage((p) => Math.min(totalProgressPages, p + 1))}
                    className="px-2.5 py-1 rounded bg-[#eff4ff] dark:bg-[#102a36] disabled:opacity-40"
                  >
                    Next
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowAllProgressRows((s) => !s)}
                className="px-2.5 py-1 rounded bg-[#e5eeff] dark:bg-[#163645] text-[#006a61] dark:text-[#6bd8cb] font-semibold"
              >
                {showAllProgressRows ? 'Paginate (15/page)' : `Show All (${filteredStudentProgress.length})`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Batches Overview */}
      <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Active Batches</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {myBatches.map((batch) => {
            const count = students.filter((s) => s.batchIds.includes(batch.id)).length;
            return (
              <div key={batch.id} className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-4 space-y-2">
                <p className="font-display font-bold text-sm text-[#00242b] dark:text-[#eaf1ff]">{batch.name}</p>
                <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                  {count} students · {batch.subjects.length} subjects · {batch.chapters.length} chapters
                </p>
                <p className="text-xs text-[#006a61] dark:text-[#6bd8cb] truncate">
                  Subjects: {batch.subjects.join(', ')}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const StudentsManagementView: React.FC = () => {
  const {
    currentUser,
    institute,
    users,
    batches,
    studyDocs,
    quizzes,
    createStudentAccount,
    bulkCreateStudents,
    syncKvsrRosterToDb,
    clearAndResyncKvsrRosterToDb,
    verifyKvsrRosterAgainstPdf,
    reconcileKvsrRosterWithPdf,
    rosterSyncProgress,
    lastBlockedAuthAccounts,
    clearLastBlockedAuthAccounts,
    hasWorkspaceToken,
    autoWorkspaceMirror,
    setAutoWorkspaceMirror,
    connectGoogleWorkspaceToken,
    syncWorkspaceParallelNow,
    hydrateWorkspaceParallelNow,
    resetStudentPassword,
    toggleStudentDisabled,
    moveStudentBatch,
    deleteStudentAccount,
    addToast,
  } = useApp();

  const [fullName, setFullName] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [customStudentId, setCustomStudentId] = useState('');
  const [batchId, setBatchId] = useState(batches[0]?.id || '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [filterBatch, setFilterBatch] = useState('all');
  const [visibleCount, setVisibleCount] = useState(30);
  const [recentCredentials, setRecentCredentials] = useState<UserProfile[]>([]);
  const [showIdCards, setShowIdCards] = useState<UserProfile[] | null>(null);
  const [confirmClearResync, setConfirmClearResync] = useState(false);
  const [confirmWorkspaceSync, setConfirmWorkspaceSync] = useState(false);
  const [workspaceAutoOption, setWorkspaceAutoOption] = useState(true);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [blockedAuthAccounts, setBlockedAuthAccounts] = useState<string[]>([]);
  const [verificationReport, setVerificationReport] = useState<{
    plan: RosterReconciliationPlan;
    sourceLabel: string;
  } | null>(null);
  const [verifyingPdf, setVerifyingPdf] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [busy, setBusy] = useState(false);

  const effectiveBlockedAuthAccounts = useMemo(
    () => Array.from(new Set([...blockedAuthAccounts, ...lastBlockedAuthAccounts])).sort(),
    [blockedAuthAccounts, lastBlockedAuthAccounts]
  );

  const missingKvsrIds = useMemo(
    () => computeMissingSequenceIds(users, 'KVSR', 2026, 105),
    [users]
  );

  const totalKvsrStudentsCount = useMemo(() => {
    const ids = new Set<string>();
    for (const u of users) {
      if (u.role === 'student' && (u.studentId || '').toUpperCase().startsWith('KVSR-2026-')) {
        ids.add((u.studentId || '').toUpperCase());
      }
    }
    return ids.size;
  }, [users]);

  const students = useMemo(
    () =>
      users
        .filter((u) => u.role === 'student')
        .filter((u) => filterBatch === 'all' || u.batchIds.includes(filterBatch))
        .filter(
          (u) =>
            !deferredSearch.trim() ||
            u.fullName.toLowerCase().includes(deferredSearch.toLowerCase()) ||
            (u.studentId || '').toLowerCase().includes(deferredSearch.toLowerCase()) ||
            (u.rollNo || '').toLowerCase().includes(deferredSearch.toLowerCase())
        )
        .slice()
        .sort((a, b) => (a.studentId || '').localeCompare(b.studentId || '', undefined, { numeric: true })),
    [users, filterBatch, deferredSearch]
  );

  const isFiltering = Boolean(deferredSearch.trim()) || filterBatch !== 'all';
  const displayedStudents = useMemo(
    () => (isFiltering ? students : students.slice(0, visibleCount)),
    [isFiltering, students, visibleCount]
  );

  const handleCreateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await createStudentAccount({
      fullName,
      rollNo,
      batchId,
      studentId: customStudentId,
      phone,
      email,
    });
    setBusy(false);
    if (res.error) {
      addToast('error', res.error);
      return;
    }
    if (res.student) {
      setRecentCredentials((prev) => [res.student!, ...prev]);
      setFullName('');
      setRollNo('');
      setCustomStudentId('');
      setPhone('');
      setEmail('');
      addToast('success', `Provisioned ${res.student.studentId} without signing you out.`);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const rows = parseStudentsCsv(text);
    if (rows.length === 0) {
      addToast('error', 'No valid student rows found in CSV.');
      return;
    }
    setBusy(true);
    const res = await bulkCreateStudents(rows);
    setBusy(false);
    setBlockedAuthAccounts(res.blockedPersonalAuthIds);
    setRecentCredentials((prev) => [...res.created, ...prev]);
    if (res.created.length > 0) {
      addToast(
        'success',
        res.skipped > 0
          ? `Provisioned ${res.created.length} students (${res.skipped} already existed).`
          : `Provisioned ${res.created.length} students from CSV.`
      );
    } else if (res.skipped > 0) {
      addToast('info', `All ${res.skipped} students from CSV are already provisioned.`);
    }
    if (res.errors.length > 0) {
      addToast('error', res.errors[0]);
    }
    e.target.value = '';
  };

  const handleSyncKvsrRoster = async () => {
    setBusy(true);
    const res = await syncKvsrRosterToDb();
    setBusy(false);
    setBlockedAuthAccounts(res.blockedPersonalAuthIds);
    if (res.created > 0) {
      addToast(
        'success',
        res.skipped > 0
          ? `Synced ${res.created} new KVSR students to DB (${res.skipped} already active).`
          : `Synced all ${res.created} KVSR students to DB.`
      );
    } else if (res.skipped > 0 && res.errors.length === 0) {
      addToast('info', `All ${res.skipped} KVSR students are already synced to the database.`);
    }
    if (res.errors.length > 0) {
      addToast('error', res.errors[0]);
    }
  };

  const handleClearAndResyncKvsrRoster = async (pdfFile?: File) => {
    setConfirmClearResync(false);
    setVerificationReport(null);
    setBusy(true);
    const res = await clearAndResyncKvsrRosterToDb(pdfFile);
    setBusy(false);
    setBlockedAuthAccounts(res.blockedPersonalAuthIds);
    if (res.created > 0) {
      addToast(
        res.blockedPersonalAuthIds.length > 0 ? 'info' : 'success',
        `Cleared ${res.cleared} old students and added ${res.created} students from ${pdfFile ? pdfFile.name : 'PDF'} with password WELCOME123 (Pending First Login).`
      );
    }
    if (res.errors.length > 0) {
      addToast('error', res.errors[0]);
    }
  };

  const handleVerifyRosterPdf = async (pdfFile?: File) => {
    setVerifyingPdf(true);
    const res = await verifyKvsrRosterAgainstPdf(pdfFile);
    setVerifyingPdf(false);
    if (res.error || !res.plan) {
      addToast('error', res.error || 'Failed to verify PDF roster.');
      return;
    }
    setVerificationReport({
      plan: res.plan,
      sourceLabel: res.sourceLabel || 'KVSR Official PDF',
    });
    if (res.plan.isExactMatch) {
      addToast('success', `Verified ${res.plan.matchedCount}/${res.plan.totalCanonical} students match ${res.sourceLabel || 'PDF'} with zero issues.`);
    } else {
      addToast(
        'info',
        `Found ${res.plan.missing.length} missed, ${res.plan.misplaced.length} misplaced, ${res.plan.extras.length} extra student(s).`
      );
    }
  };

  const handleApplyRosterFixes = async () => {
    if (!verificationReport) return;
    setReconciling(true);
    const res = await reconcileKvsrRosterWithPdf(verificationReport.plan);
    setReconciling(false);
    setBlockedAuthAccounts(res.blockedPersonalAuthIds);
    addToast(
      res.errors.length > 0 ? 'info' : 'success',
      `Applied fixes: +${res.added} added, ${res.updated} updated, -${res.removed} removed.`
    );
    if (res.errors.length > 0) {
      addToast('error', res.errors[0]);
    }
    const refreshed = await verifyKvsrRosterAgainstPdf();
    if (refreshed.plan) {
      setVerificationReport({
        plan: refreshed.plan,
        sourceLabel: refreshed.sourceLabel || verificationReport.sourceLabel,
      });
    }
  };

  const handleDownloadCredentialsCsv = (list: UserProfile[]) => {
    const csv = exportRowsToCsv(
      ['Full Name', 'Student ID', 'Default Password', 'Roll No', 'Batches', 'Onboarding Status'],
      list.map((s) => [
        s.fullName,
        s.studentId || '',
        s.defaultPassword || '(Changed by student)',
        s.rollNo || '',
        s.batchIds.map((bid) => batches.find((b) => b.id === bid)?.name || bid).join('; '),
        s.onboardingComplete ? 'Active' : 'Pending First Login',
      ])
    );
    downloadCsvFile(`${institute.code}-student-credentials.csv`, csv);
  };

  const handleDownloadStudentIdsDocx = async (list: UserProfile[]) => {
    try {
      let rows = list.map((s) => ({
        fullName: s.fullName,
        studentId: s.studentId || '—',
      }));
      if (rows.length === 0) {
        const res = await fetch('/assets/aistudio/KVSR-student-credentials_3113ac7a.csv');
        if (res.ok) {
          const text = await res.text();
          rows = parseStudentsCsv(text)
            .filter((r) => r.fullName)
            .map((r) => ({
              fullName: r.fullName,
              studentId: r.studentId || '—',
            }));
        }
      }
      if (rows.length === 0) {
        addToast('info', 'No students available to export yet.');
        return;
      }
      await downloadStudentDirectoryDocx(`${institute.code}-student-names-and-ids.docx`, rows, {
        title: institute.name,
        subtitle: `Student Name & Student ID Directory · ${rows.length} Students`,
      });
      addToast('success', `Downloaded ${institute.code}-student-names-and-ids.docx (${rows.length} students).`);
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Failed to generate DOCX file.');
    }
  };

  const loginUrl = typeof window !== 'undefined' ? window.location.origin : 'https://gyanarena.edu';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
            Admissions &amp; Roster
          </p>
          <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">
            Student Account Provisioning
          </h1>
          <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
            Create students individually or via CSV upload. Student IDs and passwords are generated automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncKvsrRoster}
            disabled={busy || Boolean(rosterSyncProgress?.active)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#006a61] text-white text-xs sm:text-sm font-semibold hover:bg-[#005049] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${rosterSyncProgress?.active ? 'animate-spin' : ''}`} />
            <span>
              {rosterSyncProgress?.active
                ? `Syncing ${rosterSyncProgress.current}/${rosterSyncProgress.total}...`
                : 'Sync 105 KVSR Roster'}
            </span>
          </button>
          {currentUser?.role === 'admin' && (
            <button
              type="button"
              onClick={() => setConfirmClearResync(true)}
              disabled={busy || Boolean(rosterSyncProgress?.active)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#ba1a1a] text-white text-xs sm:text-sm font-semibold hover:bg-[#93000a] disabled:opacity-60 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Clear &amp; Add from PDF</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleVerifyRosterPdf()}
            disabled={busy || verifyingPdf || Boolean(rosterSyncProgress?.active)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs sm:text-sm font-semibold hover:bg-[#e5eeff] disabled:opacity-60 transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" />
            <span>{verifyingPdf ? 'Checking PDF...' : 'Verify vs PDF'}</span>
          </button>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs sm:text-sm font-semibold cursor-pointer hover:bg-[#e5eeff]">
            <Upload className="w-4 h-4" />
            <span>Upload CSV</span>
            <input type="file" accept=".csv,text/csv" onChange={handleCsvUpload} disabled={busy || Boolean(rosterSyncProgress?.active)} className="sr-only" />
          </label>
          <button
            type="button"
            onClick={() => handleDownloadCredentialsCsv(recentCredentials.length ? recentCredentials : students)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs sm:text-sm font-semibold hover:bg-[#e5eeff]"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadStudentIdsDocx(recentCredentials.length ? recentCredentials : students)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs sm:text-sm font-semibold hover:bg-[#e5eeff]"
          >
            <FileText className="w-4 h-4" />
            <span>Download DOCX</span>
          </button>
          <button
            type="button"
            onClick={() => setShowIdCards(recentCredentials.length ? recentCredentials : students.slice(0, 8))}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs sm:text-sm font-semibold hover:bg-[#0e3a43]"
          >
            <Printer className="w-4 h-4" />
            <span>Print ID Cards</span>
          </button>
        </div>
      </div>

      {/* Parallel Google Docs & Google Sheets Mirror Controls */}
      <div className="no-print rounded-xl border border-[#c1c8ca]/60 dark:border-[#1c4252] bg-white dark:bg-[#0d212b] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_1px_8px_rgba(0,0,0,0.03)]">
        <div className="text-xs text-[#41484a] dark:text-[#9eb5bd] space-y-0.5">
          <p className="font-display font-bold text-sm text-[#00242b] dark:text-[#eaf1ff]">
            Parallel Google Docs &amp; Google Sheets Mirror
          </p>
          <p>
            Mirrors roster, study notes, quizzes, and leaderboard to <strong>KVSR_HAPpy_LEARN_Docs_Mirror</strong> &amp; <strong>KVSR_HAPpy_LEARN_Fallback_DB</strong> in parallel{autoWorkspaceMirror ? ' (auto-sync active)' : ''}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!hasWorkspaceToken ? (
            <button
              type="button"
              disabled={workspaceBusy}
              onClick={async () => {
                setWorkspaceBusy(true);
                const res = await connectGoogleWorkspaceToken();
                setWorkspaceBusy(false);
                if (!res.ok) {
                  addToast('error', res.error || 'Could not connect Google Docs & Sheets.');
                } else {
                  addToast('success', 'Google Docs & Google Sheets connected for parallel sync.');
                }
              }}
              className="px-3.5 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-semibold hover:bg-[#0e3a43] disabled:opacity-60"
            >
              {workspaceBusy ? 'Connecting...' : 'Connect Google Docs & Sheets'}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={async () => {
                  setWorkspaceBusy(true);
                  const res = await hydrateWorkspaceParallelNow();
                  setWorkspaceBusy(false);
                  if (!res.ok) {
                    addToast('info', res.error || 'No Docs/Sheets mirror found.');
                  } else {
                    addToast(
                      'success',
                      `Loaded latest snapshot in parallel (${res.fromDocs ? 'Google Docs' : ''}${res.fromDocs && res.fromSheets ? ' + ' : ''}${res.fromSheets ? 'Google Sheets' : ''}).`
                    );
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold hover:bg-[#e5eeff] disabled:opacity-60"
              >
                Read from Docs &amp; Sheets
              </button>
              <button
                type="button"
                disabled={workspaceBusy}
                onClick={() => setConfirmWorkspaceSync(true)}
                className="px-3.5 py-2 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049] disabled:opacity-60"
              >
                {workspaceBusy ? 'Syncing...' : 'Sync Docs & Sheets'}
              </button>
            </>
          )}
        </div>
      </div>

      {confirmWorkspaceSync && (
        <div role="dialog" aria-modal="true" aria-labelledby="workspace-sync-confirm-title" className="no-print rounded-xl border border-[#006a61]/35 bg-[#e6f7f5] dark:bg-[#0f2f2c] p-4 space-y-3">
          <div className="text-xs text-[#003b36] dark:text-[#b2ece4] space-y-1">
            <p id="workspace-sync-confirm-title" className="font-display font-bold text-sm">
              Update Google Docs &amp; Google Sheets in parallel?
            </p>
            <p>
              This will update <strong>KVSR_HAPpy_LEARN_Docs_Mirror</strong> (Google Docs) and <strong>KVSR_HAPpy_LEARN_Fallback_DB</strong> (Google Sheets) in your Google Drive with <strong>{students.length}</strong> students, <strong>{studyDocs.length}</strong> study materials, and <strong>{quizzes.length}</strong> quizzes.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#003b36] dark:text-[#b2ece4] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={workspaceAutoOption}
              onChange={(e) => setWorkspaceAutoOption(e.target.checked)}
              className="rounded border-[#006a61]"
            />
            <span>Keep Google Docs &amp; Sheets auto-synced in parallel during this session to reduce rate limits</span>
          </label>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmWorkspaceSync(false)}
              className="px-3 py-1.5 rounded-lg bg-white/80 dark:bg-[#0d212b] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                setConfirmWorkspaceSync(false);
                setWorkspaceBusy(true);
                setAutoWorkspaceMirror(workspaceAutoOption);
                const res = await syncWorkspaceParallelNow();
                setWorkspaceBusy(false);
                if (res.error) {
                  addToast('error', res.error);
                } else {
                  addToast(
                    'success',
                    `Synced in parallel (${res.docsOk ? 'Google Docs OK' : 'Docs skipped'} · ${res.sheetsOk ? 'Google Sheets OK' : 'Sheets skipped'}).`
                  );
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049]"
            >
              Confirm Parallel Sync
            </button>
          </div>
        </div>
      )}

      {totalKvsrStudentsCount > 0 && totalKvsrStudentsCount < 105 && !rosterSyncProgress?.active && (
        <div role="status" className="no-print rounded-xl border border-[#006a61]/30 bg-[#e6f7f5] dark:bg-[#0f2f2c] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#003b36] dark:text-[#b2ece4] space-y-0.5">
            <p className="font-display font-bold text-sm">
              Roster currently has {totalKvsrStudentsCount} of 105 KVSR students ({105 - totalKvsrStudentsCount} remaining)
            </p>
            <p>
              {missingKvsrIds.length > 0 && (
                <>
                  Missing ID{missingKvsrIds.length > 1 ? 's' : ''}:{' '}
                  <span className="font-mono font-semibold">
                    {missingKvsrIds.slice(0, 6).join(', ')}
                    {missingKvsrIds.length > 6 ? ` +${missingKvsrIds.length - 6} more` : ''}
                  </span>
                  {' · '}
                </>
              )}
              Click <strong>Sync Remaining</strong> to add the remaining students from the PDF without affecting already synced accounts.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSyncKvsrRoster}
            disabled={busy}
            className="shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049] disabled:opacity-60"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sync Remaining ({105 - totalKvsrStudentsCount})</span>
          </button>
        </div>
      )}

      {confirmClearResync && (
        <div role="alert" className="no-print rounded-xl border border-[#ba1a1a]/30 bg-[#ffdad6] dark:bg-[#4a1216] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#93000a] dark:text-[#ffdad6] space-y-1">
            <p className="font-display font-bold text-sm">Remove all existing students and add all 105 students from PDF?</p>
            <p>
              This clears all current student profiles &amp; leaderboard rows in Firestore, parses every student from the PDF directory, sets <strong>Pending First Login</strong>, and assigns default password <code className="font-mono font-bold">WELCOME123</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmClearResync(false)}
              className="px-3 py-1.5 rounded-lg bg-white/80 dark:bg-[#0d212b] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff]"
            >
              Cancel
            </button>
            <label className="px-3 py-1.5 rounded-lg bg-white/90 dark:bg-[#102a36] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] cursor-pointer hover:bg-white">
              Upload Custom PDF
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleClearAndResyncKvsrRoster(file);
                }}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleClearAndResyncKvsrRoster()}
              className="px-3 py-1.5 rounded-lg bg-[#ba1a1a] text-white text-xs font-semibold hover:bg-[#93000a]"
            >
              Confirm Clear &amp; Add from Official PDF
            </button>
          </div>
        </div>
      )}

      {verificationReport && (
        <div className="no-print rounded-xl border border-[#006a61]/25 bg-white dark:bg-[#0d212b] p-5 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">
                PDF Verification Report · {verificationReport.sourceLabel}
              </p>
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                Matched: <strong className="text-[#006a61] dark:text-[#6bd8cb]">{verificationReport.plan.matchedCount}/{verificationReport.plan.totalCanonical}</strong> · Missing:{' '}
                <strong>{verificationReport.plan.missing.length}</strong> · Misplaced/Mismatch:{' '}
                <strong>{verificationReport.plan.misplaced.length}</strong> · Extra:{' '}
                <strong>{verificationReport.plan.extras.length}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] cursor-pointer hover:bg-[#e5eeff]">
                <Upload className="w-3.5 h-3.5" />
                <span>Check Custom PDF</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void handleVerifyRosterPdf(file);
                  }}
                  className="sr-only"
                />
              </label>
              {!verificationReport.plan.isExactMatch && (
                <button
                  type="button"
                  onClick={() => void handleApplyRosterFixes()}
                  disabled={reconciling || busy || Boolean(rosterSyncProgress?.active)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049] disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{reconciling ? 'Applying Fixes...' : 'Apply Fixes (Add / Update / Remove)'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setVerificationReport(null)}
                aria-label="Close verification report"
                className="p-1.5 rounded-lg hover:bg-[#eff4ff] dark:hover:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {verificationReport.plan.isExactMatch ? (
            <p className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb]">
              All {verificationReport.plan.totalCanonical} student IDs, names, and roll numbers match the official PDF with zero missed or extra accounts.
            </p>
          ) : (
            <div className="grid md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 space-y-1">
                <p className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Missed ({verificationReport.plan.missing.length})
                </p>
                {verificationReport.plan.missing.length === 0 ? (
                  <p className="text-[#41484a] dark:text-[#9eb5bd]">None missing.</p>
                ) : (
                  <ul className="space-y-0.5 max-h-36 overflow-y-auto font-mono text-[11px]">
                    {verificationReport.plan.missing.slice(0, 25).map((m) => (
                      <li key={m.studentId}>{m.studentId} · {m.fullName}</li>
                    ))}
                    {verificationReport.plan.missing.length > 25 && (
                      <li className="text-[#41484a] dark:text-[#9eb5bd]">+{verificationReport.plan.missing.length - 25} more</li>
                    )}
                  </ul>
                )}
              </div>
              <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 space-y-1">
                <p className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Misplaced / Name Diff ({verificationReport.plan.misplaced.length})
                </p>
                {verificationReport.plan.misplaced.length === 0 ? (
                  <p className="text-[#41484a] dark:text-[#9eb5bd]">None misplaced.</p>
                ) : (
                  <ul className="space-y-0.5 max-h-36 overflow-y-auto text-[11px]">
                    {verificationReport.plan.misplaced.slice(0, 25).map((m) => (
                      <li key={m.current.uid}>
                        <span className="font-mono font-semibold">{m.expected.studentId}</span>: {m.expected.fullName}
                      </li>
                    ))}
                    {verificationReport.plan.misplaced.length > 25 && (
                      <li className="text-[#41484a] dark:text-[#9eb5bd]">+{verificationReport.plan.misplaced.length - 25} more</li>
                    )}
                  </ul>
                )}
              </div>
              <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 space-y-1">
                <p className="font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Extra / Duplicate ({verificationReport.plan.extras.length})
                </p>
                {verificationReport.plan.extras.length === 0 ? (
                  <p className="text-[#41484a] dark:text-[#9eb5bd]">No extra accounts.</p>
                ) : (
                  <ul className="space-y-0.5 max-h-36 overflow-y-auto text-[11px]">
                    {verificationReport.plan.extras.slice(0, 25).map((e) => (
                      <li key={e.current.uid}>
                        <span className="font-mono font-semibold">{e.current.studentId || 'NO-ID'}</span> · {e.current.fullName}
                      </li>
                    ))}
                    {verificationReport.plan.extras.length > 25 && (
                      <li className="text-[#41484a] dark:text-[#9eb5bd]">+{verificationReport.plan.extras.length - 25} more</li>
                    )}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {effectiveBlockedAuthAccounts.length > 0 && (
        <div role="alert" className="no-print rounded-xl border border-[#db8c00]/40 bg-[#fff8e6] dark:bg-[#3a2800] p-4 space-y-2 text-xs text-[#5d3f00] dark:text-[#ffe39f]">
          <div className="flex items-center justify-between gap-2">
            <p className="font-display font-bold text-sm">
              {effectiveBlockedAuthAccounts.length} account(s) already set a personal password in Firebase Authentication
            </p>
            <button
              type="button"
              onClick={() => {
                setBlockedAuthAccounts([]);
                clearLastBlockedAuthAccounts();
              }}
              className="text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
          <p>
            Because Starter Tier does not allow server-side password overrides, delete these Auth accounts in{' '}
            <a
              href="https://console.firebase.google.com/project/gen-lang-client-0897293006/authentication/users"
              target="_blank"
              rel="noreferrer"
              className="font-bold underline"
            >
              Firebase Console → Authentication → Users
            </a>{' '}
            and then click <strong>Sync 105 KVSR Roster</strong> to recreate them with <code className="font-mono font-bold">WELCOME123</code>:
          </p>
          <p className="font-mono text-[11px] break-all bg-white/60 dark:bg-black/20 rounded p-2">
            {effectiveBlockedAuthAccounts.join(', ')}
          </p>
        </div>
      )}

      {/* Create Student Form */}
      <form
        onSubmit={handleCreateSingle}
        className="no-print rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]"
      >
        <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Add Single Student</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="stu-fullname" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Full Name</label>
            <input
              id="stu-fullname"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Neha Kulkarni"
              required
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div>
            <label htmlFor="stu-roll" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Roll No</label>
            <input
              id="stu-roll"
              type="text"
              value={rollNo}
              onChange={(e) => setRollNo(e.target.value)}
              placeholder="R-221"
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div>
            <label htmlFor="stu-custom-id" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Student ID (optional)</label>
            <input
              id="stu-custom-id"
              type="text"
              value={customStudentId}
              onChange={(e) => setCustomStudentId(e.target.value)}
              placeholder="Auto (e.g. KVSR-2026-0106)"
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div>
            <label htmlFor="stu-batch" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Batch</label>
            <select
              id="stu-batch"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="stu-phone" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Phone (optional)</label>
            <input
              id="stu-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 9876543210"
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 px-4 rounded-lg bg-[#006a61] text-white text-sm font-display font-semibold hover:bg-[#005049] disabled:opacity-60 transition-colors"
            >
              {busy ? 'Creating...' : 'Create Student ID'}
            </button>
          </div>
        </div>
        <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
          Leave Student ID blank to assign the next free ID automatically, or enter a specific ID / roll number (<span className="font-mono">Y26BPH140001</span>) to restore a missing student.
        </p>
      </form>

      {/* Newly Provisioned Credentials Banner Table */}
      {recentCredentials.length > 0 && (
        <div className="no-print rounded-xl bg-[#e5eeff] dark:bg-[#163645] p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Newly Generated Student Credentials</h2>
            <button
              type="button"
              onClick={() => setRecentCredentials([])}
              className="text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd] hover:text-[#00242b]"
            >
              Clear Panel
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#c1c8ca] dark:border-[#1c4252] text-[#41484a] dark:text-[#9eb5bd]">
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Student ID</th>
                  <th className="py-2 pr-4">Default Password</th>
                  <th className="py-2 pr-4">Batch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d3e4fe] dark:divide-[#1c4252]">
                {recentCredentials.map((s) => (
                  <tr key={s.uid}>
                    <td className="py-2 pr-4 font-medium">{s.fullName}</td>
                    <td className="py-2 pr-4 font-mono font-semibold">{s.studentId}</td>
                    <td className="py-2 pr-4 font-mono">{s.defaultPassword}</td>
                    <td className="py-2 pr-4">{s.batchIds.map((id) => batches.find((b) => b.id === id)?.name || id).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full Student Directory */}
      <div className="no-print rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Student Roster ({students.length})</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search students"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, roll..."
              className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-1.5 text-xs text-[#00242b] dark:text-[#eaf1ff]"
            />
            <select
              aria-label="Filter by batch"
              value={filterBatch}
              onChange={(e) => setFilterBatch(e.target.value)}
              className="rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-1.5 text-xs text-[#00242b] dark:text-[#eaf1ff]"
            >
              <option value="all">All Batches</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#e5eeff] dark:border-[#163645] text-[#41484a] dark:text-[#9eb5bd]">
                <th className="py-2.5 pr-4">Student ID</th>
                <th className="py-2.5 pr-4">Name / Display</th>
                <th className="py-2.5 pr-4">Batch</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">XP</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
              {displayedStudents.map((stu) => (
                <tr key={stu.uid} className="hover:bg-[#eff4ff] dark:hover:bg-[#102a36]">
                  <td className="py-3 pr-4 font-mono font-semibold text-[#00242b] dark:text-[#eaf1ff] whitespace-nowrap">{stu.studentId}</td>
                  <td className="py-3 pr-4">
                    <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">{stu.fullName}</p>
                    <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd]">
                      {stu.displayName ? `@${stu.displayName}` : 'Onboarding pending'} · Roll {stu.rollNo}
                    </p>
                  </td>
                  <td className="py-3 pr-4">
                    <select
                      aria-label={`Change batch for ${stu.fullName}`}
                      value={stu.batchIds[0] || ''}
                      onChange={(e) => moveStudentBatch(stu.uid, e.target.value ? [e.target.value] : [])}
                      className="rounded border border-[#c1c8ca] dark:border-[#1c4252] bg-transparent px-2 py-1 text-xs max-w-[190px]"
                    >
                      {batches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    {stu.disabled ? (
                      <span className="text-[#ba1a1a] font-semibold">Disabled</span>
                    ) : stu.onboardingComplete ? (
                      <span className="text-[#006a61] dark:text-[#6bd8cb] font-semibold">Active</span>
                    ) : (
                      <span className="text-[#db8c00] font-semibold">First Login</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 font-mono tabular-nums">{stu.xp}</td>
                  <td className="py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        title="Print ID card"
                        aria-label={`Print ID card for ${stu.fullName}`}
                        onClick={() => setShowIdCards([stu])}
                        className="p-1.5 rounded hover:bg-[#e5eeff] dark:hover:bg-[#163645] text-[#41484a] dark:text-[#9eb5bd]"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Reset password"
                        aria-label={`Reset password for ${stu.fullName}`}
                        onClick={async () => {
                          const newPw = await resetStudentPassword(stu.uid);
                          if (newPw) addToast('success', `New default password for ${stu.studentId}: ${newPw}`);
                        }}
                        className="p-1.5 rounded hover:bg-[#e5eeff] dark:hover:bg-[#163645] text-[#006a61] dark:text-[#6bd8cb]"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title={stu.disabled ? 'Enable student' : 'Disable student'}
                        aria-label={`${stu.disabled ? 'Enable' : 'Disable'} ${stu.fullName}`}
                        onClick={() => toggleStudentDisabled(stu.uid)}
                        className="p-1.5 rounded hover:bg-[#e5eeff] dark:hover:bg-[#163645] text-[#db8c00]"
                      >
                        {stu.disabled ? <UserCheck className="w-3.5 h-3.5" /> : <UserMinus className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        title="Delete student"
                        aria-label={`Delete ${stu.fullName}`}
                        onClick={() => deleteStudentAccount(stu.uid)}
                        className="p-1.5 rounded hover:bg-[#e5eeff] dark:hover:bg-[#163645] text-[#ba1a1a]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!isFiltering && students.length > displayedStudents.length && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#eff4ff] dark:border-[#102a36] text-xs">
            <span className="text-[#41484a] dark:text-[#9eb5bd]">
              Showing {displayedStudents.length} of {students.length} students
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => Math.min(students.length, prev + 30))}
                className="px-3 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] font-semibold hover:bg-[#e5eeff]"
              >
                Show 30 more
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(students.length)}
                className="px-3 py-1.5 rounded-lg bg-[#006a61] text-white font-semibold hover:bg-[#005049]"
              >
                Show all ({students.length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Printable ID Cards Modal */}
      {showIdCards && (
        <div className="fixed inset-0 z-50 bg-[#001f26]/75 backdrop-blur-xs overflow-y-auto p-4 sm:p-8 flex items-start justify-center">
          <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-[#0d212b] p-6 space-y-6 shadow-xl">
            <div className="flex items-center justify-between no-print">
              <div>
                <h3 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">
                  Printable Student ID Cards ({showIdCards.length})
                </h3>
                <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                  Includes QR login link, Student ID, batch, and default password.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00242b] text-white text-xs font-semibold hover:bg-[#0e3a43]"
                >
                  <Printer className="w-4 h-4" />
                  Print Cards
                </button>
                <button
                  type="button"
                  aria-label="Close ID card preview"
                  onClick={() => setShowIdCards(null)}
                  className="p-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              {showIdCards.map((stu) => (
                <div
                  key={stu.uid}
                  className="rounded-xl border border-[#c1c8ca] bg-white text-[#00242b] p-5 flex items-center justify-between gap-4 break-inside-avoid"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        style={{ backgroundColor: institute.primaryColor }}
                        className="w-3 h-3 rounded-xs shrink-0"
                      />
                      <span className="text-xs font-bold uppercase tracking-wide text-[#0e3a43] truncate">
                        {institute.name}
                      </span>
                    </div>
                    <div>
                      <p className="font-display text-base font-bold text-[#00242b] truncate">{stu.fullName}</p>
                      <p className="text-xs text-[#41484a]">
                        Batch: {stu.batchIds.map((id) => batches.find((b) => b.id === id)?.name || id).join(', ')}
                      </p>
                    </div>
                    <div className="pt-1 space-y-0.5 text-xs font-mono">
                      <p>ID: <span className="font-bold">{stu.studentId}</span></p>
                      <p>Pass: <span className="font-bold">{stu.defaultPassword || '(Personal set)'}</span></p>
                    </div>
                  </div>
                  <div className="shrink-0 text-center">
                    <QRCodeBox value={`${loginUrl}?studentId=${stu.studentId}`} size={88} label={`Login QR for ${stu.studentId}`} />
                    <p className="text-[10px] text-[#41484a] mt-1">Scan to Login</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const BatchesManagementView: React.FC = () => {
  const { currentUser, users, batches, staffInvites, createBatch, createTeacherAccount, addToast } = useApp();
  const [batchName, setBatchName] = useState('');
  const [subjectsText, setSubjectsText] = useState('Pharmacology, Pharmaceutics');
  const [chaptersText, setChaptersText] = useState('Autonomic Nervous System, Pharmacokinetics, Dosage Forms');
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);

  const [teacherName, setTeacherName] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [teacherBatchId, setTeacherBatchId] = useState(batches[0]?.id || '');

  const teachers = users.filter((u) => u.role === 'teacher');

  const facultyDirectoryEntries = useMemo(() => {
    const activeByEmail = new Set(
      teachers.map((t) => (t.email || '').trim().toLowerCase()).filter(Boolean)
    );
    const items: Array<{
      key: string;
      name: string;
      email: string;
      statusLabel: string;
      isActive: boolean;
      batchNames: string;
    }> = [];

    for (const t of teachers) {
      const email = (t.email || '').trim().toLowerCase();
      const batchNames = (t.batchIds || [])
        .map((bid) => batches.find((b) => b.id === bid)?.name)
        .filter(Boolean)
        .join(', ');
      items.push({
        key: t.uid,
        name: t.fullName,
        email: email || 'Google / Staff Account',
        statusLabel: 'Active Teacher (Google Auth)',
        isActive: true,
        batchNames: batchNames || batches[0]?.name || 'All Batches',
      });
    }

    for (const inv of staffInvites) {
      const email = inv.email.trim().toLowerCase();
      if (activeByEmail.has(email)) continue;
      activeByEmail.add(email);
      const batchNames = (inv.batchIds || [])
        .map((bid) => batches.find((b) => b.id === bid)?.name)
        .filter(Boolean)
        .join(', ');
      items.push({
        key: inv.id,
        name: inv.fullName,
        email,
        statusLabel: 'Google Auth Enabled (Invited)',
        isActive: false,
        batchNames: batchNames || batches[0]?.name || 'I B.Pharm (2026-27)',
      });
    }

    for (const preEmail of PREAUTHORIZED_TEACHER_EMAILS) {
      const email = preEmail.trim().toLowerCase();
      if (activeByEmail.has(email)) continue;
      activeByEmail.add(email);
      items.push({
        key: `preauth_${email}`,
        name: email.split('@')[0],
        email,
        statusLabel: 'Google Auth Pre-Authorized',
        isActive: false,
        batchNames: batches[0]?.name || 'I B.Pharm (2026-27)',
      });
    }

    return items;
  }, [teachers, staffInvites, batches]);

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchName.trim()) return;
    await createBatch({
      name: batchName,
      subjects: subjectsText.split(',').map((s) => s.trim()).filter(Boolean),
      chapters: chaptersText.split(',').map((c) => c.trim()).filter(Boolean),
      teacherIds: selectedTeacherIds,
    });
    setBatchName('');
    addToast('success', 'Batch created with subjects and chapters.');
  };

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (teacherPassword.trim().length > 0 && teacherPassword.trim().length < 8) {
      addToast('error', 'Password must be at least 8 characters, or leave blank for Google Sign-In.');
      return;
    }
    const effectiveBatchId = teacherBatchId || batches[0]?.id || '';
    const res = await createTeacherAccount({
      fullName: teacherName,
      email: teacherEmail,
      password: teacherPassword.trim() || undefined,
      batchIds: effectiveBatchId ? [effectiveBatchId] : [],
    });
    if (res.error) {
      addToast('error', res.error);
      return;
    }
    setTeacherName('');
    setTeacherEmail('');
    setTeacherPassword('');
    if (res.warning) {
      addToast('info', res.warning);
      return;
    }
    addToast('success', `Teacher ${res.teacher?.fullName} created.`);
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
          Cohort Structure
        </p>
        <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">Batches &amp; Faculty</h1>
        <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
          Organize cohorts with subject &amp; chapter tags used across AI quizzes and analytics.
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <form onSubmit={handleCreateBatch} className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Create Batch</h2>
          <div>
            <label htmlFor="batch-name" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Batch Name</label>
            <input
              id="batch-name"
              type="text"
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              placeholder="B.Pharm Year 3 - Section A"
              required
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div>
            <label htmlFor="batch-subjects" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Subjects (comma-separated)</label>
            <input
              id="batch-subjects"
              type="text"
              value={subjectsText}
              onChange={(e) => setSubjectsText(e.target.value)}
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div>
            <label htmlFor="batch-chapters" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Chapters (comma-separated)</label>
            <input
              id="batch-chapters"
              type="text"
              value={chaptersText}
              onChange={(e) => setChaptersText(e.target.value)}
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div>
            <p className="font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">Assign Teachers</p>
            <div className="flex flex-wrap gap-2">
              {teachers.map((t) => {
                const active = selectedTeacherIds.includes(t.uid);
                return (
                  <button
                    key={t.uid}
                    type="button"
                    onClick={() =>
                      setSelectedTeacherIds((prev) =>
                        active ? prev.filter((id) => id !== t.uid) : [...prev, t.uid]
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26]'
                        : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'
                    }`}
                  >
                    {t.fullName}
                  </button>
                );
              })}
            </div>
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#006a61] text-white text-sm font-display font-semibold hover:bg-[#005049]">
            Create Batch
          </button>
        </form>

        {currentUser?.role === 'admin' && (
          <form onSubmit={handleCreateTeacher} className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Add Faculty / Teacher Account</h2>
            <div>
              <label htmlFor="t-name" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Full Name</label>
              <input
                id="t-name"
                type="text"
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="Prof. Anjali Menon"
                required
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
              />
            </div>
            <div>
              <label htmlFor="t-email" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Email</label>
              <input
                id="t-email"
                type="email"
                value={teacherEmail}
                onChange={(e) => setTeacherEmail(e.target.value)}
                placeholder="faculty@kvsrpharma.edu"
                required
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="t-pw" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                  Initial Password <span className="font-normal text-[#71787a]">(optional)</span>
                </label>
                <input
                  id="t-pw"
                  type="password"
                  value={teacherPassword}
                  onChange={(e) => setTeacherPassword(e.target.value)}
                  placeholder="Blank = Google Auth"
                  className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm font-mono text-[#00242b] dark:text-[#eaf1ff]"
                />
              </div>
              <div>
                <label htmlFor="t-batch" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Primary Batch</label>
                <select
                  id="t-batch"
                  value={teacherBatchId}
                  onChange={(e) => setTeacherBatchId(e.target.value)}
                  className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd]">
              Leave Initial Password blank to authorize the teacher email for one-click <span className="font-semibold">Continue with Google</span> sign-in.
            </p>
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-sm font-display font-semibold hover:bg-[#0e3a43]">
              Authorize / Add Teacher
            </button>
          </form>
        )}
      </div>

      {/* Faculty Google Auth Directory */}
      <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
              Faculty Directory &amp; Google Sign-In Access
            </h2>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
              Authorized faculty sign in via Faculty / Staff Login → Faculty / Teacher → Continue with Google.
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#006a61] dark:text-[#6bd8cb]">
            {facultyDirectoryEntries.length} authorized
          </span>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
          {facultyDirectoryEntries.map((entry) => (
            <div
              key={entry.key}
              className="rounded-lg border border-[#e5eeff] dark:border-[#163645] bg-[#f8f9ff] dark:bg-[#07131a] p-3.5 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff] truncate">
                  {entry.name}
                </p>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                    entry.isActive
                      ? 'bg-[#86f2e4]/40 text-[#005049] dark:bg-[#005049]/60 dark:text-[#86f2e4]'
                      : 'bg-[#e5eeff] text-[#00242b] dark:bg-[#163645] dark:text-[#6bd8cb]'
                  }`}
                >
                  {entry.isActive ? 'Active' : 'Google Ready'}
                </span>
              </div>
              <p className="text-xs font-mono text-[#006a61] dark:text-[#6bd8cb] truncate">{entry.email}</p>
              <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] truncate">
                Batch: {entry.batchNames}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Existing Batches List */}
      <div className="grid md:grid-cols-2 gap-4">
        {batches.map((b) => {
          const count = users.filter((u) => u.role === 'student' && u.batchIds.includes(b.id)).length;
          const assignedTeachers = teachers.filter((t) => b.teacherIds.includes(t.uid));
          return (
            <div key={b.id} className="rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">{b.name}</h3>
                <span className="text-xs font-mono text-[#006a61] dark:text-[#6bd8cb] font-bold flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> {count}
                </span>
              </div>
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                Faculty: {assignedTeachers.map((t) => t.fullName).join(', ') || 'Unassigned'}
              </p>
              <div className="text-xs text-[#41484a] dark:text-[#9eb5bd] space-y-1">
                <p><span className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">Subjects:</span> {b.subjects.join(' · ')}</p>
                <p><span className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">Chapters:</span> {b.chapters.join(' · ')}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const InstituteSettingsView: React.FC = () => {
  const { institute, updateInstituteSettings, addToast } = useApp();
  const [name, setName] = useState(institute.name);
  const [primaryColor, setPrimaryColor] = useState(institute.primaryColor);
  const [dailyLimit, setDailyLimit] = useState(institute.dailyAiLimitPerStudent);
  const [minPw, setMinPw] = useState(institute.minPasswordLength);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateInstituteSettings({
      name,
      primaryColor,
      dailyAiLimitPerStudent: Number(dailyLimit) || 10,
      minPasswordLength: Number(minPw) || 8,
    });
    addToast('success', 'College branding and policy settings saved.');
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
          Portal Governance
        </p>
        <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">College Portal &amp; Policies</h1>
        <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
          Customize college name, ID card colors, daily AI quiz limits, and password policy.
        </p>
      </div>
      <form onSubmit={handleSave} className="rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div>
          <label htmlFor="inst-name-set" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">College Name</label>
          <input
            id="inst-name-set"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
          />
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="inst-color-set" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Brand Color</label>
            <input
              id="inst-color-set"
              type="color"
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
              className="w-full h-10 rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] p-1"
            />
          </div>
          <div>
            <label htmlFor="inst-ai-limit" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Daily AI Quizzes / Student</label>
            <input
              id="inst-ai-limit"
              type="number"
              min={1}
              max={100}
              value={dailyLimit}
              onChange={(e) => setDailyLimit(Number(e.target.value))}
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm font-mono text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
          <div>
            <label htmlFor="inst-pw-min" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">Min Password Length</label>
            <input
              id="inst-pw-min"
              type="number"
              min={8}
              max={32}
              value={minPw}
              onChange={(e) => setMinPw(Number(e.target.value))}
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm font-mono text-[#00242b] dark:text-[#eaf1ff]"
            />
          </div>
        </div>
        <button type="submit" className="px-5 py-2.5 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-sm font-display font-semibold hover:bg-[#0e3a43]">
          Save College Settings
        </button>
      </form>
    </div>
  );
};

export const AuditLogView: React.FC = () => {
  const { auditLogs } = useApp();
  return (
    <div className="space-y-6">
      <div>
        <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
          Security &amp; Compliance
        </p>
        <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">Administrative Audit Log</h1>
        <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
          Immutable log of account creation, password resets, batch changes, and assignments.
        </p>
      </div>
      <div className="rounded-xl bg-white dark:bg-[#0d212b] overflow-hidden shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#e5eeff] dark:border-[#163645] text-[#41484a] dark:text-[#9eb5bd]">
                <th className="p-3.5">Timestamp</th>
                <th className="p-3.5">Actor</th>
                <th className="p-3.5">Action</th>
                <th className="p-3.5">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="p-3.5 font-mono text-[#41484a] dark:text-[#9eb5bd] whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="p-3.5 font-semibold text-[#00242b] dark:text-[#eaf1ff] whitespace-nowrap">{log.actorName}</td>
                  <td className="p-3.5 font-mono text-[#006a61] dark:text-[#6bd8cb] whitespace-nowrap">{log.action}</td>
                  <td className="p-3.5 text-[#41484a] dark:text-[#9eb5bd]">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
