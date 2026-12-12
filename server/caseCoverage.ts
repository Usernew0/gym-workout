/**
 * Coverage map for the 127 starter cases.
 *
 * Generated from the seed list: every case says how it can be exercised, so the
 * panel can show "not automated yet" honestly instead of implying a pass.
 *
 *   implemented    a reviewed check exists in server/caseRunner.ts
 *   server-later   automatable server-side, no check written yet
 *   browser-later  needs a headless browser against an isolated build
 *   needs-fixture  needs a named fixture (Telegram bot, Supabase project, copy target)
 *   needs-device   needs a physical phone
 *   human-review   judgement/ops review, not assertable
 */
export type CoverageTier = 'implemented' | 'server-later' | 'browser-later' | 'needs-fixture' | 'needs-device' | 'human-review';
export interface CoverageEntry { tier: CoverageTier; note: string }
export const CASE_COVERAGE: Record<string, CoverageEntry> = {
  "tc_001": {
    "tier": "server-later",
    "note": "Server-side; automatable with the same runner, not written yet."
  },
  "tc_002": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_003": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_004": {
    "tier": "needs-fixture",
    "note": "Needs a disposable Telegram bot."
  },
  "tc_005": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_006": {
    "tier": "server-later",
    "note": "Server-side; automatable with the same runner, not written yet."
  },
  "tc_007": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_008": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_009": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_010": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_011": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_012": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_013": {
    "tier": "needs-device",
    "note": "Needs a physical phone."
  },
  "tc_014": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_015": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_016": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_017": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_018": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_019": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_020": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_021": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_022": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_023": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_024": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_025": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_026": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_027": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_028": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_029": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_030": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_031": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_032": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_033": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_034": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_035": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_036": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_037": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_038": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_039": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser."
  },
  "tc_040": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser."
  },
  "tc_041": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_042": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_043": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_044": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_045": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_046": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_047": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_048": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_049": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_050": {
    "tier": "browser-later",
    "note": "The sign-in row is written by the browser after a successful sign-in (src/App.tsx logActivity), not by the server; it needs the browser flow. The endpoint it calls is covered by api.activity-log-attributes-author."
  },
  "tc_051": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_052": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_053": {
    "tier": "needs-fixture",
    "note": "Needs a disposable Telegram bot."
  },
  "tc_054": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_055": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_056": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_057": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_058": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_059": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_060": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_061": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_062": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_063": {
    "tier": "server-later",
    "note": "Server-side; automatable with the same runner, not written yet."
  },
  "tc_064": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_065": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_066": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_067": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_068": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_069": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_070": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_071": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_072": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_073": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_074": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_075": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_076": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_077": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_078": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_079": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_080": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_081": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_082": {
    "tier": "server-later",
    "note": "Needs a client SDK with a role token; automatable, not written yet."
  },
  "tc_083": {
    "tier": "needs-fixture",
    "note": "Needs a disposable Supabase project."
  },
  "tc_084": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_085": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_086": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_087": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_088": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_089": {
    "tier": "server-later",
    "note": "Server-side; automatable, not written yet."
  },
  "tc_090": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_091": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_092": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_093": {
    "tier": "server-later",
    "note": "Needs a client SDK with a role token; automatable, not written yet."
  },
  "tc_094": {
    "tier": "needs-fixture",
    "note": "Needs a disposable Supabase project."
  },
  "tc_095": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_096": {
    "tier": "server-later",
    "note": "Server-side; automatable with the same runner, not written yet."
  },
  "tc_097": {
    "tier": "needs-fixture",
    "note": "Needs a disposable Telegram bot."
  },
  "tc_098": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_099": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_100": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_101": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_102": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_103": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_104": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser."
  },
  "tc_105": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser."
  },
  "tc_106": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_107": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_108": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_109": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_110": {
    "tier": "server-later",
    "note": "Server-side; automatable with the same runner, not written yet."
  },
  "tc_111": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_112": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_113": {
    "tier": "implemented",
    "note": "Runs now and reports Blocked with the reason."
  },
  "tc_114": {
    "tier": "implemented",
    "note": "A reviewed check in server/caseRunner.ts executes this case."
  },
  "tc_115": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_116": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_117": {
    "tier": "human-review",
    "note": "Judgement and operational review; cannot be asserted by a test."
  },
  "tc_118": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_119": {
    "tier": "browser-later",
    "note": "Browser flow; needs a headless browser against an isolated build."
  },
  "tc_120": {
    "tier": "needs-device",
    "note": "Needs a physical phone."
  },
  "tc_121": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_122": {
    "tier": "needs-fixture",
    "note": "Needs a disposable Telegram bot."
  },
  "tc_123": {
    "tier": "server-later",
    "note": "Mostly server contracts; automatable, not written yet."
  },
  "tc_124": {
    "tier": "implemented",
    "note": "Runs now with a real assertion."
  },
  "tc_125": {
    "tier": "human-review",
    "note": "Judgement and operational review; cannot be asserted by a test."
  },
  "tc_126": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  },
  "tc_127": {
    "tier": "server-later",
    "note": "Server-side copy flow; needs a second disposable target."
  }
};
