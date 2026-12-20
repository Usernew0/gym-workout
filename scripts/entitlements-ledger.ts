/**
 * The subscription ledger's fixtures: state, the three actions, the trail they leave,
 * and the endpoint that performs them.
 *
 * Everything here is the shipped code path. The states come from `subscriptionState`,
 * the rows from `buildLedgerRows`, the actions from `applySubscriptionAction`, the
 * trail from the same `saveEntitlementConfig` an admin's save goes through, and the
 * last section mounts the real endpoint on Express and calls it with real signed
 * tokens.
 *
 * The five things this has to get right:
 *   1. a stop and an expiry are different events, and the member loses the package
 *      either way
 *   2. a renewal extends the term the member has, and starts from today only when the
 *      term already ended
 *   3. a stop carries a reason and a name, and a resume does not erase it from history
 *   4. every client appears in the table, assigned or not
 *   5. the screen that writes is the ledger, and the review panel still cannot write
 *
 * Run with: npx tsx scripts/entitlements-ledger.ts
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { signToken } from '../server/security.js';
import { listActivityLogs, memoryActivityLogStore, setActivityLogStore } from '../server/activityLog.js';
import { handleAdminEntitlementsSubscription } from '../server/entitlementApi.js';
import { EntitlementStore, saveEntitlementConfig, setEntitlementStore } from '../server/entitlements.js';
import { EntitlementConfig, normalizeEntitlementConfig, resolveEntitlements } from '../src/lib/entitlements.js';
import { buildAuditRows } from '../src/lib/entitlementReview.js';
import {
  addMonths,
  applySubscriptionAction,
  buildLedgerRows,
  endOfUtcDay,
  renewalsFromLog,
  subscriptionState,
} from '../src/lib/subscriptionLedger.js';

process.env.SESSION_SECRET = 'v'.repeat(48);

let passed = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: string) {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function memoryEntitlementStore(seed: any = null): EntitlementStore {
  let config = seed;
  return {
    async readConfig() {
      return config;
    },
    async writeConfig(next) {
      config = next;
    },
    async readUsage() {
      return 0;
    },
    async addUsage() {},
  };
}

/** Fixed clock, so "in 3 days" means the same thing on every run. */
const NOW = new Date('2026-12-20T09:00:00.000Z');
const iso = (days: number, base: Date = NOW) => new Date(base.getTime() + days * 86_400_000).toISOString();
const day = (value: string | null | undefined) => (value ? value.slice(0, 10) : null);

const classic = {
  id: 'classic',
  nameEn: 'Classic',
  nameAr: 'كلاسيك',
  charts: { mode: 'list', allowed: ['volume'], max: 1 },
  themes: { mode: 'list', allowed: ['volt'], max: null },
  bot: {
    enabled: true,
    commands: ['workout', 'water'],
    dailyMessages: 10,
    dataScope: 'summary',
    memberSend: { enabled: false, perDay: 0 },
    notifications: { water: true, workout: false },
  },
  anatomy: { enabled: true, maxRegions: 2 },
  reference: { enabled: true, maxRegions: 2, maxExercisesPerMuscle: 3, maxVideosPerExercise: 1 },
};

const pro = {
  ...classic,
  id: 'pro',
  nameEn: 'Pro',
  nameAr: 'برو',
  charts: { mode: 'all', allowed: ['volume', 'topSet'], max: null },
  themes: { mode: 'all', allowed: ['volt', 'calm', 'scoreboard', 'poster', 'current'], max: null },
};

const baseConfig = (assignments: any = {}): EntitlementConfig =>
  normalizeEntitlementConfig({
    version: 5,
    defaultPackageId: 'classic',
    packages: [classic, pro],
    globalDisabled: [],
    assignments,
  });

const members = [
  { username: 'hassan', displayName: 'حسن' },
  { username: 'mariem', displayName: 'مريم' },
  { username: 'nour', displayName: 'نور' },
];

async function main() {
  // -------------------------------------------------------------------------
  console.log('\n1. What state a subscription is in');
  {
    const open = { packageId: 'pro' };
    check('no assignment is open, not active', subscriptionState(undefined, NOW) === 'open', subscriptionState(undefined, NOW));
    check('an assignment with no end date is open', subscriptionState(open, NOW) === 'open', subscriptionState(open, NOW));
    check(
      'an end date in the future is active',
      subscriptionState({ packageId: 'pro', expiresAt: iso(10) }, NOW) === 'active'
    );
    check(
      'an end date later today is "ends today", not "active"',
      subscriptionState({ packageId: 'pro', expiresAt: new Date('2026-12-20T23:59:59.999Z').toISOString() }, NOW) === 'endsToday'
    );
    check(
      'an end date in the past ran out',
      subscriptionState({ packageId: 'pro', expiresAt: iso(-1) }, NOW) === 'ranOut'
    );

    const stoppedFuture = {
      packageId: 'pro',
      expiresAt: iso(10),
      stoppedAt: iso(-2),
      stoppedBy: 'ebrahim',
      stopReason: 'asked to pause',
    };
    check('a stop beats a future end date', subscriptionState(stoppedFuture, NOW) === 'stopped', subscriptionState(stoppedFuture, NOW));
    check(
      'a stop on an already-expired term still reads as a stop',
      subscriptionState({ ...stoppedFuture, expiresAt: iso(-30) }, NOW) === 'stopped'
    );

    // The half-written record: a reason with no moment must not end anyone's access.
    const reasonOnly = normalizeEntitlementConfig({
      ...baseConfig({ hassan: { packageId: 'pro', expiresAt: iso(10), stopReason: 'left the gym' } }),
    });
    check(
      'a stop reason with no timestamp is dropped on read',
      reasonOnly.assignments.hassan.stopReason === undefined &&
        subscriptionState(reasonOnly.assignments.hassan, NOW) === 'active',
      String(reasonOnly.assignments.hassan.stopReason)
    );
    const badStamp = normalizeEntitlementConfig({
      ...baseConfig({ hassan: { packageId: 'pro', expiresAt: iso(10), stoppedAt: 'not a date', stopReason: 'x' } }),
    });
    check('a stop with an unreadable moment is not a stop', badStamp.assignments.hassan.stoppedAt === undefined);
  }

  // -------------------------------------------------------------------------
  console.log('\n2. The member actually loses the package');
  {
    const config = baseConfig({
      hassan: { packageId: 'pro', expiresAt: iso(10), overrides: { chartsMax: 1 } },
      mariem: { packageId: 'pro', expiresAt: iso(10), stoppedAt: iso(-1), stoppedBy: 'ebrahim', stopReason: 'paused' },
      nour: { packageId: 'pro', expiresAt: iso(-3) },
    });
    const hassan = resolveEntitlements(config, 'hassan', { now: NOW });
    const mariem = resolveEntitlements(config, 'mariem', { now: NOW });
    const nour = resolveEntitlements(config, 'nour', { now: NOW });

    check('a stopped member falls back to the default package', mariem.packageId === 'classic', mariem.packageId);
    check('and their exception stops with it', mariem.charts.max === 1, JSON.stringify(mariem.charts));
    check('the answer says stopped', mariem.subscription.stopped === true && mariem.subscription.expired === false);
    check('and keeps the reason', mariem.subscription.stopReason === 'paused', String(mariem.subscription.stopReason));
    check('an expired member says expired, not stopped', nour.subscription.expired === true && nour.subscription.stopped === false);
    check('the stopped member keeps their original end date', day(mariem.subscription.expiresAt) === day(iso(10)), String(day(mariem.subscription.expiresAt)));
    check('an untouched subscription is unaffected', hassan.packageId === 'pro' && hassan.charts.max === 1);
  }

  // -------------------------------------------------------------------------
  console.log('\n3. Renewing');
  {
    const running = baseConfig({ hassan: { packageId: 'pro', startsAt: iso(-30), expiresAt: '2027-01-10T23:59:59.999Z' } });
    const renewed = applySubscriptionAction(running, 'hassan', { action: 'renew', months: 1, actor: 'ebrahim', now: NOW });
    check('a renewal on a running term is accepted', renewed.ok === true, renewed.error);
    check(
      'and extends the end date the member already has',
      day(renewed.assignment?.expiresAt) === '2027-02-10',
      String(day(renewed.assignment?.expiresAt))
    );
    check(
      'written at the end of its UTC day',
      renewed.assignment?.expiresAt === '2027-02-10T23:59:59.999Z',
      String(renewed.assignment?.expiresAt)
    );
    check('the original start date is kept', renewed.assignment?.startsAt === iso(-30));
    check('the version goes up by one', renewed.config?.version === running.version + 1, String(renewed.config?.version));
    check(
      'nobody else in the config moves',
      JSON.stringify(renewed.config?.packages) === JSON.stringify(running.packages)
    );

    const lapsed = baseConfig({ hassan: { packageId: 'pro', expiresAt: '2026-12-10T23:59:59.999Z' } });
    const back = applySubscriptionAction(lapsed, 'hassan', { action: 'renew', months: 1, actor: 'ebrahim', now: NOW });
    check(
      'a renewal on a lapsed term starts from today, not from the missed date',
      day(back.assignment?.expiresAt) === '2027-01-20',
      String(day(back.assignment?.expiresAt))
    );
    check('and stamps a start date the member did not have', day(back.assignment?.startsAt) === '2026-12-20', String(day(back.assignment?.startsAt)));

    const openEnded = baseConfig({ hassan: { packageId: 'pro' } });
    const term = applySubscriptionAction(openEnded, 'hassan', { action: 'renew', months: 12, actor: 'ebrahim', now: NOW });
    check('a member with no end date can be given a term', day(term.assignment?.expiresAt) === '2027-12-20', String(day(term.assignment?.expiresAt)));

    const stopped = baseConfig({
      hassan: { packageId: 'pro', expiresAt: iso(10), stoppedAt: iso(-1), stoppedBy: 'ebrahim', stopReason: 'paused' },
    });
    const refused = applySubscriptionAction(stopped, 'hassan', { action: 'renew', months: 1, actor: 'ebrahim', now: NOW });
    check('renewing a stopped subscription is refused', refused.ok === false);
    check('and says to resume first', /resume/i.test(refused.error || ''), refused.error);

    const badPeriod = applySubscriptionAction(running, 'hassan', { action: 'renew', months: 2, actor: 'ebrahim', now: NOW });
    check('a term that is not offered is refused', badPeriod.ok === false, badPeriod.error);

    const noAssignment = applySubscriptionAction(baseConfig({}), 'nour', { action: 'renew', months: 1, actor: 'ebrahim', now: NOW });
    check('a member with no subscription cannot be renewed', noAssignment.ok === false, noAssignment.error);

    const noActor = applySubscriptionAction(running, 'hassan', { action: 'renew', months: 1, actor: '  ', now: NOW });
    check('an unnamed admin is refused', noActor.ok === false, noActor.error);

    check(
      'month arithmetic clamps to the last day: 31 Jan + 1 month',
      day(addMonths(new Date('2027-01-31T12:00:00.000Z'), 1).toISOString()) === '2027-02-28'
    );
    check(
      'and in a leap year it is the 29th',
      day(addMonths(new Date('2028-01-31T12:00:00.000Z'), 1).toISOString()) === '2028-02-29'
    );
    check(
      'the end of a UTC day is 23:59:59.999',
      endOfUtcDay(new Date('2026-12-20T09:00:00.000Z')) === '2026-12-20T23:59:59.999Z'
    );
  }

  // -------------------------------------------------------------------------
  console.log('\n4. Stopping and resuming');
  {
    const running = baseConfig({ hassan: { packageId: 'pro', expiresAt: '2027-01-10T23:59:59.999Z' } });
    const stopped = applySubscriptionAction(running, 'hassan', { action: 'stop', reason: 'asked to pause', actor: 'ebrahim', now: NOW });
    check('a stop with a reason is accepted', stopped.ok === true, stopped.error);
    check('it records the moment', stopped.assignment?.stoppedAt === NOW.toISOString(), String(stopped.assignment?.stoppedAt));
    check('and who did it', stopped.assignment?.stoppedBy === 'ebrahim', String(stopped.assignment?.stoppedBy));
    check('and why', stopped.assignment?.stopReason === 'asked to pause', String(stopped.assignment?.stopReason));
    check(
      'the end date is left exactly where it was',
      stopped.assignment?.expiresAt === '2027-01-10T23:59:59.999Z',
      String(stopped.assignment?.expiresAt)
    );
    check('the state becomes stopped', subscriptionState(stopped.assignment, NOW) === 'stopped');

    const noReason = applySubscriptionAction(running, 'hassan', { action: 'stop', reason: '   ', actor: 'ebrahim', now: NOW });
    check('a stop without a reason is refused', noReason.ok === false, noReason.error);
    const longReason = applySubscriptionAction(running, 'hassan', { action: 'stop', reason: 'x'.repeat(400), actor: 'ebrahim', now: NOW });
    check('a 400-character reason is refused', longReason.ok === false, longReason.error);
    const twice = applySubscriptionAction(stopped.config!, 'hassan', { action: 'stop', reason: 'again', actor: 'ebrahim', now: NOW });
    check('stopping twice is refused', twice.ok === false, twice.error);

    const lapsed = baseConfig({ hassan: { packageId: 'pro', expiresAt: iso(-2) } });
    const stopExpired = applySubscriptionAction(lapsed, 'hassan', { action: 'stop', reason: 'gone', actor: 'ebrahim', now: NOW });
    check('stopping a term that already ran out is refused', stopExpired.ok === false);
    check('and says it already ran out', /ran out/i.test(stopExpired.error || ''), stopExpired.error);

    const resumed = applySubscriptionAction(stopped.config!, 'hassan', { action: 'resume', actor: 'ebrahim', now: NOW });
    check('a resume is accepted', resumed.ok === true, resumed.error);
    check(
      'it clears the stop record',
      resumed.assignment?.stoppedAt === undefined &&
        resumed.assignment?.stoppedBy === undefined &&
        resumed.assignment?.stopReason === undefined
    );
    check(
      'and puts the member back on the term they had',
      resumed.assignment?.expiresAt === '2027-01-10T23:59:59.999Z',
      String(resumed.assignment?.expiresAt)
    );
    check('so the state is active again', subscriptionState(resumed.assignment, NOW) === 'active');

    const notStopped = applySubscriptionAction(running, 'hassan', { action: 'resume', actor: 'ebrahim', now: NOW });
    check('resuming something that is not stopped is refused', notStopped.ok === false, notStopped.error);

    const lapsedWhileStopped = baseConfig({
      hassan: { packageId: 'pro', expiresAt: iso(-1), stoppedAt: iso(-20), stoppedBy: 'ebrahim', stopReason: 'paused' },
    });
    const late = applySubscriptionAction(lapsedWhileStopped, 'hassan', { action: 'resume', actor: 'ebrahim', now: NOW });
    check('resuming a term that ended while stopped is allowed', late.ok === true, late.error);
    check('but says the term is over and needs a renewal', /renew/i.test(late.summary || ''), late.summary);
    check('and the state is ran out, not active', subscriptionState(late.assignment, NOW) === 'ranOut');
  }

  // -------------------------------------------------------------------------
  console.log('\n5. Every client is in the table');
  {
    const config = baseConfig({
      hassan: { packageId: 'pro', expiresAt: iso(30) },
      mariem: { packageId: 'pro', expiresAt: iso(-5) },
      ehab: { packageId: 'pro', expiresAt: '2026-12-20T23:59:59.999Z' },
      salma: { packageId: 'pro', expiresAt: iso(1), stoppedAt: iso(-1), stoppedBy: 'ebrahim', stopReason: 'paused' },
      ghost: { packageId: 'pro', expiresAt: iso(9) },
    });
    const rows = buildLedgerRows(config, members, [], NOW);
    check('a member with no assignment is listed', rows.some((row) => row.username === 'nour'), String(rows.length));
    check('a member with no assignment reads "open"', rows.find((row) => row.username === 'nour')?.state === 'open');
    check(
      'an assignment whose account is gone is still listed',
      rows.some((row) => row.username === 'ghost'),
      rows.map((r) => r.username).join(',')
    );
    check(
      'the ones needing attention come first',
      rows.map((r) => r.username).join(',') === 'salma,mariem,ehab,ghost,hassan,nour',
      rows.map((r) => `${r.username}:${r.state}`).join(',')
    );
    check('a stopped row names who stopped it', rows[0].stoppedBy === 'ebrahim' && rows[0].stopReason === 'paused');
    check('a display name is carried when there is one', rows.find((r) => r.username === 'hassan')?.displayName === 'حسن');
  }

  // -------------------------------------------------------------------------
  console.log('\n6. Renewals are read back from the history');
  {
    const log = [
      {
        id: 'l1',
        username: 'ebrahim',
        action: 'entitlement.assign',
        details: JSON.stringify({
          member: 'hassan',
          changes: [{ field: 'expiresAt', before: '2026-12-10T23:59:59.999Z', after: '2027-01-10T23:59:59.999Z' }],
        }),
        timestamp: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'l2',
        username: 'nour',
        action: 'entitlement.assign',
        details: JSON.stringify({
          member: 'hassan',
          changes: [{ field: 'expiresAt', before: '2027-01-10T23:59:59.999Z', after: '2027-02-10T23:59:59.999Z' }],
        }),
        timestamp: '2026-12-05T10:00:00.000Z',
      },
      {
        id: 'l3',
        username: 'ebrahim',
        action: 'entitlement.assign',
        details: JSON.stringify({
          member: 'hassan',
          changes: [{ field: 'expiresAt', before: '2027-02-10T23:59:59.999Z', after: '2027-01-10T23:59:59.999Z' }],
        }),
        timestamp: '2026-12-06T10:00:00.000Z',
      },
      {
        id: 'l4',
        username: 'nour',
        action: 'entitlement.assign',
        details: JSON.stringify({
          member: 'hassan',
          changes: [{ field: 'expiresAt', before: 'not set', after: '2027-03-10T23:59:59.999Z' }],
        }),
        timestamp: '2026-12-07T10:00:00.000Z',
      },
    ];
    const renewals = renewalsFromLog(log, 'hassan');
    check('two forward moves count as two renewals', renewals.length === 2, String(renewals.length));
    check('the newest comes first', renewals[0].at === '2026-12-05T10:00:00.000Z', renewals[0].at);
    check('the admin who did it is named', renewals[0].by === 'nour', renewals[0].by);
    check(
      'a date moved backwards is not a renewal',
      !renewals.some((row) => row.at === '2026-12-06T10:00:00.000Z'),
      renewals.map((row) => row.at).join(',')
    );
    check('a value the log could not read is not a renewal', renewals.length === 2);
  }

  // -------------------------------------------------------------------------
  console.log('\n7. The write, end to end');
  {
    setActivityLogStore(memoryActivityLogStore([]));
    setEntitlementStore(
      memoryEntitlementStore({
        version: 1,
        defaultPackageId: 'classic',
        packages: [classic, pro],
        globalDisabled: [],
        assignments: {
          hassan: { packageId: 'pro', startsAt: iso(-30), expiresAt: '2027-01-10T23:59:59.999Z' },
        },
      })
    );

    const app = express();
    app.use(express.json());
    app.all('/api/admin/entitlements/subscription', handleAdminEntitlementsSubscription);
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}/api/admin/entitlements/subscription`;

    const adminToken = signToken({ typ: 'session', sub: 'acc-admin', u: 'ebrahim', role: 'admin', src: 'adminAccount' });
    const memberToken = signToken({ typ: 'session', sub: 'acc-hassan', u: 'hassan', role: 'user', src: 'userAccount' });

    const anon = await fetch(baseUrl, { method: 'POST' });
    check('the action needs a session', anon.status === 401, String(anon.status));

    const asMember = await fetch(baseUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${memberToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'hassan', action: 'renew', months: 12 }),
    });
    const asMemberBody: any = await asMember.json().catch(() => null);
    check('a member cannot change a subscription, even their own', asMember.status === 403, String(asMember.status));
    check('with admin_only', asMemberBody?.code === 'admin_only', String(asMemberBody?.code));

    const get = await fetch(baseUrl, { headers: { authorization: `Bearer ${adminToken}` } });
    check('reading the action path is not a method', get.status === 405, String(get.status));

    const unknown = await fetch(baseUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'hassan', action: 'cancel' }),
    });
    check('an unknown action is refused', unknown.status === 400, String(unknown.status));

    const noReason = await fetch(baseUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'hassan', action: 'stop' }),
    });
    check('a stop with no reason is refused by the server', noReason.status === 400, String(noReason.status));

    const renewed = await fetch(baseUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'hassan', action: 'renew', months: 1 }),
    });
    const renewedBody: any = await renewed.json().catch(() => null);
    check('an admin renews and gets the saved config back', renewed.status === 200 && renewedBody?.success === true, String(renewed.status));
    check(
      'the saved config carries the new end date',
      day(renewedBody?.config?.assignments?.hassan?.expiresAt) === '2027-02-10',
      String(day(renewedBody?.config?.assignments?.hassan?.expiresAt))
    );
    check('and the version moved', renewedBody?.config?.version === 2, String(renewedBody?.config?.version));

    const stopped = await fetch(baseUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'hassan', action: 'stop', reason: 'asked to pause' }),
    });
    const stoppedBody: any = await stopped.json().catch(() => null);
    check('an admin stops it', stopped.status === 200 && stoppedBody?.config?.assignments?.hassan?.stoppedAt, String(stopped.status));

    const resumed = await fetch(baseUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'hassan', action: 'resume' }),
    });
    const resumedBody: any = await resumed.json().catch(() => null);
    check('and resumes it', resumed.status === 200, String(resumed.status));
    check(
      'the stored assignment has no stop left',
      resumedBody?.config?.assignments?.hassan?.stoppedAt === undefined,
      String(resumedBody?.config?.assignments?.hassan?.stoppedAt)
    );

    const entries = await listActivityLogs(100);
    const hassanLines = buildAuditRows(entries).filter((row) => row.member === 'hassan');
    check('every action left a line', hassanLines.length === 3, String(hassanLines.length));
    check('each line names the admin who did it', hassanLines.every((row) => row.actor === 'ebrahim'));
    check(
      'the renewal line keeps the value before it',
      hassanLines.some((row) =>
        row.changes.some(
          (change) =>
            change.field === 'expiresAt' &&
            change.before === '2027-01-10T23:59:59.999Z' &&
            change.after === '2027-02-10T23:59:59.999Z'
        )
      ),
      JSON.stringify(hassanLines.map((row) => row.changes.map((c) => `${c.field}:${c.before}->${c.after}`)))
    );
    check(
      'the stop line carries the reason and the name',
      hassanLines.some(
        (row) =>
          row.changes.some((change) => change.field === 'stopReason' && change.after === 'asked to pause') &&
          row.changes.some((change) => change.field === 'stoppedBy' && change.after === 'ebrahim')
      ),
      JSON.stringify(hassanLines.map((row) => row.changes.map((c) => c.field)))
    );
    check(
      'and the resume did not erase it: the stop is still a line in the history',
      hassanLines.some((row) => row.changes.some((change) => change.field === 'stoppedAt' && change.after !== 'not set')),
      JSON.stringify(hassanLines.map((row) => row.changes.map((c) => `${c.field}:${c.after}`)))
    );

    // "What did this member's subscription look like in March": fold the history up to
    // any point and read the values it held then.
    const fold = (until: number) => {
      const state: Record<string, string> = {};
      hassanLines
        .slice()
        .reverse()
        .slice(0, until)
        .forEach((row) => row.changes.forEach((change) => (state[change.field] = change.after)));
      return state;
    };
    check('after the renewal the end date was 2027-02-10', fold(1).expiresAt === '2027-02-10T23:59:59.999Z', JSON.stringify(fold(1)));
    check('after the stop it carried a reason', fold(2).stopReason === 'asked to pause', JSON.stringify(fold(2)));
    check('and after the resume it read "not set" again', fold(3).stopReason === 'not set', JSON.stringify(fold(3)));

    server.close();
  }

  // -------------------------------------------------------------------------
  console.log('\n7b. A date on its own is not an exception');
  {
    const dated = baseConfig({
      hassan: { packageId: 'pro', expiresAt: iso(40), overrides: { chartsMax: 1, expiresAt: iso(5) } },
      nour: { packageId: 'pro', expiresAt: iso(40), overrides: { expiresAt: iso(5) } },
    });
    const rows = buildLedgerRows(dated, members, [], NOW);
    check('a real exception is still an exception in the ledger', rows.find((row) => row.username === 'hassan')?.hasOverride === true);
    check('a date on its own is not', rows.find((row) => row.username === 'nour')?.hasOverride === false);
  }

  console.log('\n8. The screen that writes is the ledger');
  {
    // The ledger panel is gone: its rows became the members table. The same guarantees are
    // checked against the table now — it asks for a reason, it hands the action to the
    // store rather than calling the API, and it says what a stop does before doing it.
    const table = fs.readFileSync(path.resolve('src/components/admin/MemberAssignmentTable.tsx'), 'utf8');
    check('the members table asks for a reason before a stop', /stop-reason/.test(table) && /reason/.test(table));
    check('it hands the action to the store', /runSubscription\(/.test(table));
    check('it does not call the API itself', !/authFetch|fetch\(/.test(table));
    check('it says a stop cuts access now', table.includes('بيقطع الوصول فورًا'));
    check('the ledger panel is gone', !fs.existsSync(path.resolve('src/components/admin/SubscriptionLedgerPanel.tsx')));

    const review = fs.readFileSync(path.resolve('src/components/admin/EntitlementReviewPanel.tsx'), 'utf8');
    // The panel has two kinds of button and neither writes the config: a section that
    // folds open, and the delete on one history line. What it must not have is a control
    // that saves the packages, which is what this screen was built to be free of.
    check('the review panel has no control that writes', !/onSave|saveAdminEntitlementConfig/.test(review));
    check('and no field that writes', (review.match(/<input|<textarea/g) || []).length === 0);
    check('and no request of its own', !/authFetch|fetch\(/.test(review));
    check('and does not import the ledger', !/subscriptionLedger|SubscriptionLedgerPanel/.test(review));
    check('and still says it is read-only', review.includes('Read-only') && review.includes('قراءة بس'));

    // The ledger's rows are the member rows now: assignment, dates, state and the two
    // actions live on the table in User accounts, and Packages keeps only packages.
    const section = fs.readFileSync(path.resolve('src/components/admin/AdminPackagesSection.tsx'), 'utf8');
    check('the members table carries the two ledger actions', /runSubscription\([^)]*'renew'/.test(table) && /runSubscription\([^)]*'stop'/.test(table));
    check('and shows each member its state', /<StateBadge state=\{row\.state\}/.test(table));
    check('the packages section no longer mounts the ledger', !/SubscriptionLedgerPanel/.test(section));
    check('and the review panel gets no handler', /<EntitlementReviewPanel[\s\S]{0,400}?\/>/.test(section) && !/<EntitlementReviewPanel[\s\S]{0,400}?onAction/.test(section));
  }

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
