/**
 * Browser-side entitlement states, driven without a browser.
 *
 * The member shell keeps the last server answer in localStorage and asks again on
 * every load. This script exercises that path directly against
 * `src/lib/entitlementsClient.ts` with a stubbed `fetch` and a stubbed
 * `localStorage`, so the "member moves package mid-session" case is verified rather
 * than assumed. Nothing here talks to a real server.
 *
 * Run with: npx tsx scripts/entitlements-client-states.ts
 */

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string) {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// ------------------------------------------------------------- stubs ---
const memory = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memory.has(k) ? memory.get(k)! : null),
  setItem: (k: string, v: string) => void memory.set(k, String(v)),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
};

const THEMES = ['volt', 'calm', 'scoreboard', 'poster', 'current'];

function cappedAnswer() {
  return {
    success: true,
    username: 'mariem',
    usage: { usedToday: 0, remaining: 1, day: '2026-12-13' },
    entitlements: {
      packageId: 'starter',
      packageNameEn: 'Starter',
      packageNameAr: 'ستارتر',
      isLegacyDefault: false,
      version: 3,
      anatomy: { enabled: true, maxRegions: 2, source: 'package' },
      reference: { enabled: false, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null, source: 'package' },
      charts: { allowed: ['volume'], max: null, enabled: true, source: 'package' },
      themes: { allowed: ['volt', 'calm'], max: null, choiceOpen: true, source: 'package' },
      bot: {
        enabled: true,
        commands: ['workout'],
        dailyMessages: 2,
        dataScope: 'summary',
        memberSend: { enabled: true, perDay: 1 },
        notifications: { water: false, workout: false },
        source: 'package',
      },
      globalDisabled: [],
    },
  };
}

function legacyAnswer() {
  return {
    success: true,
    username: 'mariem',
    usage: { usedToday: 0, remaining: null, day: '2026-12-13' },
    entitlements: {
      packageId: 'legacy_full',
      packageNameEn: 'Full access (legacy)',
      packageNameAr: 'وصول كامل (الوضع الحالي)',
      isLegacyDefault: true,
      version: 3,
      anatomy: { enabled: true, maxRegions: null, source: 'default' },
      reference: { enabled: true, maxRegions: null, maxExercisesPerMuscle: null, maxVideosPerExercise: null, source: 'default' },
      charts: { allowed: ['volume', 'topSet'], max: null, enabled: true, source: 'default' },
      themes: { allowed: [...THEMES], max: null, choiceOpen: true, source: 'default' },
      bot: {
        enabled: true,
        commands: ['workout', 'progress', 'pdf', 'excel', 'water'],
        dailyMessages: null,
        dataScope: 'full',
        memberSend: { enabled: true, perDay: null },
        notifications: { water: true, workout: true },
        source: 'default',
      },
      globalDisabled: [],
    },
  };
}

type Mode = 'capped' | 'legacy' | 'offline';
let mode: Mode = 'capped';

(globalThis as any).fetch = async (url: string) => {
  if (mode === 'offline') throw new Error('offline');
  const body = mode === 'capped' ? cappedAnswer() : legacyAnswer();
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as any;
};

async function main() {
  const client = await import('../src/lib/entitlementsClient.js');

  console.log('\n1. A member on a capped package');
  {
    mode = 'capped';
    const first = await client.fetchMyEntitlements('mariem');
    check('the answer comes from the server', first.source === 'server');
    check('only the open chart is offered', first.entitlements.charts.allowed.join(',') === 'volume');
    check('only the allowed themes are offered', first.entitlements.themes.allowed.join(',') === 'volt,calm');
    check('the body map is open with its cap', first.entitlements.anatomy.enabled === true && first.entitlements.anatomy.maxRegions === 2);
    check('the reference is closed', first.entitlements.reference.enabled === false);
    check('the answer was cached for the next load', memory.size === 1);
  }

  console.log('\n2. The same member is moved to legacy_full mid-session');
  {
    mode = 'legacy';
    const second = await client.fetchMyEntitlements('mariem');
    check('the wider answer replaces the cached one', second.source === 'server' && second.entitlements.packageId === 'legacy_full');
    check('every chart is back', second.entitlements.charts.allowed.join(',') === 'volume,topSet');
    check('every theme is back', second.entitlements.themes.allowed.length === THEMES.length);
    check('the body map is uncapped', second.entitlements.anatomy.maxRegions === null);
    check('the reference is open and uncapped', second.entitlements.reference.enabled === true && second.entitlements.reference.maxVideosPerExercise === null);
    check('the cache now holds the wider answer', client.readCachedEntitlements('mariem')?.packageId === 'legacy_full');
    check('nothing was spent to see the wider set', second.usage?.usedToday === 0);
  }

  console.log('\n3. The server cannot be reached on the next load');
  {
    mode = 'offline';
    const third = await client.fetchMyEntitlements('mariem');
    check('the last known answer is used', third.source === 'cache');
    check('and it is the wider one, not the old capped one', third.entitlements.packageId === 'legacy_full');
  }

  console.log('\n4. A device with no cache and no server');
  {
    memory.clear();
    mode = 'offline';
    const fourth = await client.fetchMyEntitlements('someone_new');
    check('the fallback is the legacy full package', fourth.source === 'fallback' && fourth.entitlements.packageId === 'legacy_full');
    check('which opens every chart and theme', fourth.entitlements.charts.allowed.length === 2 && fourth.entitlements.themes.allowed.length === THEMES.length);
    check('and opens the body map and the reference', fourth.entitlements.anatomy.enabled === true && fourth.entitlements.reference.enabled === true);
  }

  console.log('\n5. Coming back to the tab re-asks, without polling');
  {
    const client2 = await import('../src/lib/entitlementsClient.js');
    const winListeners: Record<string, (() => void)[]> = {};
    const docListeners: Record<string, (() => void)[]> = {};
    const target = (store: Record<string, (() => void)[]>) => ({
      addEventListener: (type: string, fn: () => void) => {
        (store[type] = store[type] || []).push(fn);
      },
      removeEventListener: (type: string, fn: () => void) => {
        store[type] = (store[type] || []).filter((f) => f !== fn);
      },
    });
    const doc: any = { ...target(docListeners), visibilityState: 'visible' };
    let calls = 0;
    let clock = 100000;
    const uninstall = client2.installEntitlementRefresh(() => { calls += 1; }, {
      win: target(winListeners),
      doc,
      now: () => clock,
    });

    check('focus asks again', (winListeners['focus'] || []).length === 1);
    winListeners['focus'][0]();
    check('the first focus refreshes', calls === 1, String(calls));
    winListeners['focus'][0]();
    check('a quick second focus is collapsed', calls === 1, String(calls));
    clock += client2.ENTITLEMENT_REFRESH_FLOOR_MS + 1;
    winListeners['focus'][0]();
    check('after the floor it refreshes again', calls === 2, String(calls));

    doc.visibilityState = 'hidden';
    clock += client2.ENTITLEMENT_REFRESH_FLOOR_MS + 1;
    (docListeners['visibilitychange'] || []).forEach((f: any) => f());
    check('a hidden tab does not refresh', calls === 2, String(calls));
    doc.visibilityState = 'visible';
    (docListeners['visibilitychange'] || []).forEach((f: any) => f());
    check('becoming visible refreshes', calls === 3, String(calls));

    uninstall();
    check('uninstall removes both listeners', (winListeners['focus'] || []).length === 0 && (docListeners['visibilitychange'] || []).length === 0);
  }

  console.log(`\n${passed} checks passed, ${failures.length} failed`);
  if (failures.length) {
    failures.forEach((f) => console.log(`  FAILED: ${f}`));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
