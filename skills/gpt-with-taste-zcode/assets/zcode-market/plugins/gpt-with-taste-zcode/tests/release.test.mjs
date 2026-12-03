import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportRelease, repositoryRoot, verifyRelease } from '../../../scripts/release.mjs';

async function fixture(t) {
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'taste-release-test-')));
  t.after(() => rm(temp, { recursive: true, force: true }));
  return { temp, output: join(temp, 'release with spaces') };
}

test('release audit exposes only the public market and approved source files', async () => {
  const report = await verifyRelease();
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal(report.market, 'taste-zcode');
  assert.ok(report.files.includes('.claude-plugin/marketplace.json'));
  assert.ok(!report.files.includes('plugins/marketplace.json'));
  assert.ok(!report.files.some(path => path.startsWith('.zcode/')));
  assert.equal(report.published, false);
});

test('clean export keeps complete upstream bytes and excludes unrelated local data', async t => {
  const f = await fixture(t);
  const report = await exportRelease({ output: f.output });
  const source = JSON.parse(await readFile(join(repositoryRoot, 'plugins/gpt-with-taste-zcode/upstream/source.json'), 'utf8'));
  for (const path of source.files) {
    const relative = `plugins/gpt-with-taste-zcode/upstream/${path}`;
    assert.ok((await readFile(join(repositoryRoot, relative))).equals(await readFile(join(f.output, relative))));
  }
  await mkdir(join(f.output, '.zcode'), { recursive: true });
  await writeFile(join(f.output, '.zcode', 'private.json'), '{}');
  const publicReport = await verifyRelease(f.output);
  assert.equal(publicReport.ok, true);
  assert.ok(!publicReport.files.includes('.zcode/private.json'));
  assert.equal(report.published, false);
});

test('publication audit reports personal paths without echoing their contents', async t => {
  const f = await fixture(t);
  await exportRelease({ output: f.output });
  const personal = '/' + ['Users', 'example-person', 'node'].join('/');
  await writeFile(join(f.output, 'README.md'), personal);
  const report = await verifyRelease(f.output);
  assert.equal(report.ok, false);
  assert.ok(report.failures.some(error => error.kind === 'personal_home_path'));
  assert.ok(!JSON.stringify(report).includes(personal));
});

test('publication audit rejects credential-looking material and unexpected private files', async t => {
  const f = await fixture(t);
  await exportRelease({ output: f.output });
  const credential = 'gh' + 'p_' + 'x'.repeat(40);
  await writeFile(join(f.output, 'README.md'), credential);
  let report = await verifyRelease(f.output);
  assert.ok(report.failures.some(error => error.kind === 'github_credential'));
  await writeFile(join(f.output, 'plugins/gpt-with-taste-zcode/scripts', 'private.jsonl'), '{}');
  await assert.rejects(verifyRelease(f.output), /Unexpected file/u);
});

test('export refuses an existing destination instead of overwriting it', async t => {
  const f = await fixture(t);
  await mkdir(f.output);
  await writeFile(join(f.output, 'keep.txt'), 'keep');
  await assert.rejects(exportRelease({ output: f.output }), { code: 'EEXIST' });
  assert.equal(await readFile(join(f.output, 'keep.txt'), 'utf8'), 'keep');
});

test('exported package doctor runs without any user installation or Main', async t => {
  const f = await fixture(t);
  await exportRelease({ output: f.output });
  const child = spawn(process.execPath, [join(f.output, 'plugins/gpt-with-taste-zcode/scripts/doctor.mjs'), '--package-only'], {
    cwd: f.output, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let text = '';
  let errors = '';
  child.stdout.on('data', chunk => { text += chunk; });
  child.stderr.on('data', chunk => { errors += chunk; });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  assert.equal(code, 0, errors);
  const report = JSON.parse(text);
  assert.equal(report.ok, true);
  assert.equal(report.scope, 'package_only');
  assert.equal(report.observations.status, 'not_checked');
});
