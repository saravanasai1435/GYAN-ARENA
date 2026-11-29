import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  KeyRound,
  Plus,
  Printer,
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
import { computeAllStudentsTopicProgress } from '../utils/docTopics';
import { detectPerformanceAlerts, formatDurationCompact } from '../utils/quizScoring';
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
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {currentUser?.role === 'admin' ? `${institute.name} — Admin Overview` : `Faculty Workspace — ${currentUser?.fullName}`}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            College Code: <span className="font-mono font-semibold">{institute.code}</span> · Daily AI quota: {institute.dailyAiLimitPerStudent}/student
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('study_docs')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs sm:text-sm font-semibold hover:bg-blue-900 transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Upload Doc & Topics
          </button>
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Student
          </button>
          <button
            type="button"
            onClick={() => onNavigate('batches')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Create Batch
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigate('analytics');
              addToast('info', 'Viewing full institute analytics.');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Deep Analytics
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Students</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{students.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {currentUser?.role === 'admin' ? 'Teachers & Batches' : 'My Assigned Batches'}
          </p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">
            {currentUser?.role === 'admin' ? `${teachers.length} / ${batches.length}` : myBatches.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Quizzes & Assignments</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">
            {quizzes.length} / {assignments.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Recorded Attempts</p>
          <p className="font-mono text-2xl font-bold mt-1 tabular-nums">{attempts.length}</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* 7-Day Activity Chart */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">7-Day Quiz Activity</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {attempts.length} total attempts
            </span>
          </div>
          <div className="h-44 flex items-end justify-between gap-3 pt-4">
            {dailyActivity.map((day) => {
              const heightPct = Math.max(8, Math.round((day.count / maxDaily) * 100));
              return (
                <div key={day.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">{day.count}</span>
                  <div className="w-full max-w-[44px] bg-slate-100 dark:bg-slate-800 rounded-md h-28 flex items-end overflow-hidden">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full bg-blue-800 dark:bg-blue-600 rounded-t-md transition-all"
                    />
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{day.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Students Needing Attention */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">Students Needing Attention</h2>
            <span className="text-xs font-mono text-amber-700 dark:text-amber-400 tabular-nums">
              {alerts.length} alerts
            </span>
          </div>
          {alerts.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No score drops or inactivity alerts detected.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
              {alerts.slice(0, 6).map((alert, idx) => {
                const stu = users.find((u) => u.uid === alert.userId);
                return (
                  <div key={`${alert.userId}-${idx}`} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {stu?.fullName || alert.userId} · <span className="font-mono">{stu?.studentId}</span>
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{alert.message}</p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        alert.severity === 'high' ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {alert.type === 'score_drop' ? '▲ 15%+ Drop' : 'Inactive 7d+'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Every Student Topic Progress Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold">
              Every Student Topic Progress ({filteredStudentProgress.length} of {students.length} students)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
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
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 w-44"
            />
            <select
              aria-label="Filter progress by batch"
              value={progressBatchFilter}
              onChange={(e) => {
                setProgressBatchFilter(e.target.value);
                setProgressPage(1);
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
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
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-3">Student</th>
                <th className="py-2 pr-3">Topics Completed</th>
                <th className="py-2 pr-3 text-right">Avg Accuracy</th>
                <th className="py-2 pr-3 text-right">Attempts</th>
                <th className="py-2 pr-3 text-right">Time Taken</th>
                <th className="py-2 pr-3">Where to Improve</th>
                <th className="py-2 text-right">Breakdown</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleProgressRows.map((row) => {
                const isExpanded = expandedProgressUid === row.student.uid;
                return (
                  <React.Fragment key={row.student.uid}>
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.student.fullName}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {row.student.studentId} {row.student.rollNo ? `· ${row.student.rollNo}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 min-w-[150px]">
                        <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                          <span
                            className={
                              row.completedTopics > 0
                                ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                                : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            {row.completedTopics} / {row.totalTopics}
                          </span>
                          <span className="text-slate-500">{row.completionPercent}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            style={{ width: `${row.completionPercent}%` }}
                            className={`h-full ${
                              row.completedTopics === row.totalTopics && row.totalTopics > 0
                                ? 'bg-emerald-600'
                                : row.completedTopics > 0
                                  ? 'bg-emerald-500'
                                  : 'bg-indigo-400'
                            }`}
                          />
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                        {row.totalAttempts > 0 ? `${row.avgAccuracy}%` : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        {row.totalAttempts}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {row.totalTimeTakenSec > 0 ? formatDurationCompact(row.totalTimeTakenSec) : '—'}
                      </td>
                      <td className="py-2.5 pr-3 max-w-[220px] truncate text-slate-600 dark:text-slate-300">
                        {row.weakestFocus}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedProgressUid(isExpanded ? null : row.student.uid)
                          }
                          className="inline-flex items-center gap-1 text-blue-800 dark:text-blue-400 hover:underline font-medium"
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
                        <td colSpan={7} className="py-3 px-4 bg-slate-50 dark:bg-slate-950">
                          <div className="space-y-3">
                            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                              {row.summary.perTopic.map((item) => (
                                <div
                                  key={item.topic.id}
                                  className={`rounded-lg border p-3 text-xs space-y-1 ${
                                    item.completed
                                      ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/25'
                                      : item.status === 'needs_retry'
                                        ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-950/20'
                                        : 'border-indigo-300 bg-indigo-50/40 dark:bg-indigo-950/20'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      #{item.topic.order} {item.topic.title}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                        item.completed
                                          ? 'bg-emerald-600 text-white'
                                          : item.status === 'needs_retry'
                                            ? 'bg-amber-600 text-white'
                                            : 'bg-indigo-600 text-white'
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
                                  <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                                    Attempts: {item.attemptsCount}
                                    {item.attemptsToComplete ? ` (Done in ${item.attemptsToComplete})` : ''} · Best:{' '}
                                    {item.bestAccuracy !== null ? `${item.bestAccuracy}%` : '—'} · Time:{' '}
                                    {item.totalTimeTakenSec > 0 ? formatDurationCompact(item.totalTimeTakenSec) : '—'}
                                  </p>
                                  {item.whereToImprove[0] && (
                                    <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                                      {item.whereToImprove[0]}
                                    </p>
                                  )}
                                </div>
                              ))}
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

        {filteredStudentProgress.length > pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="text-slate-500">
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
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safeProgressPage >= totalProgressPages}
                    onClick={() => setProgressPage((p) => Math.min(totalProgressPages, p + 1))}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    Next
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowAllProgressRows((s) => !s)}
                className="px-2.5 py-1 rounded border border-blue-700 text-blue-800 dark:text-blue-400 font-medium"
              >
                {showAllProgressRows ? 'Paginate (15/page)' : `Show All (${filteredStudentProgress.length})`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Batches Overview */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="font-display text-base font-semibold">Active Batches</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {myBatches.map((batch) => {
            const count = students.filter((s) => s.batchIds.includes(batch.id)).length;
            return (
              <div key={batch.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">{batch.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {count} students · {batch.subjects.length} subjects · {batch.chapters.length} chapters
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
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
    institute,
    users,
    batches,
    createStudentAccount,
    bulkCreateStudents,
    resetStudentPassword,
    toggleStudentDisabled,
    moveStudentBatch,
    deleteStudentAccount,
    addToast,
  } = useApp();

  const [fullName, setFullName] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [batchId, setBatchId] = useState(batches[0]?.id || '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [search, setSearch] = useState('');
  const [filterBatch, setFilterBatch] = useState('all');
  const [recentCredentials, setRecentCredentials] = useState<UserProfile[]>([]);
  const [showIdCards, setShowIdCards] = useState<UserProfile[] | null>(null);
  const [busy, setBusy] = useState(false);

  const students = useMemo(
    () =>
      users
        .filter((u) => u.role === 'student')
        .filter((u) => filterBatch === 'all' || u.batchIds.includes(filterBatch))
        .filter(
          (u) =>
            !search.trim() ||
            u.fullName.toLowerCase().includes(search.toLowerCase()) ||
            (u.studentId || '').toLowerCase().includes(search.toLowerCase()) ||
            (u.rollNo || '').toLowerCase().includes(search.toLowerCase())
        ),
    [users, filterBatch, search]
  );

  const handleCreateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await createStudentAccount({ fullName, rollNo, batchId, phone, email });
    setBusy(false);
    if (res.error) {
      addToast('error', res.error);
      return;
    }
    if (res.student) {
      setRecentCredentials((prev) => [res.student!, ...prev]);
      setFullName('');
      setRollNo('');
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
    const res = await bulkCreateStudents(rows);
    setRecentCredentials((prev) => [...res.created, ...prev]);
    addToast('success', `Provisioned ${res.created.length} students from CSV.`);
    e.target.value = '';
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

  const loginUrl = typeof window !== 'undefined' ? window.location.origin : 'https://gyanarena.edu';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold">Student Account Provisioning</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Create students individually or via CSV upload. Student IDs and non-ambiguous passwords are generated automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
            <Upload className="w-4 h-4" />
            <span>Upload CSV</span>
            <input type="file" accept=".csv,text/csv" onChange={handleCsvUpload} className="sr-only" />
          </label>
          <button
            type="button"
            onClick={() => handleDownloadCredentialsCsv(recentCredentials.length ? recentCredentials : students)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowIdCards(recentCredentials.length ? recentCredentials : students.slice(0, 8))}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs sm:text-sm font-semibold hover:bg-blue-900"
          >
            <Printer className="w-4 h-4" />
            <span>Print ID Cards</span>
          </button>
        </div>
      </div>

      {/* Create Student Form */}
      <form
        onSubmit={handleCreateSingle}
        className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold">Add Single Student</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label htmlFor="stu-fullname" className="block text-xs font-medium mb-1">Full Name</label>
            <input
              id="stu-fullname"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Neha Kulkarni"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="stu-roll" className="block text-xs font-medium mb-1">Roll No</label>
            <input
              id="stu-roll"
              type="text"
              value={rollNo}
              onChange={(e) => setRollNo(e.target.value)}
              placeholder="R-221"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="stu-batch" className="block text-xs font-medium mb-1">Batch</label>
            <select
              id="stu-batch"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="stu-phone" className="block text-xs font-medium mb-1">Phone (optional)</label>
            <input
              id="stu-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 9876543210"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 disabled:opacity-60 transition-colors"
            >
              {busy ? 'Creating...' : 'Create Student ID'}
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          CSV format: <span className="font-mono">Name, Roll No, Batch Name, Phone, Email</span>.
        </p>
      </form>

      {/* Newly Provisioned Credentials Banner Table */}
      {recentCredentials.length > 0 && (
        <div className="no-print rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">Newly Generated Student Credentials</h2>
            <button
              type="button"
              onClick={() => setRecentCredentials([])}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Clear Panel
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-blue-200 dark:border-blue-900 text-slate-600 dark:text-slate-300">
                  <th className="py-2 pr-4">Name</th>
                  <th className="py-2 pr-4">Student ID</th>
                  <th className="py-2 pr-4">Default Password</th>
                  <th className="py-2 pr-4">Batch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-100 dark:divide-blue-900/40">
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
      <div className="no-print rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold">Student Roster ({students.length})</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search students"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, roll..."
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
            />
            <select
              aria-label="Filter by batch"
              value={filterBatch}
              onChange={(e) => setFilterBatch(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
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
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 pr-4">Student ID</th>
                <th className="py-2.5 pr-4">Name / Display</th>
                <th className="py-2.5 pr-4">Batch</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">XP</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {students.map((stu) => (
                <tr key={stu.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 pr-4 font-mono font-semibold whitespace-nowrap">{stu.studentId}</td>
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{stu.fullName}</p>
                    <p className="text-[11px] text-slate-500">
                      {stu.displayName ? `@${stu.displayName}` : 'Onboarding pending'} · Roll {stu.rollNo}
                    </p>
                  </td>
                  <td className="py-3 pr-4">
                    <select
                      aria-label={`Change batch for ${stu.fullName}`}
                      value={stu.batchIds[0] || ''}
                      onChange={(e) => moveStudentBatch(stu.uid, e.target.value ? [e.target.value] : [])}
                      className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs max-w-[190px]"
                    >
                      {batches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    {stu.disabled ? (
                      <span className="text-red-700 dark:text-red-400 font-medium">Disabled</span>
                    ) : stu.onboardingComplete ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">Active</span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">First Login</span>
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
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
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
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-blue-700 dark:text-blue-400"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title={stu.disabled ? 'Enable student' : 'Disable student'}
                        aria-label={`${stu.disabled ? 'Enable' : 'Disable'} ${stu.fullName}`}
                        onClick={() => toggleStudentDisabled(stu.uid)}
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-amber-700 dark:text-amber-400"
                      >
                        {stu.disabled ? <UserCheck className="w-3.5 h-3.5" /> : <UserMinus className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        title="Delete student"
                        aria-label={`Delete ${stu.fullName}`}
                        onClick={() => deleteStudentAccount(stu.uid)}
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-red-700 dark:text-red-400"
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
      </div>

      {/* Printable ID Cards Modal */}
      {showIdCards && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 overflow-y-auto p-4 sm:p-8 flex items-start justify-center">
          <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-6">
            <div className="flex items-center justify-between no-print">
              <div>
                <h3 className="font-display text-lg font-bold">Printable Student ID Cards ({showIdCards.length})</h3>
                <p className="text-xs text-slate-500">Includes QR login link, Student ID, batch, and default password.</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
                >
                  <Printer className="w-4 h-4" />
                  Print Cards
                </button>
                <button
                  type="button"
                  aria-label="Close ID card preview"
                  onClick={() => setShowIdCards(null)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              {showIdCards.map((stu) => (
                <div
                  key={stu.uid}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white text-slate-900 p-5 flex items-center justify-between gap-4 break-inside-avoid"
                >
                  <div className="space-y-2 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        style={{ backgroundColor: institute.primaryColor }}
                        className="w-3 h-3 rounded-xs shrink-0"
                      />
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-700 truncate">
                        {institute.name}
                      </span>
                    </div>
                    <div>
                      <p className="font-display text-base font-bold text-slate-900 truncate">{stu.fullName}</p>
                      <p className="text-xs text-slate-600">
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
                    <p className="text-[10px] text-slate-500 mt-1">Scan to Login</p>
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
  const { currentUser, users, batches, createBatch, createTeacherAccount, addToast } = useApp();
  const [batchName, setBatchName] = useState('');
  const [subjectsText, setSubjectsText] = useState('Pharmacology, Pharmaceutics');
  const [chaptersText, setChaptersText] = useState('Autonomic Nervous System, Pharmacokinetics, Dosage Forms');
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<string[]>([]);

  const [teacherName, setTeacherName] = useState('');
  const [teacherEmail, setTeacherEmail] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('GyanStaff2026');
  const [teacherBatchId, setTeacherBatchId] = useState(batches[0]?.id || '');

  const teachers = users.filter((u) => u.role === 'teacher');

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
    const res = await createTeacherAccount({
      fullName: teacherName,
      email: teacherEmail,
      password: teacherPassword,
      batchIds: teacherBatchId ? [teacherBatchId] : [],
    });
    if (res.error) {
      addToast('error', res.error);
      return;
    }
    setTeacherName('');
    setTeacherEmail('');
    addToast('success', `Teacher ${res.teacher?.fullName} created.`);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold">Batches & Faculty</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Organize cohorts with subject & chapter tags used across AI quizzes and analytics.
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <form onSubmit={handleCreateBatch} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="font-display text-base font-semibold">Create Batch</h2>
          <div>
            <label htmlFor="batch-name" className="block text-xs font-medium mb-1">Batch Name</label>
            <input
              id="batch-name"
              type="text"
              value={batchName}
              onChange={(e) => setBatchName(e.target.value)}
              placeholder="B.Pharm Year 3 - Section A"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="batch-subjects" className="block text-xs font-medium mb-1">Subjects (comma-separated)</label>
            <input
              id="batch-subjects"
              type="text"
              value={subjectsText}
              onChange={(e) => setSubjectsText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="batch-chapters" className="block text-xs font-medium mb-1">Chapters (comma-separated)</label>
            <input
              id="batch-chapters"
              type="text"
              value={chaptersText}
              onChange={(e) => setChaptersText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <p className="text-xs font-medium mb-1.5">Assign Teachers</p>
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
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                      active
                        ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.fullName}
                  </button>
                );
              })}
            </div>
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900">
            Create Batch
          </button>
        </form>

        {currentUser?.role === 'admin' && (
          <form onSubmit={handleCreateTeacher} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-semibold">Add Faculty / Teacher Account</h2>
            <div>
              <label htmlFor="t-name" className="block text-xs font-medium mb-1">Full Name</label>
              <input
                id="t-name"
                type="text"
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                placeholder="Prof. Anjali Menon"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="t-email" className="block text-xs font-medium mb-1">Email</label>
              <input
                id="t-email"
                type="email"
                value={teacherEmail}
                onChange={(e) => setTeacherEmail(e.target.value)}
                placeholder="faculty@kvsrpharma.edu"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="t-pw" className="block text-xs font-medium mb-1">Initial Password</label>
                <input
                  id="t-pw"
                  type="text"
                  value={teacherPassword}
                  onChange={(e) => setTeacherPassword(e.target.value)}
                  minLength={8}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label htmlFor="t-batch" className="block text-xs font-medium mb-1">Primary Batch</label>
                <select
                  id="t-batch"
                  value={teacherBatchId}
                  onChange={(e) => setTeacherBatchId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900">
              Create Teacher
            </button>
          </form>
        )}
      </div>

      {/* Existing Batches List */}
      <div className="grid md:grid-cols-2 gap-4">
        {batches.map((b) => {
          const count = users.filter((u) => u.role === 'student' && u.batchIds.includes(b.id)).length;
          const assignedTeachers = teachers.filter((t) => b.teacherIds.includes(t.uid));
          return (
            <div key={b.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">{b.name}</h3>
                <span className="text-xs font-mono text-slate-500 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> {count}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Faculty: {assignedTeachers.map((t) => t.fullName).join(', ') || 'Unassigned'}
              </p>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <p><span className="font-medium">Subjects:</span> {b.subjects.join(' · ')}</p>
                <p><span className="font-medium">Chapters:</span> {b.chapters.join(' · ')}</p>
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
        <h1 className="font-display text-2xl font-bold">College Portal & Policies</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Customize college name, ID card colors, daily AI quiz limits, and password policy.
        </p>
      </div>
      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <label htmlFor="inst-name-set" className="block text-xs font-medium mb-1">College Name</label>
          <input
            id="inst-name-set"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
          />
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="inst-color-set" className="block text-xs font-medium mb-1">Brand Color</label>
            <input
              id="inst-color-set"
              type="color"
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
              className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 p-1"
            />
          </div>
          <div>
            <label htmlFor="inst-ai-limit" className="block text-xs font-medium mb-1">Daily AI Quizzes / Student</label>
            <input
              id="inst-ai-limit"
              type="number"
              min={1}
              max={100}
              value={dailyLimit}
              onChange={(e) => setDailyLimit(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="inst-pw-min" className="block text-xs font-medium mb-1">Min Password Length</label>
            <input
              id="inst-pw-min"
              type="number"
              min={8}
              max={32}
              value={minPw}
              onChange={(e) => setMinPw(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>
        <button type="submit" className="px-5 py-2.5 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900">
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
        <h1 className="font-display text-2xl font-bold">Administrative Audit Log</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Immutable log of account creation, password resets, batch changes, and assignments.
        </p>
      </div>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="p-3.5">Timestamp</th>
                <th className="p-3.5">Actor</th>
                <th className="p-3.5">Action</th>
                <th className="p-3.5">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="p-3.5 font-mono text-slate-500 whitespace-nowrap">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="p-3.5 font-medium whitespace-nowrap">{log.actorName}</td>
                  <td className="p-3.5 font-mono text-blue-800 dark:text-blue-400 whitespace-nowrap">{log.action}</td>
                  <td className="p-3.5 text-slate-600 dark:text-slate-300">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
