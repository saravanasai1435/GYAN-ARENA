import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Flame,
  Lightbulb,
  MessageSquareText,
  Search,
  Shield,
  Sparkles,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Attempt, ClanTier, FacultyReviewRating } from '../types';
import {
  buildAttemptPerformanceInsight,
  buildClanImprovementTips,
  buildClanStandings,
  buildSuggestedFacultyReviewDraft,
  CLAN_TIER_METAS,
  getClanTierMeta,
  getNextClanProgression,
} from '../utils/clanAndAdaptive';
import { computeBloomBreakdown, formatDurationCompact } from '../utils/quizScoring';
import type { WorkspaceTab } from './WorkspaceShell';

interface ClanViewProps {
  onNavigate?: (tab: WorkspaceTab) => void;
}

const RATING_OPTIONS: FacultyReviewRating[] = [
  'Outstanding',
  'Commendable',
  'Good',
  'Satisfactory',
  'Needs Attention',
];

function getTierSurfaceClasses(tier: ClanTier): {
  badge: string;
  border: string;
  accentText: string;
  progressBar: string;
  icon: React.ReactNode;
} {
  switch (tier) {
    case 'STAR':
      return {
        badge: 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800',
        border: 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/15',
        accentText: 'text-amber-800 dark:text-amber-300',
        progressBar: 'bg-amber-500',
        icon: <Trophy className="w-5 h-5 text-amber-600 dark:text-amber-400" />,
      };
    case 'SPARK':
      return {
        badge: 'bg-blue-100 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 border border-blue-300 dark:border-blue-800',
        border: 'border-blue-300 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/15',
        accentText: 'text-blue-800 dark:text-blue-300',
        progressBar: 'bg-blue-600',
        icon: <Zap className="w-5 h-5 text-blue-600 dark:text-blue-400" />,
      };
    case 'RUNNERS':
      return {
        badge: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800',
        border: 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/15',
        accentText: 'text-emerald-800 dark:text-emerald-300',
        progressBar: 'bg-emerald-600',
        icon: <Flame className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
      };
    case 'DULLERS':
    default:
      return {
        badge: 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700',
        border: 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900',
        accentText: 'text-slate-700 dark:text-slate-300',
        progressBar: 'bg-slate-500',
        icon: <Shield className="w-5 h-5 text-slate-600 dark:text-slate-400" />,
      };
  }
}

export const ClanView: React.FC<ClanViewProps> = ({ onNavigate }) => {
  const {
    currentUser,
    users,
    batches,
    attempts,
    leaderboardEntries,
    saveAttemptFacultyReview,
    addToast,
  } = useApp();

  const isStaff = currentUser?.role === 'admin' || currentUser?.role === 'teacher';

  const [batchFilter, setBatchFilter] = useState<string>('all');
  const [tierFilter, setTierFilter] = useState<'ALL' | ClanTier>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllRoster, setShowAllRoster] = useState(false);

  // Staff review state
  const [selectedStudentUid, setSelectedStudentUid] = useState<string>('');
  const [editingAttemptId, setEditingAttemptId] = useState<string | null>(null);
  const [draftRating, setDraftRating] = useState<FacultyReviewRating>('Good');
  const [draftComment, setDraftComment] = useState<string>('');
  const [savingReview, setSavingReview] = useState(false);

  const standings = useMemo(
    () =>
      buildClanStandings(users, attempts, {
        currentUserId: currentUser?.uid || null,
        batchIdFilter: batchFilter,
        batches,
        remoteEntries: leaderboardEntries,
      }),
    [users, attempts, currentUser?.uid, batchFilter, batches, leaderboardEntries]
  );

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return standings.members.filter((m) => {
      if (tierFilter !== 'ALL' && m.clanTier !== tierFilter) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.fullName.toLowerCase().includes(q) ||
        (m.studentId || '').toLowerCase().includes(q) ||
        m.batchLabel.toLowerCase().includes(q)
      );
    });
  }, [standings.members, tierFilter, searchQuery]);

  const visibleMembers = showAllRoster ? filteredMembers : filteredMembers.slice(0, 25);

  const myMember = standings.currentUserMember;
  const myAttempts = useMemo(() => {
    if (!currentUser) return [];
    return [...attempts]
      .filter((a) => a.userId === currentUser.uid)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [attempts, currentUser]);

  const myTips = useMemo(() => {
    if (!myMember) return [];
    return buildClanImprovementTips(myAttempts, myMember.avgAccuracy, myMember.clanTier);
  }, [myAttempts, myMember]);

  const myBloomSummary = useMemo(
    () => computeBloomBreakdown(myAttempts.flatMap((a) => a.answers)),
    [myAttempts]
  );

  // Staff selected student resolution
  const activeInspectUid = useMemo(() => {
    if (!isStaff) return '';
    if (selectedStudentUid && standings.members.some((m) => m.uid === selectedStudentUid)) {
      return selectedStudentUid;
    }
    const firstWithAttempts = standings.members.find((m) => m.hasAttempts);
    return firstWithAttempts?.uid || standings.members[0]?.uid || '';
  }, [isStaff, selectedStudentUid, standings.members]);

  const inspectedMember = useMemo(
    () => standings.members.find((m) => m.uid === activeInspectUid) || null,
    [standings.members, activeInspectUid]
  );

  const inspectedAttempts = useMemo(() => {
    if (!activeInspectUid) return [];
    return [...attempts]
      .filter((a) => a.userId === activeInspectUid)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [attempts, activeInspectUid]);

  const inspectedTips = useMemo(() => {
    if (!inspectedMember) return [];
    return buildClanImprovementTips(
      inspectedAttempts,
      inspectedMember.avgAccuracy,
      inspectedMember.clanTier
    );
  }, [inspectedAttempts, inspectedMember]);

  const openReviewEditor = (attempt: Attempt, totalPlayed: number, clanTier: ClanTier) => {
    setEditingAttemptId(attempt.id);
    if (attempt.facultyReview) {
      setDraftRating(attempt.facultyReview.rating);
      setDraftComment(attempt.facultyReview.comment);
    } else {
      const draft = buildSuggestedFacultyReviewDraft(attempt, totalPlayed, clanTier);
      setDraftRating(draft.rating);
      setDraftComment(draft.comment);
    }
  };

  const handleSaveFacultyReview = async (attempt: Attempt) => {
    if (!currentUser) return;
    const trimmed = draftComment.trim();
    if (trimmed.length < 4) {
      addToast('error', 'Enter a meaningful faculty review comment before saving.');
      return;
    }
    setSavingReview(true);
    try {
      await saveAttemptFacultyReview(attempt.id, {
        reviewerUid: currentUser.uid,
        reviewerName: currentUser.displayName || currentUser.fullName,
        rating: draftRating,
        comment: trimmed,
        reviewedAt: new Date().toISOString(),
      });
      setEditingAttemptId(null);
      addToast('success', 'Respected Faculty Review saved to student attempt.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Could not save faculty review.');
    } finally {
      setSavingReview(false);
    }
  };

  if (!currentUser) return null;

  const myTierStyle = myMember ? getTierSurfaceClasses(myMember.clanTier) : getTierSurfaceClasses('DULLERS');
  const myTierMeta = myMember ? getClanTierMeta(myMember.clanTier) : getClanTierMeta('DULLERS');
  const myProgression = myMember ? getNextClanProgression(myMember.avgAccuracy) : getNextClanProgression(0);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-800 dark:text-blue-400">
            All Batches & Students · Performance Clans
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">
            CLAN Standings & Faculty Guidance
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Students are placed into STAR (90%+), SPARK (70–89%), RUNNERS (50–69%), and DULLERS (&lt;50%) Clans based on quiz & assignment accuracy.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="clan-batch-filter" className="sr-only">
            Filter by batch
          </label>
          <select
            id="clan-batch-filter"
            value={batchFilter}
            onChange={(e) => {
              setBatchFilter(e.target.value);
              setShowAllRoster(false);
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
          >
            <option value="all">All Batches ({standings.totalStudentsCount} students)</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          {!isStaff && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('study_docs')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Practice Topics
            </button>
          )}
        </div>
      </div>

      {/* 4 Clan Tier Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {CLAN_TIER_METAS.map((meta) => {
          const style = getTierSurfaceClasses(meta.tier);
          const count = standings.tierCounts[meta.tier];
          const isMine = !isStaff && myMember?.clanTier === meta.tier;
          const activeFilter = tierFilter === meta.tier;
          return (
            <button
              key={meta.tier}
              type="button"
              onClick={() => setTierFilter((prev) => (prev === meta.tier ? 'ALL' : meta.tier))}
              className={`text-left rounded-xl border p-4 transition-all ${
                activeFilter
                  ? 'ring-2 ring-blue-700 border-blue-800 bg-white dark:bg-slate-900'
                  : isMine
                    ? `${style.border}`
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-bold ${style.badge}`}>
                  {meta.label}
                </span>
                {isMine && (
                  <span className="text-[11px] font-semibold text-blue-800 dark:text-blue-300">
                    Your Clan
                  </span>
                )}
              </div>
              <p className="font-mono text-2xl font-bold mt-2.5 tabular-nums">{count}</p>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                {meta.rangeLabel}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                {meta.tagline}
              </p>
            </button>
          );
        })}
      </div>

      {/* Student Personal Clan Position & Personalized Tips */}
      {!isStaff && myMember && (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Clan Position Card */}
          <section
            aria-label="Your Clan Position"
            className={`lg:col-span-5 rounded-xl border p-6 space-y-5 ${myTierStyle.border}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Your Clan Placement
                </p>
                <div className="flex items-center gap-2">
                  {myTierStyle.icon}
                  <h2 className="font-display text-2xl font-bold">{myTierMeta.label}</h2>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {myMember.batchLabel} · {myTierMeta.rangeLabel}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-slate-500">Position in Clan</p>
                <p className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  #{myMember.clanRank}
                  <span className="text-xs font-normal text-slate-500"> / {myMember.clanTotal}</span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Avg Accuracy</p>
                <p className="font-mono text-lg font-bold mt-0.5 tabular-nums">
                  {myMember.hasAttempts ? `${myMember.avgAccuracy}%` : '0%'}
                </p>
              </div>
              <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Batch Rank</p>
                <p className="font-mono text-lg font-bold mt-0.5 tabular-nums">
                  #{myMember.overallRank}
                  <span className="text-[11px] font-normal text-slate-500">/{standings.totalStudentsCount}</span>
                </p>
              </div>
              <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-slate-500">Played Total</p>
                <p className="font-mono text-lg font-bold mt-0.5 tabular-nums">{myMember.totalPlayed}</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {myProgression.nextTier
                    ? `Progress toward ${myProgression.nextTier} Clan (${myProgression.targetAccuracy}%+)`
                    : 'Top STAR Clan Mastery Achieved'}
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {myProgression.nextTier
                    ? `+${myProgression.pointsNeeded}% needed`
                    : `${myMember.avgAccuracy}%`}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${Math.max(4, Math.min(100, myMember.avgAccuracy))}%` }}
                  className={`h-full transition-all ${myTierStyle.progressBar}`}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Played breakdown: {myMember.quizCount} quizzes · {myMember.assignmentCount} assignments · {myMember.battleCount} battles · {myMember.reviewedCount} faculty reviews
              </p>
            </div>

            {/* Bloom Understanding Snapshot */}
            <div className="rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
              <p className="text-xs font-semibold flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                Understanding Skills (Bloom&apos;s Taxonomy)
              </p>
              <div className="flex flex-wrap gap-1.5 text-center text-[11px]">
                {myBloomSummary.map((b) => (
                  <div
                    key={b.bloomLevel}
                    className="flex-1 min-w-[76px] rounded bg-slate-50 dark:bg-slate-950 px-2 py-1.5"
                  >
                    <p className="text-slate-500 whitespace-nowrap">{b.bloomLevel}</p>
                    <p className="font-mono font-bold mt-0.5 tabular-nums">
                      {b.attempted > 0 ? `${b.accuracy}%` : '—'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Personalized Tips */}
          <section
            aria-label="Personalized Improvement Tips"
            className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold flex items-center gap-2">
                  <Lightbulb className="w-4 h-4 text-amber-600" />
                  Tips on Improving (Quiz Activity & Understanding Skills)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tailored from your attempt pace, Bloom levels, weak topics, and focus logs.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {myTips.map((tip) => (
                <div
                  key={tip.id}
                  className={`rounded-lg border p-3.5 space-y-1 ${
                    tip.priority === 'high'
                      ? 'border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/15'
                      : tip.priority === 'positive'
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/15'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {tip.title}
                    </p>
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      {tip.category === 'clan_goal'
                        ? 'Clan Goal'
                        : tip.category === 'understanding'
                          ? 'Understanding'
                          : 'Quiz Activity'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {tip.detail}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Student Played Quizzes & Respected Faculty Reviews */}
      {!isStaff && (
        <section
          aria-label="Played Quizzes and Respected Faculty Reviews"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold flex items-center gap-2">
                <MessageSquareText className="w-4 h-4 text-blue-800 dark:text-blue-400" />
                Your Played Quizzes & Respected Faculty Reviews ({myAttempts.length} played)
              </h2>
              <p className="text-xs text-slate-500">
                Every quiz and assignment supports unlimited non-repeating adaptive retakes plus faculty feedback on each attempt.
              </p>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('assignments')}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Open Assignments
              </button>
            )}
          </div>

          {myAttempts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 space-y-2">
              <p>You have not completed any quizzes or assignments yet.</p>
              <p>Start a topic evaluation or assignment to earn your Clan rank and receive Respected Faculty Reviews.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {myAttempts.map((att) => {
                const insight = buildAttemptPerformanceInsight(
                  att,
                  myAttempts.length,
                  myMember?.clanTier
                );
                const review = att.facultyReview;
                return (
                  <div
                    key={att.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {att.quizTitle || `${att.params.subject} Evaluation`}
                          {att.attemptNumber ? ` · Attempt #${att.attemptNumber}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {new Date(att.createdAt).toLocaleString()} · {att.source.replace('_', ' ')} ·{' '}
                          {formatDurationCompact(att.timeTakenSec)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2.5 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 tabular-nums">
                          {att.score}/{att.maxScore} ({att.accuracy}%)
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                            review
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : 'bg-blue-100 dark:bg-blue-950/50 text-blue-900 dark:text-blue-200'
                          }`}
                        >
                          {review ? `Faculty: ${review.rating}` : `Baseline: ${insight.suggestedRating}`}
                        </span>
                      </div>
                    </div>

                    {review ? (
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900 p-3 text-xs space-y-1">
                        <p className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Respected Faculty Review by {review.reviewerName} ({new Date(review.reviewedAt).toLocaleDateString()})
                        </p>
                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{review.comment}</p>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">
                          Preliminary Performance Assessment (Awaiting Faculty Signature)
                        </p>
                        <p>{insight.summaryLine}</p>
                        <p>{insight.guidanceLine}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Staff Inspector: Select Student -> View Played Count, Tips, & Write Respected Faculty Review */}
      {isStaff && (
        <section
          aria-label="Faculty Clan Performance and Review Panel"
          className="rounded-xl border border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <Award className="w-5 h-5 text-blue-800 dark:text-blue-400" />
                Respected Faculty Review Desk
              </h2>
              <p className="text-xs text-slate-500">
                Inspect how many quizzes each student played, their Clan standing, and publish Faculty Reviews on any attempt.
              </p>
            </div>
            <div>
              <label htmlFor="faculty-inspect-student" className="sr-only">
                Select student to review
              </label>
              <select
                id="faculty-inspect-student"
                value={activeInspectUid}
                onChange={(e) => {
                  setSelectedStudentUid(e.target.value);
                  setEditingAttemptId(null);
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium min-w-[240px]"
              >
                {standings.members.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.fullName} ({m.clanTier} Clan · {m.avgAccuracy}% · {m.totalPlayed} played)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {inspectedMember ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                  <p className="text-slate-500">Clan & Position</p>
                  <p className="font-bold mt-0.5">
                    {inspectedMember.clanTier} (#{inspectedMember.clanRank}/{inspectedMember.clanTotal})
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                  <p className="text-slate-500">Avg Accuracy</p>
                  <p className="font-mono font-bold mt-0.5 tabular-nums">{inspectedMember.avgAccuracy}%</p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                  <p className="text-slate-500">Total Played</p>
                  <p className="font-mono font-bold mt-0.5 tabular-nums">{inspectedMember.totalPlayed}</p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                  <p className="text-slate-500">Quizzes / Assign / Battle</p>
                  <p className="font-mono font-bold mt-0.5 tabular-nums">
                    {inspectedMember.quizCount} / {inspectedMember.assignmentCount} / {inspectedMember.battleCount}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
                  <p className="text-slate-500">Reviewed Attempts</p>
                  <p className="font-mono font-bold mt-0.5 tabular-nums">
                    {inspectedMember.reviewedCount} / {inspectedAttempts.length}
                  </p>
                </div>
              </div>

              {inspectedTips.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3.5 text-xs space-y-1">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                    Diagnostic Focus Areas for {inspectedMember.fullName}:
                  </p>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                    {inspectedTips.slice(0, 3).map((tip) => (
                      <li key={tip.id}>
                        <strong className="text-slate-800 dark:text-slate-200">{tip.title}:</strong> {tip.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {inspectedAttempts.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  {inspectedMember.fullName} has not completed any quizzes or assignments yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {inspectedAttempts.map((att) => {
                    const isEditing = editingAttemptId === att.id;
                    const insight = buildAttemptPerformanceInsight(
                      att,
                      inspectedAttempts.length,
                      inspectedMember.clanTier
                    );
                    return (
                      <div
                        key={att.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold">
                              {att.quizTitle || `${att.params.subject} Quiz`}
                              {att.attemptNumber ? ` · Attempt #${att.attemptNumber}` : ''}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {new Date(att.createdAt).toLocaleString()} · {att.score}/{att.maxScore} ({att.accuracy}%) · {formatDurationCompact(att.timeTakenSec)} · {att.activitySummary?.totalFlaggedEvents ?? 0} focus flags
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              isEditing
                                ? setEditingAttemptId(null)
                                : openReviewEditor(att, inspectedAttempts.length, inspectedMember.clanTier)
                            }
                            className="px-3 py-1.5 rounded-lg bg-blue-800 text-white text-xs font-semibold hover:bg-blue-900"
                          >
                            {isEditing
                              ? 'Cancel'
                              : att.facultyReview
                                ? 'Edit Faculty Review'
                                : 'Write Faculty Review'}
                          </button>
                        </div>

                        {!isEditing && att.facultyReview && (
                          <div className="rounded-lg bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 p-3 text-xs space-y-1">
                            <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                              {att.facultyReview.rating} — Reviewed by {att.facultyReview.reviewerName}
                            </p>
                            <p className="text-slate-700 dark:text-slate-200">{att.facultyReview.comment}</p>
                          </div>
                        )}

                        {!isEditing && !att.facultyReview && (
                          <p className="text-xs text-slate-500">
                            Suggested rating: <strong>{insight.suggestedRating}</strong> · {insight.guidanceLine}
                          </p>
                        )}

                        {isEditing && (
                          <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-3">
                            <div className="grid sm:grid-cols-2 gap-3 items-end">
                              <div>
                                <label htmlFor={`rev-rating-${att.id}`} className="block text-xs font-medium mb-1">
                                  Faculty Rating
                                </label>
                                <select
                                  id={`rev-rating-${att.id}`}
                                  value={draftRating}
                                  onChange={(e) => setDraftRating(e.target.value as FacultyReviewRating)}
                                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                                >
                                  {RATING_OPTIONS.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const draft = buildSuggestedFacultyReviewDraft(
                                    att,
                                    inspectedAttempts.length,
                                    inspectedMember.clanTier
                                  );
                                  setDraftRating(draft.rating);
                                  setDraftComment(draft.comment);
                                }}
                                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                Auto-Draft from Attempt Performance
                              </button>
                            </div>
                            <div>
                              <label htmlFor={`rev-comment-${att.id}`} className="block text-xs font-medium mb-1">
                                Respected Faculty Review Comment
                              </label>
                              <textarea
                                id={`rev-comment-${att.id}`}
                                rows={3}
                                value={draftComment}
                                onChange={(e) => setDraftComment(e.target.value)}
                                placeholder="Write personalized academic guidance based on this student's score, accuracy, and total attempts played..."
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-xs"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={savingReview}
                              onClick={() => handleSaveFacultyReview(att)}
                              className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60"
                            >
                              {savingReview ? 'Saving...' : 'Save Faculty Review'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No students match the current batch filter.</p>
          )}
        </section>
      )}

      {/* Full Clan Roster Table */}
      <section
        aria-label="Clan Standings Directory"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">
              Clan Standings Roster ({filteredMembers.length} students)
            </h2>
            <p className="text-xs text-slate-500">
              Active students: {standings.activeStudentsCount} · Scope Average Accuracy: {standings.scopeAvgAccuracy}%
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Search students in clan roster"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student or ID..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            {tierFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setTierFilter('ALL')}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Show All Clans
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-3">Overall</th>
                <th className="py-2 pr-3">Clan Pos</th>
                <th className="py-2 pr-3">Student</th>
                <th className="py-2 pr-3">Batch</th>
                <th className="py-2 pr-3">Played</th>
                <th className="py-2 pr-3">Accuracy</th>
                <th className="py-2 pr-3">XP</th>
                <th className="py-2 text-right">Clan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleMembers.map((m) => {
                const style = getTierSurfaceClasses(m.clanTier);
                return (
                  <tr
                    key={m.uid}
                    onClick={() => {
                      if (isStaff) setSelectedStudentUid(m.uid);
                    }}
                    className={`${
                      m.isCurrentUser
                        ? 'bg-blue-50/70 dark:bg-blue-950/25 font-semibold'
                        : isStaff
                          ? 'hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer'
                          : ''
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-mono tabular-nums">#{m.overallRank}</td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">
                      #{m.clanRank}/{m.clanTotal}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <span
                          style={{ backgroundColor: m.avatarColor }}
                          className="w-6 h-6 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          {m.displayName.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="truncate max-w-[180px]">
                          {m.displayName}
                          {m.isCurrentUser ? ' (You)' : ''}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 truncate max-w-[160px]">
                      {m.batchLabel}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">{m.totalPlayed}</td>
                    <td className="py-2.5 pr-3 font-mono font-bold tabular-nums">
                      {m.hasAttempts ? `${m.avgAccuracy}%` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums">{m.totalXp}</td>
                    <td className="py-2.5 text-right">
                      <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-bold ${style.badge}`}>
                        {m.clanTier}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredMembers.length > 25 && (
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllRoster((prev) => !prev)}
              className="px-4 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {showAllRoster
                ? 'Show Top 25'
                : `Show All ${filteredMembers.length} Students`}
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
