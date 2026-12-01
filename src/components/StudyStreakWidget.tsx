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
  flashcards?: Flashcard[];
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

  let tone = 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]';
  if (!cell.inCurrentMonth) {
    tone = 'bg-transparent text-[#71787a]/45 dark:text-[#71787a]/40';
  } else if (cell.isFuture) {
    tone = 'bg-[#eff4ff]/40 dark:bg-[#102a36]/40 text-[#71787a]/60';
  } else if (intensity === 1) {
    tone = 'bg-[#86f2e4]/45 dark:bg-[#005049]/50 text-[#005049] dark:text-[#86f2e4]';
  } else if (intensity === 2) {
    tone = 'bg-[#86f2e4] dark:bg-[#006a61]/70 text-[#00201d] dark:text-[#eaf1ff]';
  } else if (intensity === 3) {
    tone = 'bg-[#006a61] dark:bg-[#006a61] text-white';
  } else if (intensity === 4) {
    tone = 'bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#00242b]';
  }

  const ring = isSelected
    ? 'ring-2 ring-[#00242b] dark:ring-[#86f2e4] ring-offset-1 ring-offset-white dark:ring-offset-[#0d212b]'
    : cell.isToday
    ? 'ring-2 ring-[#db8c00] dark:ring-[#ffb95f]'
    : '';

  return `${tone} ${ring}`;
}

export const StudyStreakWidget: React.FC<StudyStreakWidgetProps> = ({
  userId,
  recordedStreak,
  attempts,
  flashcards = [],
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
      className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_8px_rgba(0,0,0,0.28)] p-5 sm:p-6 space-y-4"
    >
      {/* Header Row: Streak Count + Animated Flame */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
            Daily Study Streak
          </h2>

          <div className="flex items-baseline gap-2.5">
            <span
              className="gyan-streak-flame inline-flex items-center justify-center text-2xl leading-none select-none"
              aria-hidden="true"
            >
              🔥
            </span>
            <p className="font-mono text-3xl font-bold tracking-tight tabular-nums text-[#00242b] dark:text-[#eaf1ff]">
              {insights.currentStreak}{' '}
              <span className="text-base font-semibold text-[#41484a] dark:text-[#9eb5bd]">
                {insights.currentStreak === 1 ? 'day' : 'days'}
              </span>
            </p>
          </div>

          <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
            {insights.engagementMessage}
          </p>
        </div>

        {onPracticeToday && !insights.studiedToday && (
          <button
            type="button"
            onClick={onPracticeToday}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00242b] text-white text-xs font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#86f2e4]" />
            Study Today
          </button>
        )}
      </div>

      {/* Streak Summary Strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
        <span className="px-2 py-0.5 rounded bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff]">
          Best: {insights.longestStreak}d
        </span>
        <span className="px-2 py-0.5 rounded bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff]">
          Active (30d): {insights.activeDaysLast30}d
        </span>
        <span
          className={`px-2 py-0.5 rounded font-semibold ${
            insights.studiedToday
              ? 'bg-[#86f2e4]/60 dark:bg-[#005049]/50 text-[#005049] dark:text-[#86f2e4]'
              : 'bg-[#ffddb8]/70 dark:bg-[#4d2e00]/50 text-[#653e00] dark:text-[#ffb95f]'
          }`}
        >
          {insights.studiedToday ? 'Today complete' : 'Today pending'}
        </span>
      </div>

      {/* Calendar Navigation & Month Label */}
      <div className="pt-3 border-t border-[#e5eeff] dark:border-[#163645] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#00242b] dark:text-[#eaf1ff]">
            <CalendarIcon className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
            <span>
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              className="p-1.5 rounded-md bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#163645] transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              disabled={isViewingCurrentMonth}
              aria-label="Next month"
              className="p-1.5 rounded-md bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#163645] disabled:opacity-40 disabled:pointer-events-none transition-colors"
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
                className="text-[11px] font-display font-semibold text-[#71787a] dark:text-[#9eb5bd] py-0.5"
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
                ? `${cell.dateKey}: ${act.quizzesCount} quizzes, ${act.questionsAnswered} questions`
                : `${cell.dateKey}: No recorded study activity`;

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => setSelectedDateKey(cell.dateKey)}
                  aria-label={ariaLabel}
                  aria-pressed={isSelected}
                  className={`h-8 sm:h-9 rounded-md text-[11px] font-mono tabular-nums font-semibold flex items-center justify-center transition-transform duration-150 hover:scale-[1.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#006a61] ${getCellSurfaceClasses(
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
        <div className="pt-2.5 border-t border-[#e5eeff] dark:border-[#163645] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="text-[#41484a] dark:text-[#9eb5bd] min-w-0">
            <span className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">{formattedSelectedDate}</span>
            <span className="mx-1.5 text-[#71787a]">·</span>
            {selectedActivity ? (
              <span className="font-mono tabular-nums">
                {selectedActivity.quizzesCount} {selectedActivity.quizzesCount === 1 ? 'quiz' : 'quizzes'},{' '}
                {selectedActivity.questionsAnswered} Qs
                {selectedActivity.avgAccuracy !== null ? ` (${selectedActivity.avgAccuracy}% avg)` : ''}
              </span>
            ) : (
              <span>No study sessions logged</span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 text-[11px] text-[#71787a] dark:text-[#9eb5bd]" aria-label="Activity intensity legend">
            <span>Less</span>
            <span className="w-2.5 h-2.5 rounded-xs bg-[#eff4ff] dark:bg-[#102a36]" />
            <span className="w-2.5 h-2.5 rounded-xs bg-[#86f2e4]/45 dark:bg-[#005049]/50" />
            <span className="w-2.5 h-2.5 rounded-xs bg-[#86f2e4] dark:bg-[#006a61]/70" />
            <span className="w-2.5 h-2.5 rounded-xs bg-[#006a61]" />
            <span className="w-2.5 h-2.5 rounded-xs bg-[#00242b] dark:bg-[#6bd8cb]" />
            <span>More</span>
          </div>
        </div>
      </div>
    </section>
  );
};
