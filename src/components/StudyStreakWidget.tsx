import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import type { Attempt, Flashcard, Submission } from '../types';
import {
  buildCalendarMonthGrid,
  buildStudyActivityMap,
  computeStreakInsights,
  toLocalDateKey,
  type CalendarDayCell,
} from '../utils/streakCalendar';

interface StudyStreakWidgetProps {
  userId: string;
  recordedStreak: number;
  attempts: Attempt[];
  flashcards: Flashcard[];
  submissions?: Submission[];
  onPracticeToday?: () => void;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getCellSurfaceClasses(cell: CalendarDayCell, isSelected: boolean): string {
  const intensity = cell.activity?.intensity ?? 0;

  let tone = 'bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 border-slate-200/80 dark:border-slate-800';
  if (!cell.inCurrentMonth) {
    tone = 'bg-transparent text-slate-400/60 dark:text-slate-600 border-transparent';
  } else if (cell.isFuture) {
    tone = 'bg-slate-50/40 dark:bg-slate-900/40 text-slate-400 dark:text-slate-600 border-slate-100 dark:border-slate-800/60';
  } else if (intensity === 1) {
    tone = 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-900';
  } else if (intensity === 2) {
    tone = 'bg-emerald-200 dark:bg-emerald-900/75 text-emerald-950 dark:text-emerald-100 border-emerald-300 dark:border-emerald-800';
  } else if (intensity === 3) {
    tone = 'bg-emerald-500 dark:bg-emerald-700 text-white border-emerald-600 dark:border-emerald-600';
  } else if (intensity === 4) {
    tone = 'bg-emerald-700 dark:bg-emerald-500 text-white dark:text-slate-950 border-emerald-800 dark:border-emerald-400';
  }

  const ring = isSelected
    ? 'ring-2 ring-blue-700 dark:ring-blue-400 ring-offset-1 ring-offset-white dark:ring-offset-slate-900'
    : cell.isToday
    ? 'ring-2 ring-amber-500 dark:ring-amber-400'
    : '';

  return `${tone} ${ring}`;
}

export const StudyStreakWidget: React.FC<StudyStreakWidgetProps> = ({
  userId,
  recordedStreak,
  attempts,
  flashcards,
  submissions = [],
  onPracticeToday,
}) => {
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => toLocalDateKey(today), [today]);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  const activityMap = useMemo(
    () => buildStudyActivityMap(attempts, flashcards, userId, submissions),
    [attempts, flashcards, userId, submissions]
  );

  const insights = useMemo(
    () => computeStreakInsights(activityMap, recordedStreak, today),
    [activityMap, recordedStreak, today]
  );

  const calendarCells = useMemo(
    () => buildCalendarMonthGrid(viewYear, viewMonth, activityMap, today),
    [viewYear, viewMonth, activityMap, today]
  );

  const selectedActivity = activityMap[selectedDateKey] || null;
  const formattedSelectedDate = useMemo(() => {
    const [y, m, d] = selectedDateKey.split('-').map(Number);
    if (!y || !m || !d) return selectedDateKey;
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }, [selectedDateKey]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
    if (isCurrentMonth) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const isViewingCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();

  return (
    <section
      aria-label="Study streak and activity calendar"
      data-testid="study-streak-widget"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
    >
      {/* Header Row: Streak Count + Animated Flame */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Daily Study Streak
            </h2>
          </div>

          <div className="flex items-baseline gap-2.5">
            <span
              className="gyan-streak-flame inline-flex items-center justify-center text-2xl leading-none select-none"
              aria-hidden="true"
            >
              🔥
            </span>
            <p className="font-mono text-3xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-50">
              {insights.currentStreak}{' '}
              <span className="text-base font-semibold text-slate-600 dark:text-slate-400">
                {insights.currentStreak === 1 ? 'day' : 'days'}
              </span>
            </p>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400">
            {insights.engagementMessage}
          </p>
        </div>

        {onPracticeToday && !insights.studiedToday && (
          <button
            type="button"
            onClick={onPracticeToday}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Study Today
          </button>
        )}
      </div>

      {/* Clean Unboxed Streak Summary Metadata */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
        <span>Best: {insights.longestStreak}d</span>
        <span aria-hidden="true">·</span>
        <span>Active (30d): {insights.activeDaysLast30}d</span>
        <span aria-hidden="true">·</span>
        <span className={insights.studiedToday ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
          {insights.studiedToday ? 'Today complete' : 'Today pending'}
        </span>
      </div>

      {/* Calendar Navigation & Month Label */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <CalendarIcon className="w-3.5 h-3.5 text-slate-500" />
            <span>
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              disabled={isViewingCurrentMonth}
              aria-label="Next month"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 7-Column Calendar Grid */}
        <div role="grid" aria-label={`${MONTH_NAMES[viewMonth]} ${viewYear} study calendar`} className="space-y-1.5">
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
            {WEEKDAY_LABELS.map((day) => (
              <div
                key={day}
                className="text-[11px] font-medium text-slate-500 dark:text-slate-400 py-0.5"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {calendarCells.map((cell) => {
              const isSelected = cell.dateKey === selectedDateKey;
              const act = cell.activity;
              const ariaLabel = act
                ? `${cell.dateKey}: ${act.quizzesCount} quizzes, ${act.questionsAnswered} questions, ${act.flashcardsCount} flashcards`
                : `${cell.dateKey}: No recorded study activity`;

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => setSelectedDateKey(cell.dateKey)}
                  aria-label={ariaLabel}
                  aria-pressed={isSelected}
                  className={`h-8 sm:h-9 rounded-md border text-[11px] font-mono tabular-nums font-medium flex items-center justify-center transition-transform duration-150 hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 ${getCellSurfaceClasses(
                    cell,
                    isSelected
                  )}`}
                >
                  {cell.dayNumber}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Detail & Legend */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="text-slate-600 dark:text-slate-300 min-w-0">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{formattedSelectedDate}</span>
            <span className="mx-1.5 text-slate-400">·</span>
            {selectedActivity ? (
              <span className="font-mono tabular-nums">
                {selectedActivity.quizzesCount} {selectedActivity.quizzesCount === 1 ? 'quiz' : 'quizzes'},{' '}
                {selectedActivity.questionsAnswered} Qs
                {selectedActivity.flashcardsCount > 0 ? `, ${selectedActivity.flashcardsCount} cards` : ''}
                {selectedActivity.avgAccuracy !== null ? ` (${selectedActivity.avgAccuracy}% avg)` : ''}
              </span>
            ) : (
              <span className="text-slate-500">No study sessions logged</span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 text-[11px] text-slate-500" aria-label="Activity intensity legend">
            <span>Less</span>
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900" />
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-200 dark:bg-emerald-900/75 border border-emerald-300 dark:border-emerald-800" />
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 dark:bg-emerald-700" />
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-700 dark:bg-emerald-500" />
            <span>More</span>
          </div>
        </div>
      </div>
    </section>
  );
};
