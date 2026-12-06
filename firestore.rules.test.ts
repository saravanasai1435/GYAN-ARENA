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

test('firestore.rules allow list rules support static array-contains query evaluation cleanly', () => {
  const listBlocks = rules.match(/allow list:[\s\S]*?;/g) || [];
  assert.ok(listBlocks.length >= 10);
  for (const block of listBlocks) {
    assert.equal(
      /is list\s*&&\s*request\.auth\.uid in/.test(block),
      false,
      `allow list block breaks Firestore array-contains query analysis:\n${block}`
    );
  }
  assert.equal(rules.includes('request.auth.uid in resource.data.studentIds'), true);
  assert.equal(rules.includes('request.auth.uid in resource.data.allowedStudentIds'), true);
  assert.equal(rules.includes('request.auth.uid in resource.data.targetStudentIds'), true);
  assert.equal(rules.includes('request.auth.uid in resource.data.teacherIds'), true);
});

test('firestore.rules authorizes both College Admin emails with email_verified guard', () => {
  assert.equal(rules.includes("'chundurusaravanasai34@gmail.com'"), true);
  assert.equal(rules.includes("'chnb137@gmail.com'"), true);
  assert.equal(rules.includes('request.auth.token.email_verified == true'), true);
});

test('firestore.rules pre-authorizes smeeravali27@gmail.com and chnb137@gmail.com as Google Auth teachers', () => {
  assert.equal(rules.includes('function isPreauthorizedTeacher()'), true);
  assert.equal(rules.includes("'smeeravali27@gmail.com'"), true);
  assert.equal(rules.includes("'chnb137@gmail.com'"), true);
  assert.equal(rules.includes("incoming().role == 'teacher' && request.auth.uid == userId && isPreauthorizedTeacher()"), true);
  assert.equal(rules.includes("userDoc().role == 'teacher'"), true);
});
