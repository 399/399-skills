import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { atomicJson, claimEvent, explicitSteerMarker, handleHook, pluginRoot, configuredRole, loadConfig, receiptLeaseMs } from '../scripts/runtime.mjs';
import { inspectPlugin } from '../scripts/doctor.mjs';

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'taste-zcode-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  return { temp, options: { directory: join(temp, 'state') } };
}

function input(event = 'UserPromptSubmit', fields = {}) {
  return { hook_event_name: event, session_id: 'sess_test', turnId: 'turn_1', ...fields };
}

async function reminder(file) {
  return readFile(join(pluginRoot, 'upstream', 'dist', 'codex', file), 'utf8');
}

function context(output, event) {
  assert.deepEqual(Object.keys(output), ['hookSpecificOutput']);
  assert.deepEqual(Object.keys(output.hookSpecificOutput).sort(), ['additionalContext', 'hookEventName']);
  assert.equal(output.hookSpecificOutput.hookEventName, event);
  return output.hookSpecificOutput.additionalContext;
}

async function cli(value, directory) {
  const child = spawn(process.execPath, [join(pluginRoot, 'scripts', 'hook.mjs')], {
    env: { ...process.env, ZCODE_PLUGIN_DATA: directory }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdin.on('error', () => {});
  child.stdin.end(typeof value === 'string' ? value : JSON.stringify(value));
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  return { code, stdout, stderr, output: JSON.parse(stdout) };
}

async function allText(directory) {
  let text = '';
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    text += entry.isDirectory() ? await allText(path) : await readFile(path, 'utf8');
  }
  return text;
}

test('atomic state writes serialize the same destination and leave no temporary files', async t => {
  const { temp } = await fixture(t);
  const path = join(temp, 'record.json');
  await Promise.all(Array.from({ length: 32 }, (_, sequence) => atomicJson(path, { sequence })));
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { sequence: 31 });
  assert.deepEqual(await readdir(temp), ['record.json']);
});

test('a failed atomic write cleans its temporary file and does not poison the queue', async t => {
  const { temp } = await fixture(t);
  const path = join(temp, 'record.json');
  await mkdir(path);
  await assert.rejects(atomicJson(path, { sequence: 0 }));
  assert.deepEqual(await readdir(temp), ['record.json']);
  await rm(path, { recursive: true });
  await atomicJson(path, { sequence: 1 });
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { sequence: 1 });
});

test('Main user input emits the exact complete user-steer and never Main', async t => {
  const { options } = await fixture(t);
  const result = await handleHook(input(), options);
  assert.equal(context(result, 'UserPromptSubmit'), await reminder('user-steer.md'));
  assert.ok(!JSON.stringify(result).includes('# GPT with Taste — Main'));
});

test('known child roles receive the exact Sub reminder', async t => {
  const { options } = await fixture(t);
  for (const agent_type of ['zcode-Explore', 'zcode-general-purpose']) {
    const result = await handleHook(input('UserPromptSubmit', { agent_type, turnId: agent_type }), options);
    assert.equal(context(result, 'UserPromptSubmit'), await reminder('sub-steer.md'));
  }
});

test('unknown, malformed and reserved agent types never default to Main', async t => {
  const { options } = await fixture(t);
  for (const agent_type of ['unmapped-worker', '$missing', '', null, {}, 'constructor']) {
    assert.deepEqual(await handleHook(input('UserPromptSubmit', { agent_type }), options), {});
  }
  const observation = JSON.parse(await readFile(join(options.directory, 'last-event.json'), 'utf8'));
  assert.equal(observation.reason, 'unknown_role');
});

test('independent and off are explicit no-steer role selections', async t => {
  const { temp, options } = await fixture(t);
  const root = join(temp, 'plugin');
  await mkdir(root);
  await writeFile(join(root, 'config.json'), JSON.stringify({ schemaVersion: 1,
    agentRoles: { solo: 'independent', disabled: 'off' }, diagnostics: true }));
  for (const agent_type of ['solo', 'disabled']) {
    assert.deepEqual(await handleHook(input('UserPromptSubmit', { agent_type }), { ...options, root }), {});
  }
});

test('SessionStart registers the caller without injecting any prompt', async t => {
  const { options } = await fixture(t);
  assert.deepEqual(await handleHook(input('SessionStart', { agent_type: 'zcode-Explore' }), options), {});
  const role = JSON.parse(await readFile(join(options.directory, 'sessions', 'sess_test', 'role.json'), 'utf8'));
  assert.equal(role.role, 'sub');
});

test('tool hooks lacking agent_type use registered Main role', async t => {
  const { options } = await fixture(t);
  await handleHook(input('SessionStart'), options);
  const result = await handleHook(input('PostToolUse', { tool_name: 'Agent',
    tool_use_id: 'call_1', tool_response: { status: 'completed' } }), options);
  assert.equal(context(result, 'PostToolUse'), await reminder('agent-steer.md'));
});

test('tool hooks lacking agent_type use registered child, never the target role', async t => {
  const { options } = await fixture(t);
  await handleHook(input('UserPromptSubmit', { agent_type: 'zcode-Explore' }), options);
  const result = await handleHook(input('PostToolUse', { tool_name: 'Agent', tool_use_id: 'call_1',
    tool_input: { subagent_type: 'main' }, tool_response: { status: 'completed' } }), options);
  assert.equal(context(result, 'PostToolUse'), await reminder('sub-steer.md'));
});

test('a tool hook with no registered caller does not assume Main', async t => {
  const { options } = await fixture(t);
  assert.deepEqual(await handleHook(input('PostToolUse', { tool_name: 'Agent',
    tool_response: { status: 'completed' } }), options), {});
});

test('Agent and Task completed results are both supported', async t => {
  const { options } = await fixture(t);
  await handleHook(input('SessionStart'), options);
  for (const tool_name of ['Agent', 'Task']) {
    assert.equal(context(await handleHook(input('PostToolUse', { tool_name, tool_use_id: tool_name,
      tool_response: { status: 'completed' } }), options), 'PostToolUse'), await reminder('agent-steer.md'));
  }
});

test('asynchronous launches, timeouts, failures and ambiguous responses emit nothing', async t => {
  const { options } = await fixture(t);
  await handleHook(input('SessionStart'), options);
  const responses = [{ status: 'launched', isAsync: true, agentId: 'agent_x' },
    { status: 'running' }, { status: 'timeout' }, { status: 'failed' },
    { status: 'completed', isAsync: true }, { outputFile: '/not/a/receipt' },
    { output: { status: 'completed' } }, 'completed', null];
  for (const tool_response of responses) {
    assert.deepEqual(await handleHook(input('PostToolUse', { tool_name: 'Agent', tool_response }), options), {});
  }
});

test('ordinary tools and unsupported lifecycle events never emit reminders', async t => {
  const { options } = await fixture(t);
  await handleHook(input('SessionStart'), options);
  for (const tool_name of ['Read', 'Bash', 'SendMessage', 'mcp__example']) {
    assert.deepEqual(await handleHook(input('PostToolUse', { tool_name,
      tool_response: { status: 'completed' } }), options), {});
  }
  for (const event of ['Stop', 'SubagentStart', 'SubagentStop', 'PreToolUse', 'PostToolUseFailure']) {
    assert.deepEqual(await handleHook(input(event), options), {});
  }
});

test('same user event is deduplicated but a new turn is not', async t => {
  const { options } = await fixture(t);
  assert.ok((await handleHook(input(), options)).hookSpecificOutput);
  assert.deepEqual(await handleHook(input(), options), {});
  assert.ok((await handleHook(input('UserPromptSubmit', { turnId: 'turn_2' }), options)).hookSpecificOutput);
});

test('repeated receipt is deduplicated; launch never consumes its completion receipt', async t => {
  const { options } = await fixture(t);
  await handleHook(input('SessionStart'), options);
  const event = input('PostToolUse', { tool_name: 'Agent', tool_use_id: 'call_1', tool_response: { status: 'launched' } });
  assert.deepEqual(await handleHook(event, options), {});
  event.tool_response = { status: 'completed' };
  assert.ok((await handleHook(event, options)).hookSpecificOutput);
  assert.deepEqual(await handleHook(event, options), {});
});

test('parallel delivery of one event emits at most once', async t => {
  const { options } = await fixture(t);
  const results = await Promise.all(Array.from({ length: 8 }, () => handleHook(input(), options)));
  assert.equal(results.filter(result => result.hookSpecificOutput).length, 1);
});

test('missing turn IDs do not deduplicate by prompt text', async t => {
  const { options } = await fixture(t);
  const event = input('UserPromptSubmit', { turnId: undefined, prompt: 'same text' });
  assert.ok((await handleHook(event, options)).hookSpecificOutput);
  assert.ok((await handleHook(event, options)).hookSpecificOutput);
  const observation = JSON.parse(await readFile(join(options.directory, 'last-event.json'), 'utf8'));
  assert.equal(observation.deduplication, 'untracked');
});

test('explicit complete Sub steer is not injected again; a marker alone is insufficient', async t => {
  const { options } = await fixture(t);
  const steer = await reminder('sub-steer.md');
  assert.deepEqual(await handleHook(input('UserPromptSubmit', { agent_type: 'zcode-Explore',
    prompt: `${explicitSteerMarker}\n${steer}\nTask: inspect only.` }), options), {});
  const result = await handleHook(input('UserPromptSubmit', { agent_type: 'zcode-Explore',
    turnId: 'turn_2', prompt: `${explicitSteerMarker}\nNo steer here.` }), options);
  assert.equal(context(result, 'UserPromptSubmit'), steer);
});

test('marker does not identify roles or suppress a Main reminder', async t => {
  const { options } = await fixture(t);
  const prompt = `${explicitSteerMarker}\n${await reminder('sub-steer.md')}`;
  assert.equal(context(await handleHook(input('UserPromptSubmit', { prompt }), options), 'UserPromptSubmit'),
    await reminder('user-steer.md'));
});

test('tool inputs, outputs and prompts remain unchanged and never enter diagnostics', async t => {
  const { options } = await fixture(t);
  const secret = 'sensitive-payload-not-to-be-recorded';
  const user = input('UserPromptSubmit', { prompt: secret });
  const beforeUser = structuredClone(user);
  await handleHook(user, options);
  assert.deepEqual(user, beforeUser);
  const event = input('PostToolUse', { tool_name: 'Agent', tool_use_id: 'call_secret',
    tool_input: { prompt: secret }, tool_response: { status: 'completed', output: secret } });
  const before = structuredClone(event);
  await handleHook(event, options);
  assert.deepEqual(event, before);
  assert.ok(!(await allText(options.directory)).includes(secret));
});

test('sessions cannot read each other role registrations', async t => {
  const { options } = await fixture(t);
  await handleHook(input('SessionStart'), options);
  assert.deepEqual(await handleHook(input('PostToolUse', { session_id: 'sess_other', tool_name: 'Agent',
    tool_response: { status: 'completed' } }), options), {});
});

test('invalid and traversal-like session IDs are rejected', async t => {
  const { options } = await fixture(t);
  for (const session_id of ['../escape', '/tmp/escape', '', null, 'x'.repeat(101)]) {
    await assert.rejects(handleHook(input('UserPromptSubmit', { session_id }), options), /session_id_invalid/u);
  }
  await assert.rejects(handleHook(null, options), /input_invalid/u);
});

test('configuration is strict and unknown names do not use inherited properties', async t => {
  const { temp } = await fixture(t);
  const root = join(temp, 'plugin');
  await mkdir(root);
  const path = join(root, 'config.json');
  await writeFile(path, JSON.stringify({ schemaVersion: 1, agentRoles: { x: 'supervisor' }, diagnostics: true }));
  await assert.rejects(loadConfig(root), /config_invalid/u);
  await writeFile(path, JSON.stringify({ schemaVersion: 1, agentRoles: {}, diagnostics: true, permissionDecision: 'allow' }));
  await assert.rejects(loadConfig(root), /config_invalid/u);
  const config = await loadConfig();
  assert.equal(configuredRole({ agent_type: 'toString' }, config), 'unknown');
});

test('a corrupted role registry does not silently become Main', async t => {
  const { options } = await fixture(t);
  const path = join(options.directory, 'sessions', 'sess_test');
  await mkdir(path, { recursive: true });
  await writeFile(join(path, 'role.json'), '{broken');
  await assert.rejects(handleHook(input('PostToolUse', { tool_name: 'Agent',
    tool_response: { status: 'completed' } }), options), /state_read_failed/u);
});

test('CLI emits strict pure JSON and always passes malformed inputs without blocking', async t => {
  const { options } = await fixture(t);
  const valid = await cli(input(), options.directory);
  assert.equal(valid.code, 0);
  assert.equal(valid.stderr, '');
  assert.equal(context(valid.output, 'UserPromptSubmit'), await reminder('user-steer.md'));
  for (const malformed of ['{broken', 'null', '[]', JSON.stringify(input('UserPromptSubmit', { session_id: '../x' }))]) {
    const result = await cli(malformed, options.directory);
    assert.equal(result.code, 0);
    assert.deepEqual(result.output, {});
    assert.match(result.stderr, /^\[taste-zcode\] /u);
    assert.ok(!result.stderr.includes(malformed));
  }
});

test('CLI refuses oversized input without logging its body', async t => {
  const { options } = await fixture(t);
  const result = await cli('x'.repeat(8 * 1024 * 1024 + 1), options.directory);
  assert.equal(result.code, 0);
  assert.deepEqual(result.output, {});
  assert.match(result.stderr, /input_too_large/u);
  assert.ok(result.stderr.length < 200);
});

test('missing assets fail open at CLI boundary and leave a discoverable error', async t => {
  const { temp, options } = await fixture(t);
  const root = join(temp, 'fixture-plugin');
  await mkdir(root);
  await cp(join(pluginRoot, 'scripts'), join(root, 'scripts'), { recursive: true });
  await cp(join(pluginRoot, 'config.json'), join(root, 'config.json'));
  const child = spawn(process.execPath, [join(root, 'scripts', 'hook.mjs')], {
    env: { ...process.env, ZCODE_PLUGIN_DATA: options.directory }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.resume();
  child.stdin.end(JSON.stringify(input()));
  const code = await new Promise(resolve => child.once('close', resolve));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(stdout), {});
  const error = JSON.parse(await readFile(join(options.directory, 'last-error.json'), 'utf8'));
  assert.equal(error.code, 'hook_failed');
});

test('a failed protocol write releases the pending receipt for retry', async t => {
  const { options } = await fixture(t);
  await assert.rejects(handleHook(input(), { ...options, emit: async () => {
    throw new Error('simulated_output_failure');
  } }), /simulated_output_failure/u);
  const retried = await handleHook(input(), options);
  assert.equal(context(retried, 'UserPromptSubmit'), await reminder('user-steer.md'));
});

test('protocol output precedes diagnostics and receipt becomes emitted only after output', async t => {
  const { options } = await fixture(t);
  const path = join(options.directory, 'sessions', 'sess_test', 'receipts', 'user-turn_1.json');
  let observed = false;
  await handleHook(input(), { ...options, emit: async output => {
    assert.equal(context(output, 'UserPromptSubmit'), await reminder('user-steer.md'));
    assert.equal(JSON.parse(await readFile(path, 'utf8')).status, 'pending');
    await assert.rejects(readFile(join(options.directory, 'last-event.json')), { code: 'ENOENT' });
    observed = true;
  } });
  assert.ok(observed);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).status, 'emitted');
});

test('an interrupted pending receipt is recoverable after its bounded lease', async t => {
  const { options } = await fixture(t);
  const directory = join(options.directory, 'sessions', 'sess_test', 'receipts');
  await mkdir(directory, { recursive: true });
  const path = join(directory, 'user-turn_1.json');
  await writeFile(path, JSON.stringify({ status: 'pending', token: 'abandoned',
    createdAtMs: Date.now() - receiptLeaseMs - 1000 }));
  const result = await handleHook(input(), options);
  assert.equal(context(result, 'UserPromptSubmit'), await reminder('user-steer.md'));
  assert.equal(JSON.parse(await readFile(path, 'utf8')).status, 'emitted');
});

test('an active pending lease suppresses concurrent retries without becoming permanent', async t => {
  const { options } = await fixture(t);
  const identity = { event: 'UserPromptSubmit', session: 'sess_test', turn: 'turn_1' };
  const first = await claimEvent(options.directory, identity);
  assert.equal(first.status, 'claimed');
  assert.equal((await claimEvent(options.directory, identity)).status, 'duplicate');
  const pending = JSON.parse(await readFile(first.path, 'utf8'));
  assert.equal(pending.status, 'pending');
});

test('doctor is read-only and never claims installation or activation', async t => {
  const { temp, options } = await fixture(t);
  const globalRules = join(temp, 'AGENTS.md');
  await writeFile(globalRules, await reminder('main.md'));
  const inspectOptions = { directory: options.directory, globalRules, pluginStore: join(temp, 'host-plugins') };
  const report = await inspectPlugin(inspectOptions);
  assert.equal(report.installation, 'not_verified');
  assert.equal(report.clientTrial, 'pending');
  assert.equal(report.observations.status, 'no_hook_records');
  assert.ok(report.checks.find(check => check.name === 'hook_protocol'));
  await handleHook(input(), options);
  const observed = await inspectPlugin(inspectOptions);
  assert.equal(observed.observations.status, 'local_records_present_client_activation_unverified');
  assert.equal(observed.installation, 'not_verified');
});
