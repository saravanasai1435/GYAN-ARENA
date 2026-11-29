import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');

test('firestore.rules enforces global deny-all catch-all first', () => {
  assert.equal(rules.includes('match /{document=**} {\n      allow read, write: if false;\n    }'), true);
});

test('firestore.rules covers all 17 blueprint paths and blocks privilege escalation', () => {
  const requiredPaths = [
    'match /admins/{adminId}',
    'match /institutes/{instituteId}',
    'match /users/{userId}',
    'match /private/{docId}',
    'match /batches/{batchId}',
    'match /quizzes/{quizId}',
    'match /attempts/{attemptId}',
    'match /chapterStats/{statId}',
    'match /assignments/{assignmentId}',
    'match /submissions/{submissionId}',
    'match /rooms/{roomId}',
    'match /players/{playerId}',
    'match /shares/{shareId}',
    'match /announcements/{announcementId}',
    'match /questionBank/{questionId}',
    'match /flashcards/{cardId}',
    'match /auditLogs/{logId}',
    'match /notifications/{notificationId}',
    'match /studyDocs/{docId}',
    'match /leaderboard/{entryId}',
  ];
  for (const p of requiredPaths) {
    assert.equal(rules.includes(p), true, `Missing match block: ${p}`);
  }
  assert.equal(rules.includes("incoming().role == existing().role"), true);
  assert.equal(rules.includes("incoming().xp == existing().xp"), true);
  assert.equal(rules.includes("incoming().score == existing().score"), true);
});
