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
      className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_8px_rgba(0,0,0,0.28)] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">
              Level Progress
            </h2>
            <span className="px-2 py-0.5 rounded bg-[#86f2e4]/60 dark:bg-[#005049]/60 text-[#005049] dark:text-[#86f2e4] font-display text-[11px] font-bold">
              Level {levelProgress.level} {levelProgress.title}
            </span>
          </div>
          <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] font-mono tabular-nums">
            {levelProgress.totalXp.toLocaleString()} total XP · {levelProgress.xpToNextLevel.toLocaleString()} XP to Level {levelProgress.level + 1}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onPracticeQuiz && (
            <button
              type="button"
              onClick={onPracticeQuiz}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] dark:hover:bg-[#1c4252] transition-colors whitespace-nowrap shrink-0"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
              Practice Quiz
            </button>
          )}
          {onEnterBattle && (
            <button
              type="button"
              onClick={onEnterBattle}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00242b] text-white text-xs font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Swords className="w-3.5 h-3.5 text-[#86f2e4]" />
              Battle Room
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar Track */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
          <span className="font-bold text-[#00242b] dark:text-[#eaf1ff]">
            Lv.{levelProgress.level} &rarr; Lv.{levelProgress.level + 1}
          </span>
          <span className="text-[#41484a] dark:text-[#9eb5bd]">
            {levelProgress.xpIntoLevel.toLocaleString()} / {levelProgress.xpRequiredForLevel.toLocaleString()} XP ({levelProgress.progressPercent}%)
          </span>
        </div>

        <div
          role="progressbar"
          aria-label="Level Progress"
          aria-valuenow={levelProgress.progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-3 w-full overflow-hidden rounded-full bg-[#e5eeff] dark:bg-[#163645]"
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
            className="h-full w-full origin-left rounded-full bg-[#006a61] dark:bg-[#6bd8cb] transition-transform duration-500 ease-out"
          />
        </div>
      </div>

      {/* Nested XP Contribution Summary */}
      <div className="grid sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-3.5 py-2.5 flex items-center justify-between gap-3">
          <span className="text-[#41484a] dark:text-[#9eb5bd] flex items-center gap-1.5 font-medium">
            <Award className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb] shrink-0" />
            Quiz Performance XP
          </span>
          <span className="font-mono font-bold tabular-nums text-[#00242b] dark:text-[#eaf1ff]">
            {quizXp.toLocaleString()} XP · {quizAttemptsCount} {quizAttemptsCount === 1 ? 'quiz' : 'quizzes'}
            {quizAttemptsCount > 0 ? ` (${avgAccuracy}% avg)` : ''}
          </span>
        </div>

        <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-3.5 py-2.5 flex items-center justify-between gap-3">
          <span className="text-[#41484a] dark:text-[#9eb5bd] flex items-center gap-1.5 font-medium">
            <Swords className="w-3.5 h-3.5 text-[#db8c00] dark:text-[#ffb95f] shrink-0" />
            Battle Wins &amp; Arena XP
          </span>
          <span className="font-mono font-bold tabular-nums text-[#00242b] dark:text-[#eaf1ff]">
            {battleWins} {battleWins === 1 ? 'win' : 'wins'} · {battlePlayed} {battlePlayed === 1 ? 'battle' : 'battles'} · {battleXp.toLocaleString()} XP
          </span>
        </div>
      </div>
    </section>
  );
};
