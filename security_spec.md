# Firestore Security Specification — Eksathe Jai

## Data Invariants
1. **Identity & Verification**: All writes require `request.auth != null && request.auth.token.email_verified == true`, valid path IDs (`isValidId`), and incoming UID matching `request.auth.uid`.
2. **PII Isolation (Split Collection)**:
   - `users/{userId}` holds owner PII (`email`, `phone`) and is strictly readable/writable only by `request.auth.uid == userId`.
   - `publicProfiles/{userId}` contains non-PII community metadata (`uid`, `name`, `university`, `gender`, `bio`, `updatedAt`).
   - `rides/{rideId}` contains non-PII trip metadata; driver `contactPhone`, `whatsappPhone`, `driverEmail` live in `rideContacts/{rideId}`, readable only by `driverUid` or a booked rider (`bookings/{rideId}_{uid}`).
   - `bookings/{bookingId}` is readable only by `driverUid` or `riderUid`.
3. **State Integrity & Terminal Locking**:
   - Rides transition strictly `open` -> `closed`. Once `closed`, no updates are permitted.
   - Bookings transition from `pending`/`accepted` to `accepted`/`declined`/`cancelled` and become terminal on `declined` or `cancelled`.
   - Chat messages can only be created when the parent ride is `open` and sender is one of the 2 booking participants.
   - Reviews can only be created after the parent ride reaches `closed`, between trip participants, never self-rating.
4. **Temporal & Schema Integrity**: Every `create` requires `createdAt == request.time`, updates require `updatedAt == request.time` (or `closedAt == request.time`), immutable fields cannot change, and `hasAll` + `hasOnly` + `affectedKeys().hasOnly()` block shadow fields.

## The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Shadow Field Injection on Ride Create**: `{ ..., "isAdmin": true }` -> blocked by `hasOnly`.
2. **Identity Spoofing on Ride Create**: `{ driverUid: "victim_uid", ... }` -> blocked by `driverUid == request.auth.uid`.
3. **Client-Forged Timestamp**: `{ ..., createdAt: "2020-01-01T00:00:00Z" }` -> blocked by `createdAt == request.time`.
4. **Cross-User PII Read on `/users/{otherUid}`**: `getDoc(users/victim)` -> blocked by `isOwner(userId)`.
5. **Blanket Bookings List Query**: `getDocs(collection(db, "bookings"))` without owner filter -> blocked by `existing().driverUid == uid || existing().riderUid == uid`.
6. **Unauthorized Ride Contact Read**: `getDoc(rideContacts/ride1)` by non-booked user -> blocked by owner/booking check.
7. **Post-Close Ride Reopen**: `updateDoc(rides/closedRide, { status: "open" })` -> blocked by terminal state lock (`existing().status == 'open'`).
8. **Booking Driver Self-Accept**: `setDoc(bookings/ride1_driverUid, { riderUid: driverUid, driverUid: driverUid })` -> blocked by `driverUid != request.auth.uid`.
9. **Chat After Ride Closed**: `addDoc(messages, { rideId: closedRide, ... })` -> blocked by `ride.status == 'open'`.
10. **Oversized ID Poisoning**: `setDoc(doc(db, "rides", "a".repeat(200)), ...)` -> blocked by `isValidId(rideId)`.
11. **Self-Rating Review**: `setDoc(reviews/r1_u1_u1, { reviewerUid: u1, revieweeUid: u1, rating: 5 })` -> blocked by `revieweeUid != request.auth.uid`.
12. **Spoofed Unverified Token Write**: Write with `email_verified: false` -> blocked by `request.auth.token.email_verified == true`.
