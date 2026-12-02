import { access, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

function inside(root, path) {
  const rel = relative(root, path);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function catalogPath(root, explicitPath, fallbackRoot) {
  if (explicitPath) return resolve(explicitPath);
  const roots = fallbackRoot ? [root, fallbackRoot] : [root];
  const candidates = roots.flatMap(directory => [join(directory, '.claude-plugin', 'marketplace.json'),
    join(directory, 'marketplace.json')]);
  for (const path of candidates) {
    try {
      await access(path);
      return path;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  throw new Error(`Marketplace catalog not found under ${root}`);
}

export async function locateDoctor(root, manifest, {
  pluginStore = join(homedir(), '.zcode', 'cli', 'plugins'), marketplacePath,
} = {}) {
  const actualRoot = await realpath(root);
  const store = await realpath(pluginStore).catch(error => {
    if (error.code === 'ENOENT') return resolve(pluginStore);
    throw error;
  });
  const cacheRoot = join(store, 'cache');
  if (!inside(cacheRoot, actualRoot)) {
    const parent = dirname(actualRoot);
    const repository = basename(parent) === 'plugins' ? dirname(parent) : undefined;
    return { layout: 'source', root: actualRoot,
      marketplacePath: await catalogPath(parent, marketplacePath, repository) };
  }
  const parts = relative(cacheRoot, actualRoot).split(sep);
  if (parts.length !== 3 || parts.some(part => !/^[a-zA-Z0-9._-]+$/u.test(part))) {
    throw new Error('Unrecognized installed cache layout');
  }
  const [marketplace, pluginName, version] = parts;
  if (pluginName !== manifest.name || version !== manifest.version) {
    throw new Error('Installed cache identity/version mismatch');
  }
  const registryPath = join(store, 'installed_plugins.json');
  const registry = JSON.parse(await readFile(registryPath, 'utf8'));
  if (!Array.isArray(registry.plugins)) throw new Error('Invalid plugin installation registry');
  const matches = [];
  for (const entry of registry.plugins) {
    if (entry.name !== manifest.name || entry.marketplace !== marketplace || typeof entry.installPath !== 'string') continue;
    const actual = await realpath(entry.installPath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (actual === actualRoot) matches.push(entry);
  }
  const entry = matches.length === 1 ? matches[0] : null;
  const pluginId = `${manifest.name}@${marketplace}`;
  if (!entry || entry.id !== pluginId || entry.version !== manifest.version) {
    throw new Error('Installed plugin registration does not match this cache');
  }
  return { layout: 'installed_cache', root: actualRoot, registryPath, pluginId,
    marketplace, installedVersion: entry.version,
    marketplacePath: await catalogPath(join(store, 'marketplaces', marketplace), marketplacePath),
    dataPath: join(store, 'data', pluginId) };
}

export async function inspectCatalog(locations, manifest) {
  const path = locations.marketplacePath;
  const root = basename(dirname(path)) === '.claude-plugin' ? dirname(dirname(path)) : dirname(path);
  const catalog = JSON.parse(await readFile(path, 'utf8'));
  if (typeof catalog.name !== 'string' || !Array.isArray(catalog.plugins)) throw new Error('Invalid marketplace catalog');
  if (locations.marketplace && catalog.name !== locations.marketplace) throw new Error('Registered marketplace identity mismatch');
  const entries = catalog.plugins.filter(entry => entry.name === manifest.name);
  const entry = entries.length === 1 ? entries[0] : null;
  if (!entry || typeof entry.source !== 'string' || isAbsolute(entry.source) ||
      typeof entry.version !== 'string' || !entry.version) throw new Error('Invalid plugin listing');
  const source = await realpath(resolve(root, entry.source));
  if (!inside(await realpath(root), source)) throw new Error('Marketplace source escapes its root');
  if (locations.layout === 'source') {
    if (source !== locations.root || entry.version !== manifest.version) throw new Error('Marketplace source/version mismatch');
  } else {
    const published = JSON.parse(await readFile(join(source, '.zcode-plugin', 'plugin.json'), 'utf8'));
    if (published.name !== manifest.name || published.version !== entry.version) throw new Error('Marketplace listing/source mismatch');
  }
  return { marketName: catalog.name, pluginId: `${manifest.name}@${catalog.name}`,
    catalogPath: path, catalogVersion: entry.version,
    versionRelation: entry.version === manifest.version ? 'same' : 'catalog_differs_from_installed',
    sourcePath: source };
}
