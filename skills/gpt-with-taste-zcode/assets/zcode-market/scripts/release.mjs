import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pluginPath = 'plugins/gpt-with-taste-zcode';
const rootFiles = ['README.md', 'LICENSE', '.gitignore', '.claude-plugin/marketplace.json',
  '.github/workflows/test.yml', 'scripts/release.mjs'];
const pluginFiles = ['README.md', 'config.json', 'package.json'];
const pluginDirectories = ['.zcode-plugin', 'hooks', 'scripts', 'skills', 'tests', 'upstream'];

async function checkFile(root, path) {
  const info = await lstat(path);
  const actual = await realpath(path);
  const rel = relative(await realpath(root), actual);
  if (info.isSymbolicLink() || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error('Release path escapes the repository or uses a symbolic link');
  }
  return info;
}

export async function releaseFiles(root = repositoryRoot) {
  const files = [...rootFiles, ...pluginFiles.map(file => `${pluginPath}/${file}`)];
  async function visit(path) {
    const info = await checkFile(root, join(root, path));
    if (info.isDirectory()) {
      for (const entry of (await readdir(join(root, path))).sort()) await visit(`${path}/${entry}`);
    } else if (info.isFile()) {
      const name = path.split('/').at(-1);
      if (!['.md', '.mjs', '.json'].includes(extname(path)) && !['LICENSE', 'NOTICE'].includes(name)) {
        throw new Error(`Unexpected file in plugin release tree: ${path}`);
      }
      files.push(path);
    } else throw new Error(`Unsupported release entry: ${path}`);
  }
  for (const directory of pluginDirectories) await visit(`${pluginPath}/${directory}`);
  for (const path of files) {
    const info = await checkFile(root, join(root, path));
    if (!info.isFile()) throw new Error(`Release entry is not a file: ${path}`);
  }
  return [...new Set(files)].sort();
}

export async function verifyRelease(root = repositoryRoot) {
  const files = await releaseFiles(root);
  const failures = [];
  const patterns = [
    ['personal_home_path', /\/(?:Users|home)\/[^\s/"'`]+/u],
    ['windows_user_path', /\b[A-Za-z]:[\\/]Users[\\/][^\s\\/"']+/u],
    ['private_workspace_path', /workspace[\\/]\d{10,}-[a-f0-9-]{20,}/u],
    ['private_key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u],
    ['github_credential', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/u],
    ['feishu_user_identity', /\bou_[a-f0-9]{32}\b/u],
  ];
  for (const path of files) {
    const text = await readFile(join(root, path), 'utf8');
    for (const [kind, pattern] of patterns) {
      if (pattern.test(text)) failures.push({ path, kind });
    }
    if (/(?:^|\/)(?:node_modules|sessions|receipts|cache|\.zcode|\.agents)(?:\/|$)/u.test(path) ||
        /\.(?:bak|tmp|jsonl|log)$/u.test(path)) failures.push({ path, kind: 'runtime_or_private_file' });
  }
  const manifest = JSON.parse(await readFile(join(root, pluginPath, '.zcode-plugin', 'plugin.json'), 'utf8'));
  const pkg = JSON.parse(await readFile(join(root, pluginPath, 'package.json'), 'utf8'));
  const market = JSON.parse(await readFile(join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const entry = market.plugins.find(item => item.name === manifest.name);
  if (market.name !== 'taste-zcode' || manifest.name !== 'gpt-with-taste-zcode' || pkg.name !== manifest.name ||
      pkg.version !== manifest.version || entry?.version !== manifest.version || entry?.source !== `./${pluginPath}`) {
    failures.push({ kind: 'marketplace_or_version_mismatch' });
  }
  const source = JSON.parse(await readFile(join(root, pluginPath, 'upstream', 'source.json'), 'utf8'));
  const recipe = JSON.parse(await readFile(join(root, pluginPath, 'upstream', 'recipe', 'manifest.json'), 'utf8'));
  if (!/^[a-f0-9]{40}$/u.test(source.commit) || source.version !== recipe.version) failures.push({ kind: 'upstream_provenance_invalid' });
  for (const path of source.files) {
    if (!files.includes(`${pluginPath}/upstream/${path}`)) failures.push({ kind: 'upstream_asset_missing', path });
  }
  return { ok: failures.length === 0, version: manifest.version, market: market.name,
    pluginId: `${manifest.name}@${market.name}`, files, failures,
    upstreamVerification: 'pinned_provenance_and_presence_not_remote_byte_comparison',
    published: false };
}

export async function exportRelease({ root = repositoryRoot, output } = {}) {
  const report = await verifyRelease(root);
  if (!report.ok) throw new Error('Release audit failed; export refused');
  const target = resolve(output ?? join(root, 'dist', `gpt-with-taste-zcode-${report.version}`));
  const rel = relative(target, root);
  const pluginRelative = relative(resolve(root, pluginPath), target);
  const withinPlugin = pluginRelative !== '..' && !pluginRelative.startsWith(`..${sep}`) && !isAbsolute(pluginRelative);
  if (withinPlugin || target === resolve(root) || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))) {
    throw new Error('Export directory cannot contain the source repository');
  }
  await mkdir(dirname(target), { recursive: true });
  await mkdir(target);
  for (const path of report.files) {
    await mkdir(dirname(join(target, path)), { recursive: true });
    await copyFile(join(root, path), join(target, path), constants.COPYFILE_EXCL);
  }
  return { ...report, output: target };
}

async function main() {
  const [command = 'check'] = process.argv.slice(2);
  if (!['check', 'export'].includes(command) || process.argv.length > 3) throw new Error('Usage: node scripts/release.mjs [check|export]');
  const report = command === 'export' ? await exportRelease() : await verifyRelease();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
