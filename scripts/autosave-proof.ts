/**
 * Proof for the set-log autosave queue (src/lib/setSaveQueue.ts).
 *
 * Run: npx tsx scripts/autosave-proof.ts
 *
 * It covers the cases that would cost a member a logged set: typing in both
 * fields of a set, a write that fails, and edits made while a write is in flight.
 */
import { SetSaveQueue } from '../src/lib/setSaveQueue';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

type Draft = { weight: string; reps: string };

function makeQueue(options: { fail?: (attempt: number) => boolean } = {}) {
  const drafts: Record<string, Draft> = { 'plan__w1__ex': { weight: '', reps: '' } };
  const writes: Draft[] = [];
  let attempt = 0;
  const queue = new SetSaveQueue({
    delayMs: 60,
    savedLingerMs: 20,
    commit: async (key) => {
      attempt += 1;
      if (options.fail?.(attempt)) throw new Error('network');
      // The payload is read at write time, like the component does.
      writes.push({ ...drafts[key] });
    },
  });
  return { queue, drafts, writes, key: 'plan__w1__ex' };
}

async function main() {
  console.log('1. both fields of a set leave together, one write');
  {
    const { queue, drafts, writes, key } = makeQueue();
    drafts[key].weight = '6';
    queue.markDirty(key);
    drafts[key].weight = '60';
    queue.markDirty(key);
    drafts[key].reps = '1';
    queue.markDirty(key);
    drafts[key].reps = '10';
    queue.markDirty(key);
    check('nothing written while typing', writes.length === 0);
    await sleep(140);
    check('exactly one write after the pause', writes.length === 1, `got ${writes.length}`);
    check('the write carries both fields', writes[0]?.weight === '60' && writes[0]?.reps === '10', JSON.stringify(writes[0]));
    queue.dispose();
  }

  console.log('2. leaving the exercise writes immediately');
  {
    const { queue, drafts, writes, key } = makeQueue();
    drafts[key].weight = '80';
    queue.markDirty(key);
    await queue.flush(key);
    check('one write on flush', writes.length === 1);
    check('flush carries the value', writes[0]?.weight === '80');
    await queue.flush(key);
    check('flushing again writes nothing', writes.length === 1, `got ${writes.length}`);
    queue.dispose();
  }

  console.log('3. an edit during an in-flight write is not lost, and order is kept');
  {
    const { queue, drafts, writes, key } = makeQueue();
    drafts[key].weight = '100';
    queue.markDirty(key);
    const first = queue.flush(key);
    drafts[key].reps = '5';
    queue.markDirty(key);
    await first;
    await sleep(140);
    check('two writes', writes.length === 2, `got ${writes.length}`);
    check('the last write has both values', writes[1]?.weight === '100' && writes[1]?.reps === '5', JSON.stringify(writes[1]));
    queue.dispose();
  }

  console.log('4. a failed write stays pending and is retried');
  {
    const { queue, drafts, writes, key } = makeQueue({ fail: (n) => n === 1 });
    drafts[key].weight = '70';
    queue.markDirty(key);
    await queue.flush(key);
    check('the failed key is still pending', queue.isPending(key));
    check('its state is error', queue.state(key) === 'error', queue.state(key));
    await queue.flush(key);
    check('the retry wrote the value', writes.length === 1 && writes[0]?.weight === '70', JSON.stringify(writes));
    check('the retry cleared the error', queue.state(key) === 'saved', queue.state(key));
    queue.dispose();
  }

  console.log('5. nothing pending means nothing written');
  {
    const { queue, writes, key } = makeQueue();
    await queue.flush(key);
    await queue.flushAll();
    check('no write for an untouched exercise', writes.length === 0);
    queue.dispose();
  }

  console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

void main();
