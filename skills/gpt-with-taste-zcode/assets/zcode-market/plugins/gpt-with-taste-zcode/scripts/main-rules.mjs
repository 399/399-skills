import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginRoot } from './runtime.mjs';

const defaultFile = () => join(homedir(), '.zcode', 'AGENTS.md');
const marker = 'taste-zcode:main';

async function source(root) {
  try {
    const metadata = JSON.parse(await readFile(join(root, 'upstream', 'source.json'), 'utf8'));
    const raw = await readFile(join(root, 'upstream', 'dist', 'codex', 'main.md'));
    if (!raw.length || typeof metadata.version !== 'string' || typeof metadata.commit !== 'string' ||
        !/^[\w.-]+$/u.test(metadata.version) || !/^[a-f0-9]{40}$/u.test(metadata.commit)) {
      throw new Error();
    }
    const { version, commit } = metadata;
    const block = Buffer.concat([
      Buffer.from(`\n\n<!-- ${marker}:begin v1 version=${version} commit=${commit} -->\n`),
      raw,
      Buffer.from(`\n<!-- ${marker}:end v1 -->\n`),
    ]);
    return { raw, block, version, commit };
  } catch {
    throw new Error('main_source_invalid');
  }
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.mode === b.mode &&
    a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

export async function snapshotMain(file) {
  let handle;
  try {
    const before = await lstat(file, { bigint: true });
    if (before.isSymbolicLink()) return { error: 'main_symlink' };
    if (!before.isFile()) return { error: 'main_not_regular' };
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const bytes = await handle.readFile();
    const after = await handle.stat({ bigint: true });
    const current = await lstat(file, { bigint: true });
    if (!sameFile(before, after) || !sameFile(after, current)) {
      return { error: 'main_changed' };
    }
    return { bytes, stat: after };
  } catch (error) {
    if (error.code === 'ENOENT') return { bytes: null };
    return { error: 'main_read_failed' };
  } finally {
    await handle?.close();
  }
}

function occurrences(bytes, needle) {
  let count = 0;
  let at = 0;
  while ((at = bytes.indexOf(needle, at)) !== -1) {
    count++;
    at += needle.length;
  }
  return count;
}

function classify(state, asset, file) {
  const base = { installed: false, file, version: asset.version, commit: asset.commit };
  const conflict = reason => ({ ...base, status: 'conflict', reason });
  if (state.error) return conflict(state.error);
  if (state.bytes === null) return { ...base, status: 'absent' };
  const bytes = state.bytes;
  const markers = occurrences(bytes, Buffer.from(marker));
  const copies = occurrences(bytes, asset.raw);
  const headings = occurrences(bytes, Buffer.from('# GPT with Taste — Main'));
  if (markers) {
    if (markers !== 2 || copies !== 1 || headings !== 1 || bytes.indexOf(asset.block) === -1) {
      return conflict('main_managed_mismatch');
    }
    return { ...base, status: 'managed', installed: true };
  }
  if (copies === 1 && headings === 1) return { ...base, status: 'legacy', installed: true };
  if (copies || headings) return conflict('main_unmanaged_mismatch');
  return { ...base, status: 'absent' };
}

export async function inspectMain({ file = defaultFile(), root = pluginRoot } = {}) {
  const asset = await source(root);
  return classify(await snapshotMain(file), asset, file);
}

export async function assertMainUnchanged(file, original) {
  const current = await snapshotMain(file);
  if (current.error || (original.bytes === null ? current.bytes !== null :
    current.bytes === null || !sameFile(original.stat, current.stat) ||
      !original.bytes.equals(current.bytes))) throw new Error('main_changed');
}

async function writeExclusive(file, bytes, mode) {
  const handle = await open(file, 'wx', mode);
  try {
    await handle.writeFile(bytes);
    await handle.chmod(mode);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function applyMain({ action = 'install', apply = false,
  file = defaultFile(), root = pluginRoot } = {}) {
  if (!['install', 'remove'].includes(action)) throw new Error('main_action_invalid');
  const asset = await source(root);
  const original = await snapshotMain(file);
  const report = classify(original, asset, file);
  const result = { ...report, action, applied: false, changed: false };
  if (report.status === 'conflict') return result;
  if (action === 'install' && report.installed) return result;
  if (action === 'remove' && report.status !== 'managed') {
    return { ...result, reason: report.status === 'legacy' ? 'main_legacy_manual_removal' : 'main_not_installed' };
  }
  if (apply !== true) return { ...result, reason: 'main_apply_required' };

  const next = action === 'install'
    ? Buffer.concat([original.bytes ?? Buffer.alloc(0), asset.block])
    : (() => {
      const start = original.bytes.indexOf(asset.block);
      return Buffer.concat([original.bytes.subarray(0, start),
        original.bytes.subarray(start + asset.block.length)]);
    })();
  await mkdir(dirname(file), { recursive: true });
  const lock = `${file}.taste-main.lock`;
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch {
    throw new Error('main_locked');
  }
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  let backup;
  try {
    await assertMainUnchanged(file, original);
    const mode = original.stat ? Number(original.stat.mode & 0o7777n) : 0o600;
    if (original.bytes !== null) {
      backup = `${file}.taste-main.${randomUUID()}.bak`;
      await writeExclusive(backup, original.bytes, mode);
    }
    await writeExclusive(temporary, next, mode);
    await assertMainUnchanged(file, original);
    if (original.bytes === null) {
      // Linking publishes a complete file without replacing one created concurrently.
      await link(temporary, file);
    } else {
      // Recheck bytes and identity after backup/staging, immediately before atomic publication.
      await rename(temporary, file);
    }
    return { ...classify({ bytes: next }, asset, file), action,
      applied: true, changed: true, ...(backup ? { backup } : {}) };
  } catch (error) {
    const reason = ['main_changed', 'main_locked'].includes(error.message)
      ? error.message : 'main_write_failed';
    throw new Error(reason);
  } finally {
    await rm(temporary, { force: true });
    await rm(lock, { recursive: true, force: true });
  }
}

async function cli(args) {
  let command = 'status';
  let file;
  let apply = false;
  if (args[0] && !args[0].startsWith('--')) command = args.shift();
  if (!['status', 'install', 'remove'].includes(command)) throw new Error('main_arguments_invalid');
  while (args.length) {
    const arg = args.shift();
    if (arg === '--apply' && !apply) apply = true;
    else if (arg === '--file' && file === undefined && args[0] && !args[0].startsWith('--')) {
      file = args.shift();
    } else throw new Error('main_arguments_invalid');
  }
  const result = command === 'status' ? await inspectMain({ file })
    : await applyMain({ action: command, apply, file });
  process.stdout.write(JSON.stringify(result) + '\n');
  if (result.status === 'conflict') process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch(() => {
    process.stderr.write('[taste-zcode] main_command_failed\n');
    process.exitCode = 1;
  });
}
