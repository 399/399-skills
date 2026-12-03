import assert from 'node:assert/strict';
import { access, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { verifyRelease } from '../skills/gpt-with-taste-zcode/assets/zcode-market/scripts/release.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skill = join(repo, 'skills', 'gpt-with-taste-zcode');
const bundle = join(skill, 'assets', 'zcode-market');
const plugin = join(bundle, 'plugins', 'gpt-with-taste-zcode');

test('collection entry has matching metadata and no redundant Skill README', async () => {
  const text = (await readFile(join(skill, 'SKILL.md'), 'utf8')).replace(/\r\n/g, '\n');
  assert.match(text, /^---\nname: gpt-with-taste-zcode\ndescription: >-/u);
  assert.ok(text.split('\n').length < 500);
  assert.ok(text.includes('399/399-skills'));
  assert.ok(text.includes('Node.js 22+'));
  assert.ok(text.includes('当前 Explore child'));
  await assert.rejects(access(join(skill, 'README.md')), { code: 'ENOENT' });
});

test('all routed workflow and full prompt resources exist inside the Skill', async () => {
  for (const file of ['upstream/source.json', 'upstream/dist/codex/main.md',
    'upstream/dist/codex/sub.md', 'upstream/dist/codex/sub-steer.md',
    'skills/taste-setup/SKILL.md', 'skills/taste-delegate/SKILL.md',
    'scripts/main-rules.mjs', 'scripts/doctor.mjs']) {
    const actual = await realpath(join(plugin, file));
    const rel = relative(await realpath(skill), actual);
    assert.ok(rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
  }
});

test('root ZCode market resolves to the complete bundled plugin', async () => {
  const market = JSON.parse(await readFile(join(repo, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const manifest = JSON.parse(await readFile(join(plugin, '.zcode-plugin', 'plugin.json'), 'utf8'));
  assert.equal(market.name, 'taste-zcode');
  const entry = market.plugins.find(item => item.name === manifest.name);
  assert.equal(entry.version, manifest.version);
  assert.equal(await realpath(resolve(repo, entry.source)), await realpath(plugin));
});

test('bundle retains its standalone market and public release audit', async () => {
  const report = await verifyRelease(bundle);
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal(report.version, '0.2.1');
  assert.equal(report.files.length, 32);
  assert.equal(report.published, false);
});

test('repository index and CI name the real collection paths', async () => {
  const readme = await readFile(join(repo, 'README.md'), 'utf8');
  assert.ok(readme.includes('skills/gpt-with-taste-zcode/'));
  assert.ok(readme.includes('gpt-with-taste-zcode@taste-zcode'));
  assert.ok(readme.includes('Skill 本身不自动写全局规则'));
  const workflow = await readFile(join(repo, '.github/workflows/gpt-with-taste-zcode.yml'), 'utf8');
  assert.ok(workflow.includes('skills/gpt-with-taste-zcode/assets/zcode-market/plugins/gpt-with-taste-zcode'));
  assert.ok(workflow.includes('node --test tests/test_gpt_with_taste_zcode.mjs'));
});

test('upstream bytes are not subject to checkout newline conversion', async () => {
  const attributes = await readFile(join(skill, '.gitattributes'), 'utf8');
  assert.ok(attributes.includes('assets/zcode-market/plugins/gpt-with-taste-zcode/upstream/** -text'));
});
