/**
 * One debounced, serialized save per exercise.
 *
 * Why this exists: a set has two fields (weight and reps) that belong to the same
 * stored row. Writing on every keystroke meant one write per character, and a
 * write that carried only the field being typed in. This queue keeps the write
 * until the typing pauses, and always hands `commit` the latest draft, so both
 * fields go out together.
 *
 * Guarantees it makes, in order of how much they matter:
 *  - A value that was typed is never dropped. Edits made while a write is in
 *    flight are queued and written after it, and a failed write stays pending.
 *  - Writes for the same key never overlap and never land out of order.
 *  - Nothing is written when nothing changed.
 *
 * The queue is plain TypeScript with no React in it, so it can be tested on its
 * own (see scripts/autosave-proof.ts).
 */

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface SetSaveQueueOptions {
  /** Quiet period after the last edit before the write starts. */
  delayMs: number;
  /** How long "saved" stays visible before the key goes quiet. */
  savedLingerMs?: number;
  /** Writes the latest value for a key. Rejecting leaves the key pending. */
  commit: (key: string) => Promise<void>;
  onStateChange?: (key: string, state: SaveState) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class SetSaveQueue {
  private readonly delayMs: number;
  private readonly savedLingerMs: number;
  private readonly commit: (key: string) => Promise<void>;
  private readonly onStateChange?: (key: string, state: SaveState) => void;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  private timers = new Map<string, unknown>();
  private lingerTimers = new Map<string, unknown>();
  private pending = new Set<string>();
  private chains = new Map<string, Promise<void>>();
  private states = new Map<string, SaveState>();
  private disposed = false;

  /** Counts writes that actually reached `commit`; used by the proof script. */
  writeCount = 0;

  constructor(options: SetSaveQueueOptions) {
    this.delayMs = options.delayMs;
    this.savedLingerMs = options.savedLingerMs ?? 1800;
    this.commit = options.commit;
    this.onStateChange = options.onStateChange;
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  state(key: string): SaveState {
    return this.states.get(key) ?? 'idle';
  }

  isPending(key: string): boolean {
    return this.pending.has(key) || this.timers.has(key);
  }

  pendingKeys(): string[] {
    const keys = new Set<string>([...this.pending, ...this.timers.keys()]);
    return [...keys];
  }

  private setState(key: string, state: SaveState) {
    if (this.states.get(key) === state) return;
    this.states.set(key, state);
    this.onStateChange?.(key, state);
  }

  private armTimer(key: string) {
    const existing = this.timers.get(key);
    if (existing !== undefined) this.clearTimer(existing);
    const handle = this.setTimer(() => {
      this.timers.delete(key);
      void this.flush(key);
    }, this.delayMs);
    this.timers.set(key, handle);
  }

  /** A field changed: hold the write until typing pauses. */
  markDirty(key: string) {
    if (this.disposed) return;
    this.pending.add(key);
    this.setState(key, 'dirty');
    this.armTimer(key);
  }

  /** Write now (blur, leaving the exercise, a tab change, the Save button). */
  flush(key: string): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const timer = this.timers.get(key);
    if (timer !== undefined) {
      this.clearTimer(timer);
      this.timers.delete(key);
    }
    if (!this.pending.has(key)) return this.chains.get(key) ?? Promise.resolve();
    this.pending.delete(key);

    const run = async () => {
      this.setState(key, 'saving');
      this.writeCount += 1;
      try {
        await this.commit(key);
      } catch {
        // Keep the value pending so the next flush (or the retry button) tries again.
        this.pending.add(key);
        this.setState(key, 'error');
        return;
      }
      if (this.pending.has(key)) {
        // More typing arrived while the write was in flight; stay dirty.
        this.setState(key, 'dirty');
        return;
      }
      this.setState(key, 'saved');
      const linger = this.lingerTimers.get(key);
      if (linger !== undefined) this.clearTimer(linger);
      this.lingerTimers.set(
        key,
        this.setTimer(() => {
          this.lingerTimers.delete(key);
          if (this.state(key) === 'saved') this.setState(key, 'idle');
        }, this.savedLingerMs),
      );
    };

    const previous = this.chains.get(key) ?? Promise.resolve();
    const next = previous.then(run, run);
    this.chains.set(
      key,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  /** Write every pending key (leaving a tab, leaving a week, closing the app). */
  async flushAll(): Promise<void> {
    const keys = this.pendingKeys();
    await Promise.all(keys.map((key) => this.flush(key)));
  }

  /** Drop a key without writing it (the exercise was deleted, the plan replaced). */
  cancel(key: string) {
    const timer = this.timers.get(key);
    if (timer !== undefined) {
      this.clearTimer(timer);
      this.timers.delete(key);
    }
    this.pending.delete(key);
    this.states.delete(key);
  }

  dispose() {
    this.disposed = true;
    this.timers.forEach((handle) => this.clearTimer(handle));
    this.lingerTimers.forEach((handle) => this.clearTimer(handle));
    this.timers.clear();
    this.lingerTimers.clear();
    this.pending.clear();
  }
}
