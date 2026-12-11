// Build first. Run this from the repository root under the deployment's Node 22.
// Leave the old seed JSON external so bundling cannot hide an unsafe ESM import.
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

assert.equal(Number(process.versions.node.split('.')[0]), 22, 'This check targets Node 22');
const root = process.cwd();
const fixture = await mkdtemp(path.join(os.tmpdir(), 'gym-qa-runtime-'));
try {
  await mkdir(path.join(fixture, 'dist'));
  await copyFile('dist/app-shell.html', path.join(fixture, 'dist/app-shell.html'));
  await symlink(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'dir');
  // Keep the old import resolvable, so a regression fails for the missing import
  // attribute under Node, rather than only because the test moved the entry.
  const seed = await readFile('server/testCaseSeeds.json', 'utf8').catch(async error => {
    if (error.code !== 'ENOENT') throw error;
    return (await readFile('server/testCaseSeeds.ts', 'utf8')).replace(/^export default /, '').trim().replace(/;$/, '');
  });
  await writeFile(path.join(fixture, 'testCaseSeeds.json'), seed);
  await build({
    entryPoints: ['api/seo.ts'], bundle: true, platform: 'node', target: 'node22',
    format: 'esm', packages: 'external', external: ['./testCaseSeeds.json'],
    outfile: path.join(fixture, 'seo.mjs'),
  });
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    globalThis.fetch = async () => { throw Error('External fetch disabled for offline QA'); };
    const { default: handler } = await import('./seo.mjs');
    const res = { headers: {}, setHeader(name,value){ this.headers[name]=value; },
      status(value){ this.code=value; return this; }, send(body){ this.body=body; } };
    await handler({ method:'GET', query:{action:'html'}, headers:{} },res);
    assert.equal(res.code,200);
    assert.match(res.headers['Content-Type'], /^text\\/html/);
    assert.match(res.body, /<title>Gym Workout/);
    assert.match(res.body, /\\/assets\\/index-[a-zA-Z0-9_-]+\\.js/);
    console.log('Node 22 ESM loaded the packaged homepage entry and served a 200 HTML shell with a JS entry.');
  `], { cwd: fixture, env: { PATH: process.env.PATH }, stdio: 'inherit' });
  assert.equal(run.status, 0, 'Packaged homepage failed under plain Node');
} finally {
  await rm(fixture, { recursive: true, force: true });
}
