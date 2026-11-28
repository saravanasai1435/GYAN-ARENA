import type { Attempt, Flashcard, Submission } from '../types';

export interface DayStudyActivity {
  dateKey: string;
  quizzesCount: number;
  questionsAnswered: number;
  flashcardsCount: number;
  totalActions: number;
  avgAccuracy: number | null;
  intensity: 0 | 1 | 2 | 3 | 4;
}

export interface CalendarDayCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  activity: DayStudyActivity | null;
}

export interface StreakInsights {
  currentStreak: number;
  longestStreak: number;
  activeDaysLast30: number;
  studiedToday: boolean;
  engagementMessage: string;
}

export function toLocalDateKey(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return toLocalDateKey(dt);
}

export function computeActivityIntensity(totalActions: number): 0 | 1 | 2 | 3 | 4 {
  if (totalActions <= 0) return 0;
  if (totalActions <= 3) return 1;
  if (totalActions <= 6) return 2;
  if (totalActions <= 10) return 3;
  return 4;
}

export function buildStudyActivityMap(
  attempts: Attempt[],
  flashcards: Flashcard[],
  userId: string,
  submissions: Submission[] = []
): Record<string, DayStudyActivity> {
  const accMap: Record<
    string,
    {
      quizzesCount: number;
      questionsAnswered: number;
      flashcardsCount: number;
      accuracySum: number;
      accuracyCount: number;
    }
  > = {};

  const ensureDay = (key: string) => {
    if (!accMap[key]) {
      accMap[key] = {
        quizzesCount: 0,
        questionsAnswered: 0,
        flashcardsCount: 0,
        accuracySum: 0,
        accuracyCount: 0,
      };
    }
    return accMap[key];
  };

  const seenQuizTimestamps = new Set<string>();

  for (const att of attempts) {
    if (att.userId !== userId) continue;
    const key = toLocalDateKey(att.createdAt);
    if (!key) continue;
    const bucket = ensureDay(key);
    bucket.quizzesCount += 1;
    bucket.questionsAnswered += Math.max(1, att.answers.length);
    bucket.accuracySum += att.accuracy;
    bucket.accuracyCount += 1;
    seenQuizTimestamps.add(`${key}_${att.quizId}`);
  }

  for (const sub of submissions) {
    if (sub.userId !== userId || !sub.submittedAt) continue;
    const key = toLocalDateKey(sub.submittedAt);
    if (!key) continue;
    if (seenQuizTimestamps.has(`${key}_${sub.assignmentId}`)) continue;
    const bucket = ensureDay(key);
    bucket.quizzesCount += 1;
    bucket.questionsAnswered += Math.max(1, sub.answers.length);
  }

  for (const card of flashcards) {
    if (card.userId !== userId || !card.lastReviewedAt) continue;
    const key = toLocalDateKey(card.lastReviewedAt);
    if (!key) continue;
    const bucket = ensureDay(key);
    bucket.flashcardsCount += 1;
  }

  const result: Record<string, DayStudyActivity> = {};
  for (const [dateKey, bucket] of Object.entries(accMap)) {
    const totalActions = bucket.questionsAnswered + bucket.flashcardsCount;
    result[dateKey] = {
      dateKey,
      quizzesCount: bucket.quizzesCount,
      questionsAnswered: bucket.questionsAnswered,
      flashcardsCount: bucket.flashcardsCount,
      totalActions,
      avgAccuracy:
        bucket.accuracyCount > 0 ? Math.round(bucket.accuracySum / bucket.accuracyCount) : null,
      intensity: computeActivityIntensity(totalActions),
    };
  }

  return result;
}

export function buildCalendarMonthGrid(
  year: number,
  monthIndex: number,
  activityMap: Record<string, DayStudyActivity>,
  referenceDate: Date = new Date()
): CalendarDayCell[] {
  const todayKey = toLocalDateKey(referenceDate);
  const firstOfMonth = new Date(year, monthIndex, 1);
  const startWeekday = firstOfMonth.getDay(); // 0 (Sun) - 6 (Sat)
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const totalCells = startWeekday + daysInMonth > 35 ? 42 : 35;
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < totalCells; i++) {
    const dayOffset = i - startWeekday;
    const cellDate = new Date(year, monthIndex, 1 + dayOffset);
    const dateKey = toLocalDateKey(cellDate);
    const inCurrentMonth = cellDate.getMonth() === monthIndex && cellDate.getFullYear() === year;
    const isToday = dateKey === todayKey;
    const isFuture = dateKey > todayKey;

    cells.push({
      dateKey,
      dayNumber: cellDate.getDate(),
      inCurrentMonth,
      isToday,
      isFuture,
      activity: activityMap[dateKey] || null,
    });
  }

  return cells;
}

export function computeStreakInsights(
  activityMap: Record<string, DayStudyActivity>,
  recordedStreak: number,
  referenceDate: Date = new Date()
): StreakInsights {
  const todayKey = toLocalDateKey(referenceDate);
  const yesterdayKey = shiftLocalDateKey(todayKey, -1);
  const studiedToday = Boolean(activityMap[todayKey] && activityMap[todayKey].totalActions > 0);

  // Calculate consecutive active days ending today or yesterday
  let calculatedStreak = 0;
  let cursor = studiedToday ? todayKey : activityMap[yesterdayKey] ? yesterdayKey : '';
  while (cursor && activityMap[cursor] && activityMap[cursor].totalActions > 0) {
    calculatedStreak += 1;
    cursor = shiftLocalDateKey(cursor, -1);
  }

  // Calculate longest consecutive run across recorded dates
  const activeKeys = Object.keys(activityMap)
    .filter((k) => activityMap[k].totalActions > 0)
    .sort();

  let longestRun = 0;
  let currentRun = 0;
  let prevKey = '';
  for (const key of activeKeys) {
    if (prevKey && shiftLocalDateKey(prevKey, 1) === key) {
      currentRun += 1;
    } else {
      currentRun = 1;
    }
    if (currentRun > longestRun) longestRun = currentRun;
    prevKey = key;
  }

  const thirtyDaysAgoKey = shiftLocalDateKey(todayKey, -29);
  const activeDaysLast30 = activeKeys.filter(
    (k) => k >= thirtyDaysAgoKey && k <= todayKey
  ).length;

  const currentStreak = Math.max(recordedStreak, calculatedStreak);
  const longestStreak = Math.max(longestRun, currentStreak);

  let engagementMessage = 'Complete 1 quick quiz or flashcard review today to start your streak.';
  if (studiedToday && currentStreak >= 5) {
    engagementMessage = `${currentStreak} days strong — studied today and locked in your momentum.`;
  } else if (studiedToday) {
    engagementMessage = 'Studied today — your daily streak is locked in.';
  } else if (currentStreak > 0) {
    engagementMessage = `Practice today to extend your ${currentStreak}-day streak.`;
  }

  return {
    currentStreak,
    longestStreak,
    activeDaysLast30,
    studiedToday,
    engagementMessage,
  };
}
