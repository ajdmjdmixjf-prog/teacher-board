# Security Specification — سبّورة

## 1. Data Invariants
- Default-deny catch-all at `/databases/{database}/documents/{document=**}`.
- Every document in `books`, `lessons`, and `examAttempts` belongs strictly to `ownerId == request.auth.uid` and requires `request.auth.token.email_verified == true`.
- `users/{userId}` restricts `get`/`create`/`update` strictly to `userId == request.auth.uid` and denies `list` and `delete`.
- `ownerId`, `uid`, and `createdAt` are immutable after creation; timestamps must equal `request.time`.
- `examAttempts` are immutable once submitted (`allow update: if false`).
- All string lengths and list sizes match `firebase-blueprint.json` verbatim.
- `allow list` on `books`, `lessons`, and `examAttempts` explicitly enforces `resource.data.ownerId == request.auth.uid`.
- No client-side PII (`email`, `phone`) is stored in Firestore.

## 2. Adversarial "Dirty Dozen" Test Payloads
1. Unauthenticated read on `/books/b1` -> DENY.
2. Unverified email user creates `/books/b1` -> DENY.
3. Identity spoofing: user A creates `/books/b1` with `ownerId: "userB"` -> DENY.
4. Shadow field injection: user A creates `/users/userA` with extra `isAdmin: true` -> DENY.
5. Cross-user profile read: user A reads `/users/userB` -> DENY.
6. Unscoped list query on `/books` without `where('ownerId', '==', uid)` -> DENY.
7. Path ID poisoning: create `/books/../../bad*id` -> DENY.
8. Timestamp forgery: create `/books/b1` with client-chosen `createdAt` != `request.time` -> DENY.
9. Oversized summary (>12,000 chars) on `/books/b1` -> DENY.
10. Post-submission exam tampering: update `/examAttempts/a1` `scorePercent: 100` -> DENY.
11. Immutable field mutation: update `/lessons/l1` changing `ownerId` -> DENY.
12. Invalid enum injection: create `/examAttempts/a1` with `difficulty: "impossible"` -> DENY.
