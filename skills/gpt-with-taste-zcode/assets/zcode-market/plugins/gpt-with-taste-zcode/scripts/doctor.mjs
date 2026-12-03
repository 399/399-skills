import { execFile } from 'node:child_process';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { dataDirectory, loadConfig, pluginRoot, supportedEvents } from './runtime.mjs';
import { inspectCatalog, locateDoctor } from './doctor-locations.mjs';
import { inspectMain } from './main-rules.mjs';

const runFile = promisify(execFile);

export async function inspectPlugin({ root = pluginRoot, globalRules = join(homedir(), '.zcode', 'AGENTS.md'),
  directory, sourceDirectory, pluginStore, marketplacePath, env = process.env, packageOnly = false } = {}) {
  const checks = [];
  async function check(name, run) {
    try {
      const detail = await run();
      checks.push({ name, status: 'pass', ...detail });
    } catch (error) {
      checks.push({ name, status: 'fail', detail: error.message });
    }
  }
  function skip(name) {
    checks.push({ name, status: 'not_checked', reason: 'package_only' });
  }
  await check('node_runtime', async () => {
    if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22+ required');
    return { version: process.versions.node, executable: process.execPath };
  });
  let manifest;
  let locations;
  await check('manifest_and_paths', async () => {
    manifest = JSON.parse(await readFile(join(root, '.zcode-plugin', 'plugin.json'), 'utf8'));
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    if (typeof manifest.name !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/u.test(manifest.name) ||
        manifest.name !== pkg.name || typeof manifest.version !== 'string' || !manifest.version ||
        manifest.version !== pkg.version) throw new Error('Plugin name/version mismatch');
    for (const field of ['skills', 'hooks']) {
      if (typeof manifest[field] !== 'string') throw new Error(`Missing ${field}`);
      const actual = await realpath(resolve(root, manifest[field]));
      const rel = relative(await realpath(root), actual);
      if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`External ${field} path`);
    }
    return { version: manifest.version };
  });
  if (packageOnly) skip('layout_and_registration');
  else await check('layout_and_registration', async () => {
    if (!manifest?.name || !manifest?.version) throw new Error('Plugin identity unavailable');
    locations = await locateDoctor(root, manifest, { pluginStore, marketplacePath });
    return { layout: locations.layout, pluginId: locations.pluginId, registryPath: locations.registryPath };
  });
  await check('upstream_assets', async () => {
    const source = JSON.parse(await readFile(join(root, 'upstream', 'source.json'), 'utf8'));
    if (!/^[a-f0-9]{40}$/u.test(source.commit)) throw new Error('Missing pinned commit');
    const recipe = JSON.parse(await readFile(join(root, 'upstream', 'recipe', 'manifest.json'), 'utf8'));
    if (source.version !== recipe.version) throw new Error('Upstream version mismatch');
    for (const path of source.files) {
      const rel = relative(join(root, 'upstream'), resolve(root, 'upstream', path));
      if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error('External upstream asset');
      const bytes = await readFile(join(root, 'upstream', path));
      if (!bytes.length) throw new Error(`Empty asset: ${path}`);
      if (sourceDirectory && !bytes.equals(await readFile(join(sourceDirectory, path)))) throw new Error(`Upstream byte mismatch: ${path}`);
    }
    const license = await readFile(join(root, 'upstream', 'LICENSE'), 'utf8');
    if (!license.includes('MIT License') || !license.includes('GPT with Taste contributors')) throw new Error('Missing upstream license');
    return { version: source.version, commit: source.commit, files: source.files.length,
      verification: sourceDirectory ? 'byte_comparison_with_local_download' : 'presence_only' };
  });
  await check('role_configuration', async () => ({ agentRoles: (await loadConfig(root)).agentRoles }));
  await check('hook_protocol', async () => {
    const hooks = JSON.parse(await readFile(join(root, 'hooks', 'hooks.json'), 'utf8')).hooks;
    if (Object.keys(hooks).length !== supportedEvents.length ||
        Object.keys(hooks).some(event => !supportedEvents.includes(event))) throw new Error('Unexpected hook events');
    for (const [event, matchers] of Object.entries(hooks)) {
      if (!Array.isArray(matchers) || matchers.length !== 1) throw new Error('Expected one hook per event');
      if (event === 'PostToolUse' && matchers[0].matcher !== '^(Agent|Task)$') throw new Error('Overbroad tool hook');
      if (matchers[0].hooks.length !== 1) throw new Error('Expected one process per event');
      const hook = matchers[0].hooks[0];
      if (hook.type !== 'process' || hook.command !== 'node' || hook.timeoutMs !== 5000 ||
          JSON.stringify(hook.args) !== JSON.stringify(['${CLAUDE_PLUGIN_ROOT}/scripts/hook.mjs'])) {
        throw new Error('Unexpected portable hook process contract');
      }
    }
    const result = await runFile('node', ['--version'], {
      env: { ...process.env, ...env }, timeout: 3000, windowsHide: true,
    });
    const version = result.stdout.trim();
    if (!/^v\d+\.\d+\.\d+/u.test(version) || Number(version.slice(1).split('.')[0]) < 22) {
      throw new Error('The hook environment requires Node.js 22+ on PATH');
    }
    return { events: Object.keys(hooks), command: 'node', hookNodeVersion: version,
      schemaValidation: 'structural_only_not_client_validation',
      runtimeEvidence: 'current_process_environment_not_proof_of_GUI_hook_execution' };
  });
  if (packageOnly) skip('global_main');
  else await check('global_main', async () => {
    const main = await inspectMain({ file: globalRules, root });
    if (!main.installed) throw new Error(`Complete Main is not configured: ${main.status}${main.reason ? ` (${main.reason})` : ''}. Use taste-setup.`);
    return { path: globalRules, mainStatus: main.status, matchesPinnedMain: true };
  });
  if (packageOnly) skip('marketplace');
  else await check('marketplace', async () => {
    if (!locations) throw new Error('Plugin layout could not be verified');
    return inspectCatalog(locations, manifest);
  });
  let observations = { status: 'not_checked', reason: 'package_only' };
  if (!packageOnly) {
    const observedDirectory = directory ?? (env.ZCODE_PLUGIN_DATA || env.CLAUDE_PLUGIN_DATA || locations?.dataPath || dataDirectory(env));
    const directorySource = directory !== undefined ? 'explicit' :
      (env.ZCODE_PLUGIN_DATA || env.CLAUDE_PLUGIN_DATA) ? 'environment' : locations?.dataPath ? 'installed_registry' : 'fallback';
    const records = [];
    try {
      for (const file of ['last-event.json', 'last-error.json']) {
        try { records.push({ file, record: JSON.parse(await readFile(join(observedDirectory, file), 'utf8')) }); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    } catch { records.push({ error: 'State unreadable; inspect the ZCode hook log.' }); }
    let sessionCount = 0;
    try { sessionCount = (await readdir(join(observedDirectory, 'sessions'), { withFileTypes: true })).filter(entry => entry.isDirectory()).length; }
    catch {}
    observations = { directory: observedDirectory, directorySource, sessionCount, records,
      status: records.length ? 'local_records_present_client_activation_unverified' : 'no_hook_records',
      note: 'Receipts can come from manual tests. Verify a new client task and matching request before claiming activation.' };
  }
  return {
    ok: checks.every(item => item.status === 'pass' || item.status === 'not_checked'),
    scope: packageOnly ? 'package_only' : 'installation_and_user_setup', checks, observations,
    installation: locations?.layout === 'installed_cache' ? 'registry_verified' : 'not_verified',
    activation: 'not_verified', clientTrial: 'pending',
    limitations: ['Node.js 22+ must be visible in the actual ZCode hook environment',
      'Current Explore child sessions did not execute plugin hooks in live testing; explicit delegation is the verified path',
      'No native SubagentStart/SubagentStop or automatic asynchronous completion reminder',
      'Adding Sub instructions is not a permission or context isolation mechanism',
      'Unknown caller roles are not inferred from prompt text or tool targets'],
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    'global-rules': { type: 'string' }, 'data-dir': { type: 'string' }, 'source-dir': { type: 'string' },
    'plugin-root': { type: 'string' }, 'plugin-store': { type: 'string' }, marketplace: { type: 'string' },
    'package-only': { type: 'boolean', default: false },
  } });
  const report = await inspectPlugin({ root: values['plugin-root'], globalRules: values['global-rules'],
    directory: values['data-dir'], sourceDirectory: values['source-dir'], pluginStore: values['plugin-store'],
    marketplacePath: values.marketplace, packageOnly: values['package-only'] });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error('Taste doctor failed. Inspect the plugin files; no configuration was changed.');
    process.exitCode = 1;
  });
}
