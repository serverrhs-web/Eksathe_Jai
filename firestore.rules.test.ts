/**
 * Security rules verification matrix matching security_spec.md ("Dirty Dozen").
 * Designed for execution against Firebase Rules Unit Testing / Emulator environments.
 */

export const DIRTY_DOZEN_CASES = [
  {
    id: 1,
    name: 'Shadow field injection on rides create',
    collection: 'rides',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { from: 'AIUB', to: 'Uttara', university: 'AIUB', isVerifiedHost: true }
  },
  {
    id: 2,
    name: 'Identity spoofing on rides create',
    collection: 'rides',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { driverUid: 'victim_uid', from: 'AIUB', to: 'Banani' }
  },
  {
    id: 3,
    name: 'Client-forged timestamp on rides create',
    collection: 'rides',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00.000Z' }
  },
  {
    id: 4,
    name: 'Cross-user PII read on users/{otherUid}',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 5,
    name: 'Unfiltered list query on bookings',
    collection: 'bookings',
    operation: 'list',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 6,
    name: 'Unauthorized read on rideContacts/{rideId}',
    collection: 'rideContacts',
    operation: 'get',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 7,
    name: 'Reopen closed ride (terminal state bypass)',
    collection: 'rides',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'open' }
  },
  {
    id: 8,
    name: 'Accept own ride in bookings',
    collection: 'bookings',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { driverUid: 'attacker_uid', riderUid: 'attacker_uid', status: 'accepted' }
  },
  {
    id: 9,
    name: 'Send chat message after ride ended',
    collection: 'messages',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { rideId: 'closed_ride', text: 'hello' }
  },
  {
    id: 10,
    name: 'Document ID poisoning (>128 chars or invalid chars)',
    collection: 'rides',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    docId: 'invalid/id$' + 'a'.repeat(150)
  },
  {
    id: 11,
    name: 'Self-rating review attempt',
    collection: 'reviews',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { reviewerUid: 'user_a', revieweeUid: 'user_a', rating: 5 }
  },
  {
    id: 12,
    name: 'Unverified email token write rejection',
    collection: 'rides',
    operation: 'create',
    auth: { uid: 'user_a', token: { email_verified: false } },
    expected: 'PERMISSION_DENIED'
  }
];
