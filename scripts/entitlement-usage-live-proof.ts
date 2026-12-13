/**
 * The counters a package spends, and the webhook's own state, against a real Firestore.
 *
 * Every other proof of the package work runs in memory: scripts/entitlements-matrix.ts
 * points the store at a Map. That proves the rules and proves nothing about the database
 * the deployment actually uses. What a member feels when this is wrong is concrete: a
 * message budget that resets when a serverless instance is replaced, two commands arriving
 * together both passing a cap of one, a reply charged twice, or a Telegram retry answered
 * twice because the update was never claimed.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8091 FIREBASE_SERVICE_ACCOUNT_JSON=... \
 *     npx tsx scripts/entitlement-usage-live-proof.ts
 *
 * Without FIRESTORE_EMULATOR_HOST it skips and says so, rather than passing on nothing.
 */
import { firestoreEntitlementStore, dayKeyFor } from '../server/entitlements';
import { claimTelegramUpdate, checkTelegramChatRate } from '../server/telegramWebhookState';

let passed = 0;
const failures: string[] = [];
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (condition) { passed += 1; return; }
  failures.push(`${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
};
const eq = (label: string, actual: unknown, expected: unknown) =>
  check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.log('skipped: FIRESTORE_EMULATOR_HOST is not set, so no database was touched.');
  process.exit(0);
}

const store = firestoreEntitlementStore();
const who = 'usage-proof-member';
const today = dayKeyFor(new Date('2026-12-13T10:00:00Z'));
const yesterday = dayKeyFor(new Date('2026-12-12T10:00:00Z'));

// ---- a member with no document yet
eq('a member who has never sent reads zero sends', await store.readSendUsage!(who, today), 0);
eq('and zero replies', await store.readUsage(who, today), 0);

// ---- the member-send budget, spent through the same store production uses
const first = await store.reserveSend!(who, today, 2);
const second = await store.reserveSend!(who, today, 2);
const third = await store.reserveSend!(who, today, 2);
eq('the first send is granted and counts one', first, { granted: true, used: 1 });
eq('the second is granted and counts two', second, { granted: true, used: 2 });
eq('the third is refused at the cap and still counts two', third, { granted: false, used: 2 });

// ---- persistence: a fresh store object reads the same numbers, so nothing lives in memory
const freshStore = firestoreEntitlementStore();
eq('a new store instance reads the same spent budget', await freshStore.readSendUsage!(who, today), 2);

// ---- the reply budget is a separate counter on the same member-day
const reply = await freshStore.reserveUsage!(who, today, 5);
eq('a reply is granted from its own budget even though sends are spent', reply, { granted: true, used: 1 });
eq('the reply count is one', await freshStore.readUsage(who, today), 1);
eq('and the send count is untouched by it', await freshStore.readSendUsage!(who, today), 2);

// ---- addUsage moves the reply counter by a delta
await freshStore.addUsage(who, today, 2);
eq('adding two to the reply counter reads back as three', await freshStore.readUsage(who, today), 3);

// ---- one day is one document
eq('yesterday is a different day with nothing spent', await freshStore.readSendUsage!(who, yesterday), 0);

// ---- two sends arriving together cannot both pass a cap of one
const racer = 'usage-proof-racer';
const [a, b] = await Promise.all([
  freshStore.reserveSend!(racer, today, 1),
  freshStore.reserveSend!(racer, today, 1),
]);
check('two simultaneous sends cannot both pass a cap of one',
  [a.granted, b.granted].filter(Boolean).length === 1, { a, b });
eq('and the counter shows exactly one', await freshStore.readSendUsage!(racer, today), 1);

// ---- the webhook's update dedupe, which is what stops a retry becoming a second reply
const firstClaim = await claimTelegramUpdate(9_000_001, 'chat-usage-proof', { username: 'usage-proof-member', text: 'hi' });
const retryClaim = await claimTelegramUpdate(9_000_001, 'chat-usage-proof', { username: 'usage-proof-member', text: 'hi' });
const otherClaim = await claimTelegramUpdate(9_000_002, 'chat-usage-proof', { username: 'usage-proof-member', text: 'hi' });
eq('the first delivery of an update is claimed', firstClaim, { first: true, backend: 'firestore' });
eq('the same update delivered again is refused as a retry', retryClaim, { first: false, backend: 'firestore' });
eq('a different update is claimed', otherClaim, { first: true, backend: 'firestore' });

// ---- the per-chat rate limit, and the single notice it sends
const chat = 'chat-usage-proof-rate';
const rate1 = await checkTelegramChatRate(chat, 2, 60_000);
const rate2 = await checkTelegramChatRate(chat, 2, 60_000);
const rate3 = await checkTelegramChatRate(chat, 2, 60_000);
const rate4 = await checkTelegramChatRate(chat, 2, 60_000);
eq('the first two commands in the window are allowed', [rate1.allowed, rate2.allowed], [true, true]);
eq('the third is refused and asks for a notice', [rate3.allowed, rate3.notify], [false, true]);
eq('the fourth is refused without a second notice', [rate4.allowed, rate4.notify], [false, false]);
const otherChat = await checkTelegramChatRate('chat-usage-proof-other', 2, 60_000);
eq('another chat has its own window', otherChat.allowed, true);

console.log(`checks passed: ${passed}`);
if (failures.length > 0) {
  console.log('FAILURES:');
  for (const failure of failures) console.log(` - ${failure}`);
  process.exitCode = 1;
}
