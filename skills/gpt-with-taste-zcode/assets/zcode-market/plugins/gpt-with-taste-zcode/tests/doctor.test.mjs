import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { inspectPlugin } from '../scripts/doctor.mjs';
import { pluginRoot } from '../scripts/runtime.mjs';
import { applyMain } from '../scripts/main-rules.mjs';

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value) + '\n');
}

async function fixture(t, { installed = false, nestedCatalog = false } = {}) {
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'taste-doctor-test-')));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const manifest = JSON.parse(await readFile(join(pluginRoot, '.zcode-plugin', 'plugin.json'), 'utf8'));
  const pluginStore = join(temp, 'host-plugins');
  const market = 'dev-test-taste';
  const marketRoot = installed ? join(pluginStore, 'marketplaces', market) : join(temp, 'source');
  const source = join(marketRoot, manifest.name);
  const catalog = join(marketRoot, ...(nestedCatalog ? ['.claude-plugin'] : []), 'marketplace.json');
  await cp(pluginRoot, source, { recursive: true });
  await writeJson(catalog, { name: market, plugins: [{ name: manifest.name,
    version: manifest.version, source: `./${manifest.name}` }] });
  const root = installed ? join(pluginStore, 'cache', market, manifest.name, manifest.version) : source;
  const pluginId = `${manifest.name}@${market}`;
  const registry = { version: 1, plugins: [{ id: pluginId, name: manifest.name,
    marketplace: market, version: manifest.version, installPath: root }] };
  if (installed) {
    await cp(pluginRoot, root, { recursive: true });
    await writeJson(join(pluginStore, 'installed_plugins.json'), registry);
  }
  const globalRules = join(temp, 'AGENTS.md');
  await writeFile(globalRules, await readFile(join(pluginRoot, 'upstream', 'dist', 'codex', 'main.md')));
  return { temp, manifest, root, source, catalog, registry, pluginId, pluginStore,
    dataPath: join(pluginStore, 'data', pluginId),
    options: { root, pluginStore, globalRules, env: {},
      ...(installed ? {} : { directory: join(temp, 'state') }) } };
}

function check(report, name) {
  const found = report.checks.find(item => item.name === name);
  assert.ok(found, `Missing check: ${name}`);
  return found;
}

test('doctor preserves source-layout validation', async t => {
  const f = await fixture(t);
  const report = await inspectPlugin(f.options);
  assert.equal(report.ok, true);
  assert.equal(check(report, 'layout_and_registration').layout, 'source');
  assert.equal(check(report, 'marketplace').sourcePath, f.source);
  assert.equal(report.installation, 'not_verified');
});

test('version-directory installed cache is validated against the registry, not basename', async t => {
  const f = await fixture(t, { installed: true });
  const report = await inspectPlugin(f.options);
  assert.equal(report.ok, true);
  assert.equal(check(report, 'manifest_and_paths').status, 'pass');
  assert.equal(check(report, 'layout_and_registration').layout, 'installed_cache');
  assert.equal(check(report, 'marketplace').catalogPath, f.catalog);
  assert.notEqual(check(report, 'marketplace').sourcePath, f.root);
  assert.equal(report.installation, 'registry_verified');
  assert.equal(report.activation, 'not_verified');
});

test('a newer refreshed catalog does not invalidate a healthy older installed version', async t => {
  const f = await fixture(t, { installed: true });
  const publishedPath = join(f.source, '.zcode-plugin', 'plugin.json');
  const published = JSON.parse(await readFile(publishedPath, 'utf8'));
  published.version = '0.3.0';
  await writeJson(publishedPath, published);
  const catalog = JSON.parse(await readFile(f.catalog, 'utf8'));
  catalog.plugins[0].version = published.version;
  await writeJson(f.catalog, catalog);
  const report = await inspectPlugin(f.options);
  assert.equal(report.ok, true);
  assert.equal(check(report, 'marketplace').catalogVersion, '0.3.0');
  assert.equal(check(report, 'marketplace').versionRelation, 'catalog_differs_from_installed');
});

test('installed doctor locates real host data without runtime environment variables', async t => {
  const f = await fixture(t, { installed: true });
  await writeJson(join(f.dataPath, 'last-event.json'), { role: 'main', event: 'UserPromptSubmit',
    reminder: 'user-steer.md', emitted: true });
  const report = await inspectPlugin(f.options);
  assert.equal(report.observations.directory, f.dataPath);
  assert.equal(report.observations.directorySource, 'installed_registry');
  assert.equal(report.observations.records.length, 1);
  assert.equal(report.observations.status, 'local_records_present_client_activation_unverified');
  assert.equal(report.activation, 'not_verified');
});

test('explicit data directory wins over environment and installed data', async t => {
  const f = await fixture(t, { installed: true });
  const explicit = join(f.temp, 'explicit-data');
  const report = await inspectPlugin({ ...f.options, directory: explicit,
    env: { ZCODE_PLUGIN_DATA: join(f.temp, 'environment-data') } });
  assert.equal(report.observations.directory, explicit);
  assert.equal(report.observations.directorySource, 'explicit');
});

test('plugin environment data wins over installed fallback', async t => {
  const f = await fixture(t, { installed: true });
  const environment = join(f.temp, 'environment-data');
  const report = await inspectPlugin({ ...f.options, env: { CLAUDE_PLUGIN_DATA: environment } });
  assert.equal(report.observations.directory, environment);
  assert.equal(report.observations.directorySource, 'environment');
});

test('real package identity mismatches still fail', async t => {
  const f = await fixture(t, { installed: true });
  const path = join(f.root, 'package.json');
  const pkg = JSON.parse(await readFile(path, 'utf8'));
  pkg.name = 'another-plugin';
  await writeJson(path, pkg);
  const report = await inspectPlugin(f.options);
  assert.equal(report.ok, false);
  assert.equal(check(report, 'manifest_and_paths').status, 'fail');
});

test('wrong registered versions and unregistered cache paths are not accepted', async t => {
  const f = await fixture(t, { installed: true });
  f.registry.plugins[0].version = '9.9.9';
  await writeJson(join(f.pluginStore, 'installed_plugins.json'), f.registry);
  let report = await inspectPlugin(f.options);
  assert.equal(check(report, 'layout_and_registration').status, 'fail');
  assert.equal(report.installation, 'not_verified');
  f.registry.plugins = [];
  await writeJson(join(f.pluginStore, 'installed_plugins.json'), f.registry);
  report = await inspectPlugin(f.options);
  assert.equal(check(report, 'layout_and_registration').status, 'fail');
});

test('a genuinely mismatched marketplace is not hidden by cache-layout support', async t => {
  const f = await fixture(t, { installed: true });
  const catalog = JSON.parse(await readFile(f.catalog, 'utf8'));
  catalog.name = 'wrong-market';
  await writeJson(f.catalog, catalog);
  const report = await inspectPlugin(f.options);
  assert.equal(report.ok, false);
  assert.equal(check(report, 'marketplace').status, 'fail');
});

test('source listing version mismatches still fail', async t => {
  const f = await fixture(t);
  const catalog = JSON.parse(await readFile(f.catalog, 'utf8'));
  catalog.plugins[0].version = '9.9.9';
  await writeJson(f.catalog, catalog);
  const report = await inspectPlugin(f.options);
  assert.equal(check(report, 'marketplace').status, 'fail');
});

test('source catalogs escaping their root are rejected', async t => {
  const f = await fixture(t);
  const catalog = JSON.parse(await readFile(f.catalog, 'utf8'));
  catalog.plugins[0].source = '../';
  await writeJson(f.catalog, catalog);
  const report = await inspectPlugin(f.options);
  assert.equal(check(report, 'marketplace').status, 'fail');
});

test('both native marketplace catalog locations are supported', async t => {
  const f = await fixture(t, { installed: true, nestedCatalog: true });
  const report = await inspectPlugin(f.options);
  assert.equal(report.ok, true);
  assert.equal(check(report, 'marketplace').catalogPath, f.catalog);
});

test('an explicit catalog path works without disabling identity validation', async t => {
  const f = await fixture(t);
  const custom = join(dirname(f.catalog), 'custom-catalog.json');
  await writeFile(custom, await readFile(f.catalog));
  await rm(f.catalog);
  const report = await inspectPlugin({ ...f.options, marketplacePath: custom });
  assert.equal(report.ok, true);
  assert.equal(check(report, 'marketplace').catalogPath, custom);
});

test('GitHub repository layout and spaces need no private adjacent catalog', async t => {
  const f = await fixture(t);
  const repository = join(f.temp, 'repository with spaces');
  const root = join(repository, 'plugins', f.manifest.name);
  await cp(f.root, root, { recursive: true });
  await writeJson(join(repository, '.claude-plugin', 'marketplace.json'), {
    name: 'taste-zcode', plugins: [{ name: f.manifest.name, version: f.manifest.version,
      source: `./plugins/${f.manifest.name}` }],
  });
  const report = await inspectPlugin({ ...f.options, root });
  assert.equal(report.ok, true);
  assert.equal(check(report, 'marketplace').marketName, 'taste-zcode');
});

test('native catalog priority matches ZCode when both catalog files exist', async t => {
  const f = await fixture(t);
  const native = join(dirname(f.catalog), '.claude-plugin', 'marketplace.json');
  await writeFile(f.catalog, JSON.stringify({ name: 'invalid-fallback', plugins: [] }));
  await writeJson(native, { name: 'native-priority', plugins: [{ name: f.manifest.name,
    version: f.manifest.version, source: `./${f.manifest.name}` }] });
  const report = await inspectPlugin(f.options);
  assert.equal(report.ok, true);
  assert.equal(check(report, 'marketplace').catalogPath, native);
});

test('package-only skips all user configuration, registry and runtime state reads', async t => {
  const f = await fixture(t);
  const absent = join(f.temp, 'do not create');
  const report = await inspectPlugin({ root: f.root, packageOnly: true,
    globalRules: join(absent, 'AGENTS.md'), pluginStore: join(absent, 'plugins'),
    directory: join(absent, 'state') });
  assert.equal(report.ok, true);
  assert.equal(report.scope, 'package_only');
  for (const name of ['layout_and_registration', 'global_main', 'marketplace']) {
    assert.equal(check(report, name).status, 'not_checked');
  }
  assert.equal(report.observations.status, 'not_checked');
  await assert.rejects(access(absent), { code: 'ENOENT' });
});

test('Main content remains valid when user rules follow either legacy or managed Main', async t => {
  const f = await fixture(t);
  await writeFile(f.options.globalRules, Buffer.concat([
    await readFile(f.options.globalRules), Buffer.from('\nAdditional user rules.\n'),
  ]));
  let report = await inspectPlugin(f.options);
  assert.equal(report.ok, true);
  assert.equal(check(report, 'global_main').mainStatus, 'legacy');
  await writeFile(f.options.globalRules, 'Existing user rules.\n');
  await applyMain({ file: f.options.globalRules, root: f.root, apply: true });
  await writeFile(f.options.globalRules, Buffer.concat([
    await readFile(f.options.globalRules), Buffer.from('\nLater user rules.\n'),
  ]));
  report = await inspectPlugin(f.options);
  assert.equal(report.ok, true);
  assert.equal(check(report, 'global_main').mainStatus, 'managed');
});

test('missing Node on the inspected PATH fails explicitly', async t => {
  const f = await fixture(t);
  const emptyPath = join(f.temp, 'empty-path');
  await mkdir(emptyPath);
  const report = await inspectPlugin({ ...f.options, env: { PATH: emptyPath, Path: emptyPath } });
  assert.equal(report.ok, false);
  assert.equal(check(report, 'hook_protocol').status, 'fail');
});

test('doctor CLI launched from a copied installed cache is read-only and exits successfully', async t => {
  const f = await fixture(t, { installed: true });
  const registryPath = join(f.pluginStore, 'installed_plugins.json');
  const before = await readFile(registryPath);
  const child = spawn(process.execPath, [join(f.root, 'scripts', 'doctor.mjs'),
    '--plugin-store', f.pluginStore, '--global-rules', f.options.globalRules], {
    env: { ...process.env, ZCODE_PLUGIN_DATA: '', CLAUDE_PLUGIN_DATA: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let errors = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { errors += chunk; });
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  assert.equal(code, 0, errors);
  const report = JSON.parse(output);
  assert.equal(report.ok, true);
  assert.equal(report.installation, 'registry_verified');
  assert.equal(report.observations.directory, f.dataPath);
  assert.ok(before.equals(await readFile(registryPath)));
});
