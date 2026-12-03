import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { applyMain, assertMainUnchanged, inspectMain, snapshotMain } from '../scripts/main-rules.mjs';
import { pluginRoot } from '../scripts/runtime.mjs';

const raw = await readFile(join(pluginRoot, 'upstream', 'dist', 'codex', 'main.md'));
const script = join(pluginRoot, 'scripts', 'main-rules.mjs');

async function fixture(t, bytes) {
  const directory = await mkdtemp(join(tmpdir(), 'taste main tests '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'rules with spaces', 'AGENTS.md');
  if (bytes !== undefined) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  return { directory, file };
}

async function missing(file) {
  await assert.rejects(lstat(file), { code: 'ENOENT' });
}

test('missing rules are absent; inspection and default plans never create directories', async t => {
  const { file } = await fixture(t);
  const report = await inspectMain({ file });
  assert.equal(report.status, 'absent');
  assert.equal(report.installed, false);
  assert.equal(typeof report.version, 'string');
  assert.equal(typeof report.commit, 'string');
  assert.equal((await applyMain({ file })).reason, 'main_apply_required');
  assert.equal((await applyMain({ file, action: 'remove' })).changed, false);
  await missing(dirname(file));
});

test('first creation writes the complete pinned bytes and uses private default permissions', async t => {
  const { file } = await fixture(t);
  const result = await applyMain({ file, apply: true });
  assert.equal(result.status, 'managed');
  assert.equal(result.applied, true);
  assert.equal(result.backup, undefined);
  const bytes = await readFile(file);
  const begin = bytes.indexOf(Buffer.from('-->\n')) + 4;
  assert.deepEqual(bytes.subarray(begin, begin + raw.length), raw);
  if (process.platform !== 'win32') assert.equal((await lstat(file)).mode & 0o777, 0o600);
  assert.equal((await inspectMain({ file })).status, 'managed');
});

test('existing bytes and permissions are preserved in the file and its backup', async t => {
  const prefix = Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0xff]);
  const { file } = await fixture(t, prefix);
  await chmod(file, 0o640);
  const originalMode = (await lstat(file)).mode & 0o777;
  const result = await applyMain({ file, apply: true });
  assert.deepEqual(await readFile(result.backup), prefix);
  assert.deepEqual((await readFile(file)).subarray(0, prefix.length), prefix);
  assert.equal((await lstat(file)).mode & 0o777, originalMode);
  assert.equal((await lstat(result.backup)).mode & 0o777, originalMode);
});

test('managed install is idempotent and creates no further backup', async t => {
  const { file } = await fixture(t, 'personal');
  await applyMain({ file, apply: true });
  const before = await readFile(file);
  const files = await readdir(dirname(file));
  assert.equal((await applyMain({ file, apply: true })).changed, false);
  assert.deepEqual(await readFile(file), before);
  assert.deepEqual(await readdir(dirname(file)), files);
});

test('one full legacy Main with later user content is recognized without wrapping or deletion', async t => {
  const bytes = Buffer.concat([Buffer.from('prefix\r\n'), raw, Buffer.from('\n# Later rules\nKeep these.\n')]);
  const { file } = await fixture(t, bytes);
  assert.equal((await inspectMain({ file })).status, 'legacy');
  assert.equal((await applyMain({ file, apply: true })).changed, false);
  assert.equal((await applyMain({ file, action: 'remove', apply: true })).reason,
    'main_legacy_manual_removal');
  assert.deepEqual(await readFile(file), bytes);
  assert.deepEqual(await readdir(dirname(file)), ['AGENTS.md']);
});

test('duplicate legacy bodies and incomplete Main are conflicts', async t => {
  for (const bytes of [Buffer.concat([raw, raw]), Buffer.from('# GPT with Taste — Main\nOld text')]) {
    const { file } = await fixture(t, bytes);
    assert.equal((await inspectMain({ file })).status, 'conflict');
    assert.equal((await applyMain({ file, apply: true })).changed, false);
    assert.deepEqual(await readFile(file), bytes);
  }
});

test('half markers, unknown wrappers, and duplicate blocks are conflicts', async t => {
  const { file } = await fixture(t);
  await applyMain({ file, apply: true });
  const block = await readFile(file);
  const candidates = [
    Buffer.concat([block, block]),
    Buffer.concat([raw, Buffer.from('\n<!-- taste-zcode:main:begin')]),
    Buffer.from('<!-- taste-zcode:main:end v1 -->'),
    Buffer.from(block.toString().replace('version=', 'old-version=')),
  ];
  for (const bytes of candidates) {
    await writeFile(file, bytes);
    const result = await inspectMain({ file });
    assert.equal(result.status, 'conflict');
    assert.equal((await applyMain({ file, action: 'remove', apply: true })).changed, false);
    assert.deepEqual(await readFile(file), bytes);
  }
});

test('edited managed body cannot be overwritten or removed and status never returns its content', async t => {
  const { file } = await fixture(t, 'PRIVATE_PERSONAL_RULE');
  await applyMain({ file, apply: true });
  const edited = Buffer.from((await readFile(file, 'utf8')).replace('Own the result', 'SECRET_EDIT'));
  await writeFile(file, edited);
  const result = await inspectMain({ file });
  assert.equal(result.status, 'conflict');
  assert.ok(!JSON.stringify(result).includes('SECRET_EDIT'));
  assert.ok(!JSON.stringify(result).includes('PRIVATE_PERSONAL_RULE'));
  for (const action of ['install', 'remove']) {
    assert.equal((await applyMain({ file, action, apply: true })).changed, false);
  }
  assert.deepEqual(await readFile(file), edited);
});

test('remove requires apply and precisely restores original bytes while retaining later content', async t => {
  const prefix = Buffer.from('original\r\nno trailing newline');
  const suffix = Buffer.from('\n\n# Later user rules\r\nKeep exactly.\r\n');
  const { file } = await fixture(t, prefix);
  await applyMain({ file, apply: true });
  const installed = await readFile(file);
  await writeFile(file, Buffer.concat([installed, suffix]));
  assert.equal((await applyMain({ file, action: 'remove' })).changed, false);
  const removed = await applyMain({ file, action: 'remove', apply: true });
  assert.equal(removed.status, 'absent');
  assert.deepEqual(await readFile(removed.backup), Buffer.concat([installed, suffix]));
  assert.deepEqual(await readFile(file), Buffer.concat([prefix, suffix]));
});

test('install/remove round trip restores even an empty original file', async t => {
  for (const original of [Buffer.alloc(0), Buffer.from('one\r\ntwo\0three')]) {
    const { file } = await fixture(t, original);
    await applyMain({ file, apply: true });
    await applyMain({ file, action: 'remove', apply: true });
    assert.deepEqual(await readFile(file), original);
  }
});

test('symbolic links, including dangling ones, are reported and never replaced', async t => {
  for (const dangling of [false, true]) {
    const { directory, file } = await fixture(t);
    await mkdir(dirname(file), { recursive: true });
    const target = join(directory, 'target.md');
    if (!dangling) await writeFile(target, 'target bytes');
    try {
      await symlink(target, file, 'file');
    } catch (error) {
      if (process.platform === 'win32' && ['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) {
        t.skip('Windows runner does not grant file-symlink privileges');
        return;
      }
      throw error;
    }
    assert.equal((await inspectMain({ file })).reason, 'main_symlink');
    assert.equal((await applyMain({ file, apply: true })).changed, false);
    assert.ok((await lstat(file)).isSymbolicLink());
    if (!dangling) assert.equal(await readFile(target, 'utf8'), 'target bytes');
  }
});

test('the publication guard deterministically rejects an externally changed snapshot', async t => {
  const { file } = await fixture(t, 'Original user rules.');
  const before = await snapshotMain(file);
  await writeFile(file, 'CONCURRENT_USER_EDIT');
  await assert.rejects(assertMainUnchanged(file, before), { message: 'main_changed' });
  assert.equal(await readFile(file, 'utf8'), 'CONCURRENT_USER_EDIT');
});

test('a cooperating writer lock prevents another installer from overwriting rules', async t => {
  const { file } = await fixture(t, 'Keep current rules.');
  await mkdir(`${file}.taste-main.lock`);
  await assert.rejects(applyMain({ file, apply: true }), { message: 'main_locked' });
  assert.equal(await readFile(file, 'utf8'), 'Keep current rules.');
});

test('CLI defaults to status, accepts paths with spaces and never writes without --apply', async t => {
  const { file } = await fixture(t);
  for (const args of [[], ['status'], ['install'], ['remove']]) {
    const child = spawnSync(process.execPath, [script, ...args, '--file', file], { encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(JSON.parse(child.stdout).status, 'absent');
    await missing(dirname(file));
  }
  const create = spawnSync(process.execPath, [script, 'install', '--apply', '--file', file], { encoding: 'utf8' });
  assert.equal(create.status, 0, create.stderr);
  const remove = spawnSync(process.execPath, [script, 'remove', '--file', file], { encoding: 'utf8' });
  assert.equal(remove.status, 0, remove.stderr);
  assert.equal(JSON.parse(remove.stdout).changed, false);
  assert.equal((await inspectMain({ file })).status, 'managed');
});

test('CLI failures and conflicts never expose user rules', async t => {
  const { file } = await fixture(t, '# GPT with Taste — Main\nPRIVATE_RULE_CONTENT');
  for (const command of ['status', 'invalid-command']) {
    const child = spawnSync(process.execPath, [script, command, '--file', file], { encoding: 'utf8' });
    assert.equal(child.status, 1);
    assert.ok(!child.stdout.includes('PRIVATE_RULE_CONTENT'));
    assert.ok(!child.stderr.includes('PRIVATE_RULE_CONTENT'));
  }
});
