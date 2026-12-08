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
import config from '../../firebase-applet-config.json';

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
