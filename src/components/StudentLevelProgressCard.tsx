import React from 'react';
import { Award, Swords, TrendingUp } from 'lucide-react';
import type { StudentLevelingSummary } from '../utils/leveling';

interface StudentLevelProgressCardProps {
  summary: StudentLevelingSummary;
  onPracticeQuiz?: () => void;
  onEnterBattle?: () => void;
}

export const StudentLevelProgressCard: React.FC<StudentLevelProgressCardProps> = ({
  summary,
  onPracticeQuiz,
  onEnterBattle,
}) => {
  const { levelProgress, quizXp, battleXp, quizAttemptsCount, avgAccuracy, battlePlayed, battleWins } = summary;

  return (
    <section
      aria-label="Student Level Progress"
      data-testid="student-level-progress"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Level Progress
            </h2>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-xs font-medium text-blue-800 dark:text-blue-400">
              Level {levelProgress.level} {levelProgress.title}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            {levelProgress.totalXp.toLocaleString()} total XP · {levelProgress.xpToNextLevel.toLocaleString()} XP to Level {levelProgress.level + 1}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onPracticeQuiz && (
            <button
              type="button"
              onClick={onPracticeQuiz}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <TrendingUp className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              Practice Quiz
            </button>
          )}
          {onEnterBattle && (
            <button
              type="button"
              onClick={onEnterBattle}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900 transition-colors whitespace-nowrap shrink-0"
            >
              <Swords className="w-3.5 h-3.5" />
              Battle Room
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar Track */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Lv.{levelProgress.level} → Lv.{levelProgress.level + 1}
          </span>
          <span className="text-slate-600 dark:text-slate-400">
            {levelProgress.xpIntoLevel.toLocaleString()} / {levelProgress.xpRequiredForLevel.toLocaleString()} XP ({levelProgress.progressPercent}%)
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Level Progress"
          aria-valuenow={levelProgress.progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80"
        >
          <div
            data-testid="level-progress-fill"
            style={{
              transform: `scaleX(${
                levelProgress.progressPercent <= 0
                  ? 0
                  : Math.max(0.025, levelProgress.progressPercent / 100)
              })`,
            }}
            className="h-full w-full origin-left rounded-full bg-blue-800 dark:bg-blue-500 transition-transform duration-500 ease-out"
          />
        </div>
      </div>

      {/* Unboxed Quiz & Battle XP Contribution Summary */}
      <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 grid sm:grid-cols-2 gap-3 sm:gap-8 text-xs">
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            Quiz Performance XP
          </span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {quizXp.toLocaleString()} XP · {quizAttemptsCount} {quizAttemptsCount === 1 ? 'quiz' : 'quizzes'}
            {quizAttemptsCount > 0 ? ` (${avgAccuracy}% avg)` : ''}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 sm:pl-6 sm:border-l sm:border-slate-100 dark:sm:border-slate-800">
          <span className="text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
            <Swords className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            Battle Wins & Arena XP
          </span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {battleWins} {battleWins === 1 ? 'win' : 'wins'} · {battlePlayed} {battlePlayed === 1 ? 'battle' : 'battles'} · {battleXp.toLocaleString()} XP
          </span>
        </div>
      </div>
    </section>
  );
};
