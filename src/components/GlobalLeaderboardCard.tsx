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
      <span className="inline-flex items-center gap-1 font-mono font-bold text-[#db8c00] dark:text-[#ffb95f] tabular-nums">
        <Crown className="w-3.5 h-3.5 shrink-0" />
        #1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex items-center gap-1 font-mono font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">
        <Medal className="w-3.5 h-3.5 shrink-0" />
        #2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex items-center gap-1 font-mono font-bold text-[#0e3a43] dark:text-[#a5cdd8] tabular-nums">
        <Award className="w-3.5 h-3.5 shrink-0" />
        #3
      </span>
    );
  }
  return (
    <span className="font-mono font-semibold text-[#71787a] dark:text-[#9eb5bd] tabular-nums">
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
          ? 'bg-[#86f2e4]/25 dark:bg-[#005049]/40'
          : 'hover:bg-[#eff4ff] dark:hover:bg-[#102a36]'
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
          <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff] truncate">
            {entry.displayName}
            {entry.isCurrentUser && (
              <span className="ml-1.5 text-[11px] font-bold text-[#006a61] dark:text-[#6bd8cb]">
                (You)
              </span>
            )}
          </p>
          <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] truncate">
            Lv.{entry.level} {entry.levelTitle}
            {entry.instituteCode ? ` · ${entry.instituteCode}` : ''}
            {entry.batchLabel ? ` · ${entry.batchLabel}` : ''}
          </p>
        </div>
      </div>

      <div className="hidden sm:block sm:col-span-2 text-right font-mono tabular-nums text-[#41484a] dark:text-[#9eb5bd]">
        <span>{entry.quizXp.toLocaleString()} XP</span>
        <span className="block text-[10px] text-[#71787a]">
          {entry.quizCount} {entry.quizCount === 1 ? 'quiz' : 'quizzes'} · {entry.avgAccuracy}% best
        </span>
      </div>

      <div className="hidden sm:block sm:col-span-2 text-right font-mono tabular-nums text-[#41484a] dark:text-[#9eb5bd]">
        <span>{entry.battleXp.toLocaleString()} XP</span>
        <span className="block text-[10px] text-[#71787a]">
          {entry.battleWins} {entry.battleWins === 1 ? 'win' : 'wins'}
        </span>
      </div>

      <div className="col-span-4 sm:col-span-2 text-right font-mono tabular-nums">
        <span className="font-bold text-[#00242b] dark:text-[#eaf1ff]">
          {entry.totalXp.toLocaleString()} XP
        </span>
        <span className="block sm:hidden text-[10px] text-[#71787a]">
          {entry.quizXp}Q · {entry.battleXp}B
        </span>
      </div>
    </div>
  );

  return (
    <section
      aria-label="Global Leaderboard"
      data-testid="global-leaderboard"
      className="rounded-xl bg-white dark:bg-[#0d212b] shadow-[0_1px_8px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_8px_rgba(0,0,0,0.28)] p-5 sm:p-6 space-y-5"
    >
      {/* Header + Scope Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="font-display text-base font-bold flex items-center gap-2 text-[#00242b] dark:text-[#eaf1ff]">
            <Trophy className="w-4 h-4 text-[#db8c00] dark:text-[#ffb95f] shrink-0" />
            Global Leaderboard
          </h2>
          <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
            Ranked by your best performance per topic/quiz + battle room XP ·{' '}
            <span className="font-mono tabular-nums">
              {leaderboard.totalRankedStudents} ranked · {leaderboard.activePerformersCount} active
            </span>
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#e5eeff] dark:bg-[#163645] self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setScope('global')}
            className={`px-3 py-1.5 rounded-lg text-xs font-display font-semibold transition-all whitespace-nowrap ${
              scope === 'global'
                ? 'bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] shadow-xs'
                : 'text-[#41484a] dark:text-[#9eb5bd] hover:text-[#00242b] dark:hover:text-white'
            }`}
          >
            Global
          </button>
          <button
            type="button"
            onClick={() => setScope('batch')}
            className={`px-3 py-1.5 rounded-lg text-xs font-display font-semibold transition-all whitespace-nowrap ${
              scope === 'batch'
                ? 'bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] shadow-xs'
                : 'text-[#41484a] dark:text-[#9eb5bd] hover:text-[#00242b] dark:hover:text-white'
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
              className={`rounded-xl p-4 space-y-2 ${
                idx === 0
                  ? 'bg-[#ffddb8]/45 dark:bg-[#4d2e00]/45'
                  : 'bg-[#eff4ff] dark:bg-[#102a36]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <RankBadge rank={entry.rank} />
                <span className="font-mono text-[11px] text-[#41484a] dark:text-[#9eb5bd] tabular-nums">
                  Lv.{entry.level} · {entry.levelTitle}
                </span>
              </div>
              <p className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff] truncate">
                {entry.displayName}
                {entry.isCurrentUser ? ' (You)' : ''}
              </p>
              <div className="flex items-baseline justify-between gap-2 pt-2 border-t border-[#d3e4fe]/70 dark:border-[#1c4252] text-[11px]">
                <span className="text-[#41484a] dark:text-[#9eb5bd] font-mono tabular-nums">
                  Quiz {entry.quizXp} · Battle {entry.battleXp}
                </span>
                <span className="font-mono text-sm font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">
                  {entry.totalXp.toLocaleString()} XP
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl bg-[#eff4ff] dark:bg-[#102a36] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff]">
              No XP recorded yet in this cohort
            </p>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
              Complete an AI quiz or win a live Battle Room to claim the #1 global rank.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onPracticeQuiz && (
              <button
                type="button"
                onClick={onPracticeQuiz}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#0d212b] text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] hover:bg-[#dce9ff] whitespace-nowrap shadow-xs"
              >
                <TrendingUp className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
                Take a Quiz
              </button>
            )}
            {onEnterBattle && (
              <button
                type="button"
                onClick={onEnterBattle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00242b] text-white text-xs font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] whitespace-nowrap"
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
          <Search className="w-3.5 h-3.5 text-[#71787a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="Search leaderboard students"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student, ID, or tier..."
            className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] pl-8 pr-3 py-1.5 text-xs text-[#00242b] dark:text-[#eaf1ff] placeholder:text-[#71787a] focus:outline-none focus:ring-2 focus:ring-[#006a61]"
          />
        </div>

        {currentEntry && (
          <div className="text-xs font-mono tabular-nums text-[#41484a] dark:text-[#9eb5bd]">
            Your standing:{' '}
            <strong className="text-[#006a61] dark:text-[#6bd8cb]">
              #{currentEntry.rank} of {leaderboard.totalRankedStudents}
            </strong>{' '}
            · {currentEntry.totalXp.toLocaleString()} XP
          </div>
        )}
      </div>

      {/* Leaderboard Table */}
      <div className="rounded-xl bg-[#f8f9ff] dark:bg-[#07131a] overflow-hidden">
        <div className="grid grid-cols-12 items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 bg-[#e5eeff] dark:bg-[#163645] text-[11px] font-display font-bold uppercase tracking-wider text-[#41484a] dark:text-[#9eb5bd]">
          <div className="col-span-2 sm:col-span-1">Rank</div>
          <div className="col-span-6 sm:col-span-5">Student</div>
          <div className="hidden sm:block sm:col-span-2 text-right">Quiz XP</div>
          <div className="hidden sm:block sm:col-span-2 text-right">Battle XP</div>
          <div className="col-span-4 sm:col-span-2 text-right">Total XP</div>
        </div>

        {visibleEntries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[#41484a] dark:text-[#9eb5bd]">
            No students match "{searchQuery}".
          </div>
        ) : (
          <div className="divide-y divide-[#e5eeff] dark:divide-[#163645]">
            {visibleEntries.map((entry) => renderRow(entry))}
          </div>
        )}

        {currentEntry && !currentVisible && (
          <div className="border-t-2 border-[#006a61]/40">
            {renderRow(currentEntry, true)}
          </div>
        )}
      </div>

      {leaderboard.entries.length > 10 && (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-[#41484a] dark:text-[#9eb5bd] font-mono tabular-nums">
            Showing {visibleEntries.length} of {leaderboard.entries.length} students
          </span>
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="text-[#006a61] dark:text-[#6bd8cb] font-semibold hover:underline"
          >
            {showAll ? 'Show Top 10' : `Show All (${leaderboard.entries.length})`}
          </button>
        </div>
      )}
    </section>
  );
};
