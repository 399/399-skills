import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

export const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const supportedEvents = ['SessionStart', 'UserPromptSubmit', 'PostToolUse'];
export const explicitSteerMarker = '<!-- taste-zcode:sub-steer-included:v1 -->';
const roles = new Set(['main', 'sub', 'independent', 'off']);
const safeId = /^[A-Za-z0-9_-]{1,100}$/u;

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function dataDirectory(env = process.env) {
  return env.ZCODE_PLUGIN_DATA || env.CLAUDE_PLUGIN_DATA ||
    join(homedir(), '.zcode', 'plugin-data', 'gpt-with-taste-zcode');
}

export async function loadConfig(root = pluginRoot) {
  const config = JSON.parse(await readFile(join(root, 'config.json'), 'utf8'));
  if (!isRecord(config) || config.schemaVersion !== 1 || !isRecord(config.agentRoles) ||
      typeof config.diagnostics !== 'boolean' ||
      Object.keys(config).some(key => !['schemaVersion', 'agentRoles', 'diagnostics'].includes(key)) ||
      Object.values(config.agentRoles).some(value => !roles.has(value))) {
    throw new Error('config_invalid');
  }
  return config;
}

export function payloadIdentity(input) {
  if (!isRecord(input)) throw new Error('input_invalid');
  const event = supportedEvents.includes(input.hook_event_name) ? input.hook_event_name : 'unsupported';
  const session = typeof input.session_id === 'string' && safeId.test(input.session_id)
    ? input.session_id : null;
  const turn = typeof input.turnId === 'string' && safeId.test(input.turnId) ? input.turnId : null;
  const tool = typeof input.tool_use_id === 'string' && safeId.test(input.tool_use_id)
    ? input.tool_use_id : null;
  return { event, session, turn, tool };
}

export function configuredRole(input, config) {
  const hasType = Object.hasOwn(input, 'agent_type');
  const key = hasType ? input.agent_type : '$missing';
  if (hasType && (typeof key !== 'string' || key.length === 0 || key === '$missing')) return 'unknown';
  return Object.hasOwn(config.agentRoles, key) ? config.agentRoles[key] : 'unknown';
}

async function readRole(directory, session) {
  try {
    const saved = JSON.parse(await readFile(join(directory, 'sessions', session, 'role.json'), 'utf8'));
    return roles.has(saved.role) ? saved.role : 'unknown';
  } catch (error) {
    if (error.code === 'ENOENT') return 'unknown';
    throw new Error('state_read_failed');
  }
}

const jsonWrites = new Map();

export async function atomicJson(path, value) {
  const key = resolve(path);
  const previous = jsonWrites.get(key) ?? Promise.resolve();
  const write = previous.catch(() => {}).then(async () => {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temp = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx' });
      for (let attempt = 0; ; attempt++) {
        try {
          await rename(temp, path);
          break;
        } catch (error) {
          // Windows can briefly deny replacement while another process holds the file.
          if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error;
          await delay(10 * 2 ** attempt);
        }
      }
    } finally {
      await rm(temp, { force: true });
    }
  });
  jsonWrites.set(key, write);
  try {
    await write;
  } finally {
    if (jsonWrites.get(key) === write) jsonWrites.delete(key);
  }
}

export async function resolveRole(input, identity, config, directory) {
  // ZCode currently omits agent_type on tool hooks. Never treat that omission as Main.
  if (identity.event === 'PostToolUse' && !Object.hasOwn(input, 'agent_type')) {
    return identity.session ? readRole(directory, identity.session) : 'unknown';
  }
  const role = configuredRole(input, config);
  if (identity.session && (identity.event === 'SessionStart' || identity.event === 'UserPromptSubmit')) {
    await atomicJson(join(directory, 'sessions', identity.session, 'role.json'), {
      role, updatedAt: new Date().toISOString(), source: identity.event,
    });
  }
  return role;
}

export function selectReminder(input, event, role) {
  if (event === 'SessionStart') return { reason: 'role_registered' };
  if (role === 'unknown') return { reason: 'unknown_role' };
  if (role === 'independent' || role === 'off') return { reason: 'role_disabled' };
  if (event === 'UserPromptSubmit') {
    return { file: role === 'main' ? 'user-steer.md' : 'sub-steer.md', reason: 'user_input' };
  }
  if (event === 'PostToolUse') {
    if (!['Agent', 'Task'].includes(input.tool_name)) return { reason: 'unrelated_tool' };
    const result = input.tool_response;
    if (!isRecord(result) || result.status !== 'completed' || result.isAsync === true ||
        (Object.hasOwn(result, 'error') && result.error != null) || result.isError === true) {
      return { reason: 'not_completed' };
    }
    return { file: role === 'main' ? 'agent-steer.md' : 'sub-steer.md', reason: 'completed_agent' };
  }
  return { reason: 'unsupported_event' };
}

export const receiptLeaseMs = 30_000;

export async function claimEvent(directory, identity) {
  const id = identity.event === 'UserPromptSubmit' ? identity.turn : identity.tool;
  if (!identity.session || !id) return { status: 'untracked' };
  const prefix = identity.event === 'UserPromptSubmit' ? 'user' : 'agent';
  const path = join(directory, 'sessions', identity.session, 'receipts', `${prefix}-${id}.json`);
  const claim = { status: 'claimed', path, token: randomUUID() };
  const pending = { status: 'pending', token: claim.token, createdAtMs: Date.now() };
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  try {
    await writeFile(path, JSON.stringify(pending) + '\n', { flag: 'wx', mode: 0o600 });
    return claim;
  } catch (error) {
    if (error.code !== 'EEXIST') throw new Error('state_write_failed');
  }
  const previous = JSON.parse(await readFile(path, 'utf8'));
  if (previous.status === 'emitted') return { status: 'duplicate' };
  if (previous.status !== 'pending' || !Number.isFinite(previous.createdAtMs)) {
    throw new Error('state_read_failed');
  }
  if (Date.now() - previous.createdAtMs < receiptLeaseMs) return { status: 'duplicate' };
  const lock = `${path}.recovery-lock`;
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw new Error('state_write_failed');
    // A recovery process can itself be killed. Its lock is also a bounded lease.
    const { mtimeMs } = await stat(lock);
    if (Date.now() - mtimeMs < receiptLeaseMs) return { status: 'duplicate' };
    await rm(lock, { recursive: true, force: true });
    return { status: 'duplicate' };
  }
  try {
    const latest = JSON.parse(await readFile(path, 'utf8'));
    if (latest.status === 'emitted' || (latest.status === 'pending' &&
        Date.now() - latest.createdAtMs < receiptLeaseMs)) return { status: 'duplicate' };
    if (latest.status !== 'pending' || !Number.isFinite(latest.createdAtMs)) {
      throw new Error('state_read_failed');
    }
    await atomicJson(path, pending);
    return claim;
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

export async function finishClaim(claim, emitted) {
  if (claim?.status !== 'claimed') return;
  const current = JSON.parse(await readFile(claim.path, 'utf8'));
  if (current.token !== claim.token) return;
  if (emitted) {
    await atomicJson(claim.path, { status: 'emitted', at: new Date().toISOString() });
  } else {
    await rm(claim.path);
  }
}

export async function recordOutcome(directory, identity, role, outcome, config) {
  if (!config.diagnostics) return;
  const record = {
    observedAt: new Date().toISOString(),
    event: identity.event,
    role,
    reason: outcome.reason,
    reminder: outcome.file ?? null,
    emitted: outcome.emitted === true,
    deduplication: outcome.deduplication ?? 'not_applicable',
    agentTypePresent: outcome.agentTypePresent === true,
  };
  await atomicJson(join(directory, 'last-event.json'), record);
  if (identity.session) {
    await atomicJson(join(directory, 'sessions', identity.session, `${identity.event}.json`), record);
  }
}

export async function handleHook(input, { root = pluginRoot, directory = dataDirectory(),
  emit = async () => {} } = {}) {
  const identity = payloadIdentity(input);
  if (identity.event === 'unsupported') {
    await emit({});
    return {};
  }
  const config = await loadConfig(root);
  if (!identity.session) throw new Error('session_id_invalid');
  const role = await resolveRole(input, identity, config, directory);
  let selected = selectReminder(input, identity.event, role);
  if (identity.event === 'UserPromptSubmit' && role === 'sub' &&
      typeof input.prompt === 'string' && input.prompt.startsWith(explicitSteerMarker + '\n')) {
    const steer = await readFile(join(root, 'upstream', 'dist', 'codex', 'sub-steer.md'), 'utf8');
    if (steer.trim() && input.prompt.includes(steer)) selected = { reason: 'explicit_steer_present' };
  }
  let outcome = { ...selected, agentTypePresent: Object.hasOwn(input, 'agent_type') };
  let output = {};
  let claim;
  if (selected.file) {
    const text = await readFile(join(root, 'upstream', 'dist', 'codex', selected.file), 'utf8');
    if (!text.trim()) throw new Error('asset_empty');
    claim = await claimEvent(directory, identity);
    outcome.deduplication = claim.status;
    if (claim.status === 'duplicate') {
      outcome.reason = 'duplicate_event';
    } else {
      // Keep the upstream text unchanged; event/role routing lives outside the prompt assets.
      output = { hookSpecificOutput: { hookEventName: identity.event, additionalContext: text } };
      outcome.emitted = true;
    }
  }
  try {
    await emit(output);
  } catch (error) {
    await finishClaim(claim, false).catch(() => {});
    throw error;
  }
  try {
    await finishClaim(claim, true);
  } catch {
    process.stderr.write('[taste-zcode] receipt_commit_failed\n');
  }
  try {
    await recordOutcome(directory, identity, role, outcome, config);
  } catch {
    // Diagnostics never invalidate an otherwise usable reminder.
    process.stderr.write('[taste-zcode] diagnostics_write_failed\n');
  }
  return output;
}
