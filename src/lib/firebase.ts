import { initializeApp } from 'firebase/app';
import {
  initializeFirestore,
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  setLogLevel,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getAuth, signInWithCustomToken, signOut } from 'firebase/auth';
import committedConfigJson from '../../firebase-applet-config.json';

/**
 * Build-time Firebase config.
 *
 * A Vercel preview deployment must never point the browser at the production
 * project, so a preview only uses an explicit override and otherwise falls back
 * to a placeholder project that cannot reach any real data. Production keeps
 * using the committed config exactly as before.
 */
const committedConfig = committedConfigJson as Record<string, any>;
const PRODUCTION_PROJECT_ID = 'gym-workout-d621e';
// PREVIEW-ONLY BRANCH: hard lock, compiled in. No build-time or runtime variable
// can point this build at a real project. Do not merge this commit to main.
const PREVIEW_HARD_LOCK = true;
type EnvBag = { env: Record<string, string | undefined> };
// These are read as full `import.meta.env.X` expressions on purpose: Vite and
// esbuild replace exactly those, so a preview build gets the real value.
const buildEnvName = String((import.meta as unknown as EnvBag).env.VITE_VERCEL_ENV || '').trim();
const overrideJson = String((import.meta as unknown as EnvBag).env.VITE_FIREBASE_CONFIG_JSON || '');

const PLACEHOLDER_CONFIG: Record<string, any> = {
  ...committedConfig,
  projectId: 'gym-workout-preview-locked',
  authDomain: 'gym-workout-preview-locked.firebaseapp.com',
  storageBucket: 'gym-workout-preview-locked.firebasestorage.app',
  apiKey: 'preview-locked-no-data-access',
  appId: 'preview-locked-no-data-access',
  messagingSenderId: '0',
  measurementId: '',
};

function resolveFirebaseConfig(): Record<string, any> {
  if (PREVIEW_HARD_LOCK) return PLACEHOLDER_CONFIG;
  if (overrideJson.trim()) {
    try {
      const parsed = JSON.parse(overrideJson);
      if (parsed && typeof parsed === 'object' && parsed.projectId) {
        // An inherited Preview variable must not hand a preview the live project.
        if (buildEnvName === 'preview' && parsed.projectId === PRODUCTION_PROJECT_ID) {
          console.error('[firebase] preview build was given the production project id; using the locked placeholder');
          return PLACEHOLDER_CONFIG;
        }
        return parsed;
      }
      console.error('[firebase] VITE_FIREBASE_CONFIG_JSON is missing projectId; ignoring it');
    } catch {
      console.error('[firebase] VITE_FIREBASE_CONFIG_JSON is not valid JSON; ignoring it');
    }
  }
  if (buildEnvName === 'preview') return PLACEHOLDER_CONFIG;
  return committedConfig;
}

const config = resolveFirebaseConfig();

// Suppress internal WebChannel transport-cycling warnings (e.g. transient RPC 'Listen' stream warnings during socket cycling)
// while ensuring actual operational errors are preserved.
if (typeof window !== 'undefined') {
  const isWebChannelTransportLog = (arg: unknown) => {
    if (typeof arg === 'string') {
      return (
        arg.includes('WebChannelConnection') ||
        (arg.includes("RPC 'Listen'") && arg.includes('transport errored'))
      );
    }
    return false;
  };

  const originalWarn = console.warn;
  console.warn = (...args: any[]) => {
    if (args.some(isWebChannelTransportLog)) return;
    originalWarn.apply(console, args);
  };

  const originalError = console.error;
  console.error = (...args: any[]) => {
    if (args.some(isWebChannelTransportLog)) return;
    originalError.apply(console, args);
  };
}

setLogLevel('error');

const firebaseConfig = {
  apiKey: config.apiKey,
  authDomain: config.authDomain,
  projectId: config.projectId,
  storageBucket: config.storageBucket,
  messagingSenderId: config.messagingSenderId,
  appId: config.appId
};

const app = initializeApp(firebaseConfig);

// Firebase Auth: the server returns a custom token at login. Once the Phase 2 Firestore
// rules are published, Firestore only answers signed-in users.
export const firebaseAuth = getAuth(app);

export async function signInFirebase(customToken?: string | null): Promise<boolean> {
  if (!customToken) return false;
  try {
    await signInWithCustomToken(firebaseAuth, customToken);
    return true;
  } catch (err) {
    console.warn('Firebase sign-in failed (Firestore stays in its current access mode):', err);
    return false;
  }
}

export async function signOutFirebase(): Promise<void> {
  try {
    await signOut(firebaseAuth);
  } catch {
    // ignore
  }
}

// Initialize Firebase Storage
export const firebaseStorage = getStorage(app);

// Initialize Firestore with long-polling and a 15-second timeout window.
// This prevents intermediate proxies/sandboxes from abruptly severing the hanging GET connection,
// completely eliminating WebChannel "RPC 'Listen' stream transport errored" warnings.
// Local Firestore emulator support (development and automated tests only). Set
// FIRESTORE_EMULATOR_HOST (or VITE_FIRESTORE_EMULATOR=host:port) and every read and write
// goes to the emulator on this machine instead of the real project.
const emulatorHost =
  (typeof process !== 'undefined' && process.env?.FIRESTORE_EMULATOR_HOST) ||
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_FIRESTORE_EMULATOR ||
  '';

export const db = initializeFirestore(app, {
  // IndexedDB persistence: a set logged in a basement with no signal is written to the
  // device first and synced when the connection comes back, instead of failing and being
  // dropped. Multiple tabs share one cache so they cannot fight over the lease.
  // Node (tests) has no IndexedDB, so the cache is only configured in a browser.
  ...(typeof window !== 'undefined'
    ? { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }
    : {}),
  experimentalForceLongPolling: true,
  experimentalLongPollingOptions: {
    timeoutSeconds: 15
  }
}, (config as { firestoreDatabaseId?: string }).firestoreDatabaseId || '(default)');

if (emulatorHost) {
  const [host, port] = emulatorHost.split(':');
  connectFirestoreEmulator(db, host || '127.0.0.1', Number(port) || 8080);
  console.log(`Firestore emulator in use at ${host}:${port || 8080}`);
}

// Expose connection status globally so the app UI can display helpful troubleshooting if needed
export let isFirestoreOnline = true;

async function testConnection() {
  try {
    // Attempt a quick metadata fetch from an allowed document to verify server reachability
    await getDocFromServer(doc(db, 'adminSettings', 'connectivity_ping'));
    isFirestoreOnline = true;
    console.log("Firestore backend reached successfully.");
  } catch (error) {
    if (error instanceof Error && (error.message.includes('offline') || error.message.includes('reach') || error.message.includes('respond'))) {
      isFirestoreOnline = false;
      console.warn("Please check your Firebase configuration or network access. Firestore is operating in offline mode.");
    }
  }
}

if (!emulatorHost) testConnection();
