import type { Flashcard } from '../types';

const LEITNER_INTERVAL_DAYS: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 1,
  2: 3,
  3: 7,
  4: 14,
  5: 30,
};

export function scheduleNextLeitnerBox(
  currentBox: 1 | 2 | 3 | 4 | 5,
  isCorrect: boolean,
  nowMs = Date.now()
): { box: 1 | 2 | 3 | 4 | 5; nextReviewAt: string } {
  const nextBox: 1 | 2 | 3 | 4 | 5 = isCorrect
    ? (Math.min(5, currentBox + 1) as 1 | 2 | 3 | 4 | 5)
    : 1;
  const days = LEITNER_INTERVAL_DAYS[nextBox];
  const nextReviewAt = new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
  return { box: nextBox, nextReviewAt };
}

export function getDueFlashcards(cards: Flashcard[], nowMs = Date.now()): Flashcard[] {
  return cards.filter((card) => {
    const dueMs = Date.parse(card.nextReviewAt);
    return Number.isNaN(dueMs) || dueMs <= nowMs;
  });
}
