# Gyan Arena Security Specification

## 1. Data Invariants
1. **Multi-Tenant Isolation**: Every document (`users`, `batches`, `quizzes`, `attempts`, `assignments`, `submissions`, `rooms`, `shares`, `announcements`, `questionBank`, `flashcards`, `auditLogs`, `notifications`, `chapterStats`) MUST belong to a valid `instituteId` matching the authenticated user's `instituteId`.
2. **Role Immutability & Privilege Separation**: Users (`student`, `teacher`, `admin`) CANNOT change their own `role`, `instituteId`, `disabled`, or `xp` directly on `users/{userId}` updates. Only verified Institute Admins can create teachers/batches/institute settings; only Admin/Teachers can create students, assignments, announcements, and questionBank items.
3. **PII Isolation**: Email and phone are stored in `users/{userId}/private/pii`, readable strictly by the owner or their Institute Admin/assigned Teacher.
4. **Submission Deadline & Ownership Integrity**: Submissions are writable only by the student owner (`userId == request.auth.uid`), and only if the assignment is not past `dueAt` (unless teacher/admin granted a retry/extension).
5. **Battle Room Integrity**: Students cannot overwrite other players' scores or tamper with room `status` / `currentQuestionIndex` unless they are the room `hostId`.

## 2. Adversarial Test Vectors ("Dirty Dozen")
1. Student tries to update `users/{uid}` with `{ role: "admin" }` -> DENIED.
2. Student tries to read `users/{otherUid}/private/pii` -> DENIED.
3. Cross-institute read: Teacher in `inst_A` tries to get `attempts/{attemptInInstB}` -> DENIED.
4. Student tries to create an `assignments/{id}` document -> DENIED.
5. Student tries to create a `users/{newStudentUid}` account directly -> DENIED.
6. Student tries to submit `submissions/{id}` with `userId` set to another student -> DENIED.
7. Student tries to update `submissions/{id}` status to `"graded"` or modify `score` after grading -> DENIED.
8. Unverified/unauthenticated caller tries to read `quizzes/{quizId}` -> DENIED.
9. Shadow field injection: User sends `{ ...validQuiz, isAdminApproved: true }` -> DENIED (`hasOnly` check).
10. Resource poisoning: User tries to write a 2KB document ID `/quizzes/{1500charId}` -> DENIED (`isValidId`).
11. Unbounded string/array: User sends `fullName` of 500 chars -> DENIED (`size() <= 80`).
12. Student tries to delete an `auditLogs/{logId}` entry -> DENIED.
