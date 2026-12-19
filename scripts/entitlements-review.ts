/**
 * The admin review screen's fixtures: expiring subscriptions, the override log, and the
 * preview as a member.
 *
 * Everything here is the shipped code path. The expiring list, the override rows, the
 * audit parser and the preview are the same functions the panel renders, the audit lines
 * are written by the same `saveEntitlementConfig` an admin's save goes through, and the
 * last section mounts the real review endpoint on Express and calls it with real signed
 * tokens.
 *
 * The four cases the review has to get right:
 *   1. a member with an exception
 *   2. a member on the default package
 *   3. an expired subscription
 *   4. a member whose package closes a surface
 *
 * Run with: npx tsx scripts/entitlements-review.ts
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { signToken } from '../server/security.js';
import { memoryActivityLogStore, setActivityLogStore } from '../server/activityLog.js';
import { handleAdminEntitlementsReview } from '../server/entitlementApi.js';
import {
  EntitlementStore,
  saveEntitlementConfig,
  setEntitlementStore,
} from '../server/entitlements.js';
import { diffEntitlementConfig, formatAuditValue } from '../server/entitlementAudit.js';
import {
  EntitlementConfig,
  LEGACY_FULL_PACKAGE,
  normalizeEntitlementConfig,
  resolveEntitlements,
} from '../src/lib/entitlements.js';
import {
  buildAuditRows,
  buildExpiringRows,
  buildOverrideRows,
  overrideFields,
  previewMember,
} from '../src/lib/entitlementReview.js';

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
const iso = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();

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
  anatomy: { enabled: true, maxRegions: null },
  reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: 2 },
};

const closedReference = {
  ...classic,
  id: 'no-reference',
  nameEn: 'No reference',
  nameAr: 'من غير مرجع',
  reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null },
};

const config: EntitlementConfig = normalizeEntitlementConfig({
  version: 7,
  defaultPackageId: 'classic',
  packages: [classic, pro, closedReference],
  globalDisabled: [],
  assignments: {
    // 1. an exception on top of a package
    hassan: {
      packageId: 'pro',
      overrides: { chartsMax: 1, referenceEnabled: false },
      updatedBy: 'ebrahim',
      updatedAt: iso(-3),
      expiresAt: iso(20),
    },
    // 2. no assignment at all: the default package answers
    // (nour is deliberately absent from assignments)
    // 3. an expired subscription
    mariem: {
      packageId: 'pro',
      overrides: { botDailyMessages: 50 },
      updatedBy: 'ebrahim',
      updatedAt: iso(-40),
      startsAt: iso(-70),
      expiresAt: iso(-2),
    },
    // 4. a package that closes a surface
    ehab: { packageId: 'no-reference', updatedBy: 'ebrahim', updatedAt: iso(-10), expiresAt: iso(3) },
    // Ends later today: still in force, flagged as ending today.
    adel: { packageId: 'classic', updatedBy: 'ebrahim', updatedAt: iso(-1), expiresAt: new Date(NOW.getTime() + 3 * 3_600_000).toISOString() },
    salma: { packageId: 'pro', updatedBy: 'ebrahim', updatedAt: iso(-5) },
  },
});

async function main() {
  console.log('\n1. Who runs out when');
  {
    const rows = buildExpiringRows(config, NOW);
    console.log('   order', rows.map((row) => `${row.username}:${row.daysLeft}`).join(' '));
    check('only members with an end date are listed', rows.length === 4, String(rows.length));
    check('a member with no end date is absent', !rows.some((row) => row.username === 'salma'));
    check(
      'soonest first, expired at the top',
      rows.map((row) => row.username).join(',') === 'mariem,adel,ehab,hassan',
      rows.map((row) => row.username).join(',')
    );
    const expired = rows[0];
    check('the expired row says it ran out', expired.state === 'expired' && expired.daysLeft === -2, `${expired.state}/${expired.daysLeft}`);
    check('and names the package answering now, not the one that ended', expired.packageId === 'classic', expired.packageId);
    check('an expired row keeps its exception visible', expired.hasOverride, String(expired.hasOverride));
    const today = rows.find((row) => row.username === 'adel');
    check('an end date today is "today", not "active"', today?.state === 'today', String(today?.state));
    const soon = rows.find((row) => row.username === 'ehab');
    check('three days out is flagged as running out', soon?.state === 'soon', String(soon?.state));
    const later = rows.find((row) => row.username === 'hassan');
    check('twenty days out is still active', later?.state === 'later', String(later?.state));
    check('the row carries who set it', later?.updatedBy === 'ebrahim', String(later?.updatedBy));
  }

  console.log('\n2. The override log: who has an exception today');
  {
    const rows = buildOverrideRows(config, NOW);
    console.log('   overrides', rows.map((row) => row.username).join(' '));
    check('only members with an exception are listed', rows.map((row) => row.username).join(',') === 'hassan,mariem', rows.map((row) => row.username).join(','));
    const hassan = rows.find((row) => row.username === 'hassan');
    check('the fields an exception sets are named', hassan?.fields.length === 2, String(hassan?.fields.length));
    check(
      'with their labels and values',
      hassan?.fields.some((field) => field.labelEn === 'Charts shown' && field.value === '1') &&
        hassan?.fields.some((field) => field.labelEn === 'Reference' && field.value === 'off'),
      JSON.stringify(hassan?.fields)
    );
    check('a member on the plain package is not an exception', !rows.some((row) => row.username === 'ehab'));

    const fields = overrideFields({ referenceEnabled: false, referenceMaxVideos: null, botCommands: ['workout'] });
    check('off reads as off', fields.find((field) => field.key === 'referenceEnabled')?.value === 'off');
    check('no cap reads as "no cap", not as zero', fields.find((field) => field.key === 'referenceMaxVideos')?.value === 'no cap');
    check('a list reads as its items', fields.find((field) => field.key === 'botCommands')?.value === 'workout');
  }

  console.log('\n3. What changed: before and after');
  {
    const before = config;
    const after = normalizeEntitlementConfig({
      ...config,
      version: 8,
      assignments: {
        ...config.assignments,
        hassan: {
          ...config.assignments.hassan,
          packageId: 'classic',
          overrides: { chartsMax: 3 },
          expiresAt: iso(45),
        },
        nour: { packageId: 'classic' },
      },
    });
    const drafts = diffEntitlementConfig(before, after);
    const hassanDraft = drafts.find((draft) => draft.member === 'hassan');
    check('one line per changed member', drafts.filter((draft) => draft.member === 'hassan').length === 1);
    check('the package change is recorded with its before', hassanDraft?.changes.find((c) => c.field === 'package')?.before === 'pro', JSON.stringify(hassanDraft?.changes));
    check('and its after', hassanDraft?.changes.find((c) => c.field === 'package')?.after === 'classic');
    check('a changed cap keeps both values', hassanDraft?.changes.find((c) => c.field === 'chartsMax')?.before === '1' && hassanDraft?.changes.find((c) => c.field === 'chartsMax')?.after === '3', JSON.stringify(hassanDraft?.changes));
    check('an added end date is a change', hassanDraft?.changes.some((c) => c.field === 'expiresAt' && c.after.startsWith('2027')), JSON.stringify(hassanDraft?.changes));
    check('a removed override field is a change', hassanDraft?.changes.some((c) => c.field === 'referenceEnabled' && c.after === 'not set'), JSON.stringify(hassanDraft?.changes));
    check('a new member is an assignment', drafts.find((draft) => draft.member === 'nour')?.action === 'entitlement.assign');
    check('an unchanged member produces no line', !drafts.some((draft) => draft.member === 'ehab'));

    const removed = diffEntitlementConfig(before, normalizeEntitlementConfig({ ...config, assignments: { ...config.assignments, adel: undefined } }));
    check('a removed assignment is its own action', removed.find((draft) => draft.member === 'adel')?.action === 'entitlement.remove', JSON.stringify(removed.map((d) => d.action)));

    check('a save that changes nothing writes nothing', diffEntitlementConfig(before, before).length === 0);

    // The bot's numbers and its chat switch are fields an admin changes on their own, so
    // each one has to leave a line without any other field moving.
    const botFields = (patch: Record<string, unknown>) =>
      normalizeEntitlementConfig({
        ...before,
        packages: before.packages.map((pkg) =>
          pkg.id === 'pro' ? { ...pkg, bot: { ...pkg.bot, ...patch } } : pkg
        ),
      });
    const limitLine = diffEntitlementConfig(before, botFields({ perCommand: { pdf: 8 } }))
      .flatMap((draft) => draft.changes)
      .find((change) => change.field === 'package:pro');
    check('a command limit on its own is recorded', Boolean(limitLine), JSON.stringify(limitLine));
    check('and the line names the command and its number', Boolean(limitLine?.after.includes('limits=pdf:8')), limitLine?.after);
    const capLine = diffEntitlementConfig(before, botFields({ totalCeiling: 5 }))
      .flatMap((draft) => draft.changes)
      .find((change) => change.field === 'package:pro');
    check('the overall cap on its own is recorded', Boolean(capLine?.after.includes('cap=5/day')), capLine?.after);
    const chatLine = diffEntitlementConfig(before, botFields({ chatSurface: true }))
      .flatMap((draft) => draft.changes)
      .find((change) => change.field === 'package:pro');
    check('the chat surface on its own is recorded', Boolean(chatLine), JSON.stringify(chatLine));
    check('and the line says it opened', Boolean(chatLine?.before.includes('chat=off') && chatLine?.after.includes('chat=on')), JSON.stringify(chatLine));
    check('no cap and not set are different answers', formatAuditValue(null) === 'no cap' && formatAuditValue(undefined) === 'not set');
  }

  console.log('\n4. Preview as member');
  {
    const withOverride = previewMember(config, 'hassan', NOW);
    check('the package is the assigned one', withOverride.packageId === 'pro', withOverride.packageId);
    check('the source is the package, not the exception, for the package itself', withOverride.source === 'package', withOverride.source);
    const charts = withOverride.surfaces.find((surface) => surface.key === 'charts');
    check('the exception is what answers for the charts', charts?.source === 'override', String(charts?.source));
    check('and it cut the charts to one', charts?.detailEn.startsWith('1 open'), String(charts?.detailEn));
    const reference = withOverride.surfaces.find((surface) => surface.key === 'reference');
    check('the exception closed the reference', reference?.open === false && reference?.source === 'override', `${reference?.open}/${reference?.source}`);
    check('the preview is the resolver answer, not a copy of it', JSON.stringify(withOverride.entitlements) === JSON.stringify(resolveEntitlements(config, 'hassan', { now: NOW })));
    check('the end date travels with the preview', withOverride.expiresAt === iso(20) && withOverride.daysLeft === 20, `${withOverride.expiresAt}/${withOverride.daysLeft}`);

    const onDefault = previewMember(config, 'nour', NOW);
    check('a member with no assignment is on the default package', onDefault.packageId === 'classic', onDefault.packageId);
    check('and the source says default', onDefault.source === 'default', onDefault.source);
    check('the default is not flagged as legacy here', onDefault.isLegacyDefault === false, String(onDefault.isLegacyDefault));
    check('with no end date to show', onDefault.expiresAt === null, String(onDefault.expiresAt));

    const expired = previewMember(config, 'mariem', NOW);
    check('an expired subscription is flagged', expired.expired === true);
    check('and the default package answers', expired.packageId === 'classic' && expired.source === 'default', `${expired.packageId}/${expired.source}`);
    check('the exception stopped applying with it', expired.surfaces.find((s) => s.key === 'bot')?.source === 'default', String(expired.surfaces.find((s) => s.key === 'bot')?.source));
    check('the old end date is still shown, so the admin sees why', expired.expiresAt === iso(-2) && expired.daysLeft === -2, `${expired.expiresAt}/${expired.daysLeft}`);

    const closed = previewMember(config, 'ehab', NOW);
    const closedReferenceSurface = closed.surfaces.find((surface) => surface.key === 'reference');
    check('a package that closes a surface shows it closed', closedReferenceSurface?.open === false, String(closedReferenceSurface?.open));
    check('and names the package as the reason', closedReferenceSurface?.source === 'package', String(closedReferenceSurface?.source));
    check('the other surfaces stay open', closed.surfaces.find((s) => s.key === 'anatomy')?.open === true);

    const vetoed = previewMember(
      normalizeEntitlementConfig({ ...config, globalDisabled: ['reference', 'anatomy'] }),
      'hassan',
      NOW
    );
    check('a global veto closes the surface whatever the exception says', vetoed.surfaces.find((s) => s.key === 'reference')?.source === 'global');
    check('and is listed on the preview', vetoed.vetoes.join(',') === 'reference,anatomy', vetoed.vetoes.join(','));
    check('the veto wins over an exception that opens it', vetoed.surfaces.find((s) => s.key === 'anatomy')?.open === false);

    const legacy = previewMember(normalizeEntitlementConfig({ version: 1, defaultPackageId: 'x', packages: [] }), 'someone', NOW);
    check('an empty config still answers with the built-in package', legacy.packageId === LEGACY_FULL_PACKAGE.id && legacy.isLegacyDefault, legacy.packageId);
  }

  console.log('\n5. A save leaves the trail the screen reads');
  {
    setEntitlementStore(memoryEntitlementStore());
    setActivityLogStore(memoryActivityLogStore());
    const base = {
      version: 1,
      defaultPackageId: 'classic',
      packages: [classic as any, pro as any],
      globalDisabled: [],
      assignments: { hassan: { packageId: 'classic' } },
    };
    await saveEntitlementConfig(base, 'ebrahim');
    const saved = await saveEntitlementConfig(
      {
        ...base,
        version: 2,
        assignments: {
          hassan: { packageId: 'pro', startsAt: iso(-1), expiresAt: iso(30) },
          nour: { packageId: 'classic' },
        },
      },
      'ebrahim'
    );
    check('the save stores the dates', saved.ok === true && saved.config.assignments.hassan.expiresAt === iso(30), saved.ok ? String(saved.config.assignments.hassan.expiresAt) : String((saved as any).error));
    check('and who set them', saved.ok === true && saved.config.assignments.hassan.updatedBy === 'ebrahim');

    // The review endpoint reads the same store.
    const app = express();
    app.use(express.json());
    app.all('/api/admin/entitlements/review', handleAdminEntitlementsReview);
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const adminToken = signToken({ typ: 'session', sub: 'acc-admin', u: 'ebrahim', role: 'admin', src: 'adminAccount' });
    const memberToken = signToken({ typ: 'session', sub: 'acc-hassan', u: 'hassan', role: 'user', src: 'userAccount' });

    const anon = await fetch(`${baseUrl}/api/admin/entitlements/review`);
    check('the review needs a session', anon.status === 401, String(anon.status));

    const member = await fetch(`${baseUrl}/api/admin/entitlements/review`, {
      headers: { authorization: `Bearer ${memberToken}` },
    });
    const memberBody: any = await member.json().catch(() => null);
    check('a member session is refused', member.status === 403, String(member.status));
    check('with admin_only', memberBody?.code === 'admin_only', String(memberBody?.code));

    const post = await fetch(`${baseUrl}/api/admin/entitlements/review`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    check('the review has no write method', post.status === 405, String(post.status));

    const review = await fetch(`${baseUrl}/api/admin/entitlements/review`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const reviewBody: any = await review.json().catch(() => null);
    check('an admin gets the config', review.status === 200 && reviewBody?.config?.version === 2, String(review.status));
    check('and the log', Array.isArray(reviewBody?.log) && reviewBody.log.length >= 3, String(reviewBody?.log?.length));

    const rows = buildAuditRows(reviewBody?.log || []);
    const hassanRows = rows.filter((row) => row.member === 'hassan');
    check('the log names the member', hassanRows.length >= 1, String(hassanRows.length));
    check('the actor is on the line', hassanRows[0]?.actor === 'ebrahim', String(hassanRows[0]?.actor));
    check(
      'the package change keeps the value before it',
      hassanRows.some((row) => row.changes.some((change) => change.field === 'package' && change.before === 'classic' && change.after === 'pro')),
      JSON.stringify(hassanRows.map((row) => row.changes))
    );
    check(
      'the end date is in the trail too',
      hassanRows.some((row) => row.changes.some((change) => change.field === 'expiresAt' && change.after === iso(30))),
      JSON.stringify(hassanRows.map((row) => row.changes.map((c) => `${c.field}:${c.after}`)))
    );
    check('a new member gets their own line', rows.some((row) => row.member === 'nour'));

    server.close();
  }

  console.log('\n5b. An exception can carry its own end date');
  {
    const endsAt = '2026-12-21T23:59:59.999Z';
    const dated = normalizeEntitlementConfig({
      ...config,
      version: 9,
      assignments: {
        ...config.assignments,
        hassan: { ...config.assignments.hassan, overrides: { chartsMax: 1, expiresAt: endsAt } },
        salma: { packageId: 'pro', overrides: { themes: ['volt'], expiresAt: '2026-12-19T23:59:59.999Z' } },
      },
    });
    const rows = buildOverrideRows(dated, NOW);
    const hassan = rows.find((row) => row.username === 'hassan');
    check('the exception row carries its own end date', hassan?.overrideExpiresAt === endsAt, String(hassan?.overrideExpiresAt));
    check('a date is not counted as a bend', hassan?.fields.length === 1 && !hassan?.fields.some((field) => field.key === 'expiresAt'), JSON.stringify(hassan?.fields));
    check('an exception inside its date is in force', hassan?.overrideExpired === false, String(hassan?.overrideExpired));
    const salma = rows.find((row) => row.username === 'salma');
    check(
      'an exception past its date is flagged ended, not the subscription',
      salma?.overrideExpired === true && salma?.expired === false,
      `${salma?.overrideExpired}/${salma?.expired}`
    );

    const preview = previewMember(dated, 'salma', NOW);
    check('the preview says the exception ended', preview.overrides.expired === true && preview.overrides.active === false);
    check(
      'and the package answers as written',
      preview.surfaces.find((surface) => surface.key === 'themes')?.source === 'package',
      String(preview.surfaces.find((surface) => surface.key === 'themes')?.source)
    );
    const livePreview = previewMember(dated, 'hassan', NOW);
    check('a live exception still answers', livePreview.overrides.active === true && livePreview.overrides.expiresAt === endsAt);

    const dateOnly = normalizeEntitlementConfig({
      ...config,
      version: 10,
      assignments: { ...config.assignments, salma: { packageId: 'pro', overrides: { expiresAt: endsAt } } },
    });
    check('an exception that only carries a date makes no row', !buildOverrideRows(dateOnly, NOW).some((row) => row.username === 'salma'));

    const before = normalizeEntitlementConfig({ ...config, assignments: { hassan: { packageId: 'pro', overrides: { chartsMax: 1 } } } });
    const after = normalizeEntitlementConfig({ ...before, assignments: { hassan: { packageId: 'pro', overrides: { chartsMax: 1, expiresAt: endsAt } } } });
    const changes = diffEntitlementConfig(before, after).find((draft) => draft.member === 'hassan')?.changes || [];
    check('the exception date gets its own line', changes.length === 1 && changes[0].field === 'overrideExpiresAt', JSON.stringify(changes));
    const audit = buildAuditRows([
      { id: 'a1', username: 'ebrahim', action: 'entitlement.assign', timestamp: NOW.toISOString(), details: JSON.stringify({ member: 'hassan', changes }) },
    ]);
    check('and reads as an exception end date, not the subscription one', audit[0]?.changes[0]?.labelEn === 'Exception ends', String(audit[0]?.changes[0]?.labelEn));
  }

  console.log('\n6. The screen cannot change a package');
  {
    const file = path.resolve('src/components/admin/EntitlementReviewPanel.tsx');
    const source = fs.readFileSync(file, 'utf8');
    check('no package save handler is wired in', !/onSave|saveAdminEntitlementConfig|saveEntitlementConfig/.test(source));
    check('no request of its own', !/authFetch|fetch\(/.test(source));
    check('no input that writes (only the preview picker)', (source.match(/<input|<textarea/g) || []).length === 0);
    check('it says it is read-only', source.includes('Read-only') && source.includes('قراءة بس'));
    // The only write it can reach is the one passed in from the section: a log line.
    check('the only write it names is the log line', /onDeleteLogEntry\?\.|onDeleteLogEntry\b/.test(source) && !/onSave\b/.test(source));
    check('and the log starts folded', /useState\(false\)/.test(source) && source.includes('override-log-toggle'));
  }

  console.log('\n7. One line of the change history can be removed, and only that');
  {
    setEntitlementStore(memoryEntitlementStore());
    const log = memoryActivityLogStore();
    setActivityLogStore(log);
    const base = {
      version: 1,
      defaultPackageId: 'classic',
      packages: [classic as any, pro as any],
      globalDisabled: [],
      assignments: { hassan: { packageId: 'classic' } },
    };
    await saveEntitlementConfig(base, 'ebrahim');
    await saveEntitlementConfig(
      { ...base, version: 2, assignments: { hassan: { packageId: 'pro', expiresAt: iso(30) } } },
      'ebrahim'
    );
    // A line this path must never touch.
    await log.write({
      id: 'log_security_1',
      username: 'someone',
      action: 'auth.login_failed',
      details: 'Wrong password',
      timestamp: new Date().toISOString(),
    });

    const app = express();
    app.use(express.json());
    app.all('/api/admin/entitlements/review', handleAdminEntitlementsReview);
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => server.once('listening', () => r()));
    const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;
    const adminToken = signToken({ typ: 'session', sub: 'acc-admin', u: 'ebrahim', role: 'admin', src: 'adminAccount' });
    const memberToken = signToken({ typ: 'session', sub: 'acc-hassan', u: 'hassan', role: 'user', src: 'userAccount' });
    const call = (method: string, body: any, token?: string) =>
      fetch(`${baseUrl}/api/admin/entitlements/review`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const before = await log.list(400);
    const target = before.find((row) => row.action.startsWith('entitlement.'))!;
    check('there is a package line to remove', Boolean(target), String(target?.action));

    const anon = await call('DELETE', { id: target.id });
    check('removing a line needs a session', anon.status === 401, String(anon.status));

    const member = await call('DELETE', { id: target.id }, memberToken);
    check('a member cannot remove a line', member.status === 403, String(member.status));

    const security = await call('DELETE', { id: 'log_security_1' }, adminToken);
    check('a sign-in line is refused', security.status === 403, String(security.status));
    check('and it is still there', (await log.list(400)).some((row) => row.id === 'log_security_1'));

    const unknown = await call('DELETE', { id: 'log_does_not_exist' }, adminToken);
    check('an unknown id is a 404', unknown.status === 404, String(unknown.status));

    const noId = await call('DELETE', {}, adminToken);
    check('no id is a 400', noId.status === 400, String(noId.status));

    const removed = await call('DELETE', { id: target.id }, adminToken);
    const removedBody: any = await removed.json().catch(() => null);
    check('an admin removes the package line', removed.status === 200 && removedBody?.removed === target.id, String(removed.status));
    const after = await log.list(400);
    check('the line is gone', !after.some((row) => row.id === target.id));
    check('the removal is written to the trail', after.some((row) => row.action === 'entitlements.audit-line-removed' && row.username === 'ebrahim'));

    const still = await call('GET', undefined, adminToken);
    const stillBody: any = await still.json().catch(() => null);
    check('the review no longer lists it', Array.isArray(stillBody?.log) && !stillBody.log.some((row: any) => row.id === target.id));

    server.close();
  }

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
