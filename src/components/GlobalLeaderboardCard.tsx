import React, { useMemo, useState } from 'react';
import { Award, Crown, Medal, Search, Swords, TrendingUp, Trophy } from 'lucide-react';
import type { Attempt, Batch, LeaderboardEntry, UserProfile } from '../types';
import {
  buildGlobalLeaderboard,
  type GlobalLeaderboardEntry,
  type GlobalLeaderboardScope,
} from '../utils/leveling';

interface GlobalLeaderboardCardProps {
  users: UserProfile[];
  attempts: Attempt[];
  batches: Batch[];
  instituteCode: string;
  currentUser: UserProfile;
  remoteEntries?: LeaderboardEntry[];
  onPracticeQuiz?: () => void;
  onEnterBattle?: () => void;
}

function getInitials(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9\s_]/g, ' ').trim();
  const parts = cleaned.split(/[\s_]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase() || 'ST';
}

const RankBadge: React.FC<{ rank: number }> = ({ rank }) => {
  if (rank === 1) {
    return (
      <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
        <Crown className="w-3.5 h-3.5 shrink-0" />
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex items-center gap-1 font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums">
        <Medal className="w-3.5 h-3.5 shrink-0" />
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-800 dark:text-amber-500 tabular-nums">
        <Award className="w-3.5 h-3.5 shrink-0" />
        #3
      </span>
    );
  }
  return (
    <span className="font-mono font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
      #{rank}
    </span>
  );
};

export const GlobalLeaderboardCard: React.FC<GlobalLeaderboardCardProps> = ({
  users,
  attempts,
  batches,
  instituteCode,
  currentUser,
  remoteEntries = [],
  onPracticeQuiz,
  onEnterBattle,
}) => {
  const [scope, setScope] = useState<GlobalLeaderboardScope>('global');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const leaderboard = useMemo(
    () =>
      buildGlobalLeaderboard(users, attempts, {
        currentUserId: currentUser.uid,
        currentUserBatchIds: currentUser.batchIds,
        batches,
        instituteCode,
        remoteEntries,
        scope,
        searchQuery,
      }),
    [users, attempts, currentUser.uid, currentUser.batchIds, batches, instituteCode, remoteEntries, scope, searchQuery]
  );

  const visibleLimit = showAll ? leaderboard.entries.length : 10;
  const visibleEntries = leaderboard.entries.slice(0, visibleLimit);
  const currentEntry = leaderboard.currentUserEntry;
  const hasAnyXp = leaderboard.activePerformersCount > 0;
  const currentVisible = visibleEntries.some((e) => e.uid === currentUser.uid);

  const renderRow = (entry: GlobalLeaderboardEntry, isPinnedBanner = false) => (
    <div
      key={isPinnedBanner ? `pinned-${entry.uid}` : entry.uid}
      data-testid={isPinnedBanner ? 'leaderboard-current-standing' : `leaderboard-row-${entry.rank}`}
      className={`grid grid-cols-12 items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 text-xs transition-colors ${
        entry.isCurrentUser
          ? 'bg-blue-50/70 dark:bg-blue-950/35'
          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
      }`}
    >
      <div className="col-span-2 sm:col-span-1">
        <RankBadge rank={entry.rank} />
      </div>

      <div className="col-span-6 sm:col-span-5 flex items-center gap-2.5 min-w-0">
        <div
          style={{ backgroundColor: entry.avatarColor }}
          className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0"
          aria-hidden="true"
        >
          {getInitials(entry.displayName)}
        </div>
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
            {entry.displayName}
            {entry.isCurrentUser && (
              <span className="ml-1.5 text-[11px] font-medium text-blue-800 dark:text-blue-400">
                (You)
              </span>
            )}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Lv.{entry.level} {entry.levelTitle}
            {entry.instituteCode ? ` · ${entry.instituteCode}` : ''}
            {entry.batchLabel ? ` · ${entry.batchLabel}` : ''}
          </p>
        </div>
      </div>

      <div className="hidden sm:block sm:col-span-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
        <span>{entry.quizXp.toLocaleString()} XP</span>
        <span className="block text-[10px] text-slate-400">
          {entry.quizCount} {entry.quizCount === 1 ? 'quiz' : 'quizzes'}
        </span>
      </div>

      <div className="hidden sm:block sm:col-span-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
        <span>{entry.battleXp.toLocaleString()} XP</span>
        <span className="block text-[10px] text-slate-400">
          {entry.battleWins} {entry.battleWins === 1 ? 'win' : 'wins'}
        </span>
      </div>

      <div className="col-span-4 sm:col-span-2 text-right font-mono tabular-nums">
        <span className="font-bold text-slate-900 dark:text-slate-100">
          {entry.totalXp.toLocaleString()} XP
        </span>
        <span className="block sm:hidden text-[10px] text-slate-400">
          {entry.quizXp}Q · {entry.battleXp}B
        </span>
      </div>
    </div>
  );

  return (
    <section
      aria-label="Global Leaderboard"
      data-testid="global-leaderboard"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5"
    >
      {/* Header + Scope Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="font-display text-base font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
            <Trophy className="w-4 h-4 text-amber-600 shrink-0" />
            Global Leaderboard
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Top performers ranked by total XP earned from quizzes and battle rooms ·{' '}
            <span className="font-mono tabular-nums">
              {leaderboard.totalRankedStudents} ranked · {leaderboard.activePerformersCount} active
            </span>
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setScope('global')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              scope === 'global'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Global
          </button>
          <button
            type="button"
            onClick={() => setScope('batch')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              scope === 'batch'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            My Batch
          </button>
        </div>
      </div>

      {/* Top 3 Performers Spotlight OR Fresh Season Prompt */}
      {hasAnyXp ? (
        <div className="grid sm:grid-cols-3 gap-3">
          {leaderboard.topThree.map((entry, idx) => (
            <div
              key={`top-${entry.uid}`}
              className={`rounded-xl border p-4 space-y-2 ${
                idx === 0
                  ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <RankBadge rank={entry.rank} />
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Lv.{entry.level} · {entry.levelTitle}
                </span>
              </div>
              <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {entry.displayName}
                {entry.isCurrentUser ? ' (You)' : ''}
              </p>
              <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Quiz {entry.quizXp} · Battle {entry.battleXp}
                </span>
                <span className="font-mono text-sm font-bold text-blue-800 dark:text-blue-400 tabular-nums">
                  {entry.totalXp.toLocaleString()} XP
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              No XP recorded yet in this cohort
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Complete an AI quiz or win a live Battle Room to claim the #1 global rank.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onPracticeQuiz && (
              <button
                type="button"
                onClick={onPracticeQuiz}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <TrendingUp className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                Take a Quiz
              </button>
            )}
            {onEnterBattle && (
              <button
                type="button"
                onClick={onEnterBattle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900 whitespace-nowrap"
              >
                <Swords className="w-3.5 h-3.5" />
                Battle Room
              </button>
            )}
          </div>
        </div>
      )}

      {/* Search & Pinned Current Standing */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="Search leaderboard students"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student, ID, or tier..."
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>

        {currentEntry && (
          <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            Your standing:{' '}
            <strong className="text-blue-800 dark:text-blue-400">
              #{currentEntry.rank} of {leaderboard.totalRankedStudents}
            </strong>{' '}
            · {currentEntry.totalXp.toLocaleString()} XP
          </div>
        )}
      </div>

      {/* Leaderboard Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="grid grid-cols-12 items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <div className="col-span-2 sm:col-span-1">Rank</div>
          <div className="col-span-6 sm:col-span-5">Student</div>
          <div className="hidden sm:block sm:col-span-2 text-right">Quiz XP</div>
          <div className="hidden sm:block sm:col-span-2 text-right">Battle XP</div>
          <div className="col-span-4 sm:col-span-2 text-right">Total XP</div>
        </div>

        {visibleEntries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No students match "{searchQuery}".
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleEntries.map((entry) => renderRow(entry))}
          </div>
        )}

        {currentEntry && !currentVisible && (
          <div className="border-t-2 border-blue-200 dark:border-blue-900">
            {renderRow(currentEntry, true)}
          </div>
        )}
      </div>

      {leaderboard.entries.length > 10 && (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Showing {visibleEntries.length} of {leaderboard.entries.length} students
          </span>
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="text-blue-800 dark:text-blue-400 font-semibold hover:underline"
          >
            {showAll ? 'Show Top 10' : `Show All (${leaderboard.entries.length})`}
          </button>
        </div>
      )}
    </section>
  );
};
