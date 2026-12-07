// The HTML shell is served by /api/seo?action=html so the SEO values can be
// injected per request. Keep a copy the function can bundle, and take the plain
// index.html out of the static output so `/` cannot bypass the injection.
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve('dist');
const source = path.join(dist, 'index.html');
const shell = path.join(dist, 'app-shell.html');

if (!fs.existsSync(source)) {
  console.error('prepare-shell: dist/index.html is missing');
  process.exit(1);
}
fs.copyFileSync(source, shell);
fs.unlinkSync(source);
console.log('prepare-shell: wrote dist/app-shell.html and removed dist/index.html');
