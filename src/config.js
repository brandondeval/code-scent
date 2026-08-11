import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const defaultConfig = Object.freeze({
  exclude: ['node_modules', 'dist', 'build', 'coverage', '.git', '.next', '.nuxt', '.output'],
  failOn: 'warning',
  format: 'pretty',
  rules: {
    'mysterious-name': { enabled: true, minOccurrences: 2 },
    'duplicated-code': { enabled: true, minLines: 5, minCharacters: 100 },
    'long-function': { enabled: true, maxLines: 45, maxStatements: 30 },
    'long-parameter-list': { enabled: true, maxParameters: 4 },
    'global-data': { enabled: true },
    'mutable-data': { enabled: true, maxMutations: 4 },
    'feature-envy': { enabled: true, minForeignAccesses: 5 },
    'data-clumps': { enabled: true, minParameters: 3, minOccurrences: 2 },
    'primitive-obsession': { enabled: true, minPrimitiveParameters: 4 },
    'repeated-switches': { enabled: true, minOccurrences: 2 },
    loops: { enabled: true, maxLines: 15 },
    'temporary-field': { enabled: true },
    'message-chains': { enabled: true, maxDepth: 4 },
    'middle-man': { enabled: true, minMethods: 3, minRatio: 0.7 },
    'insider-trading': { enabled: true, minAccesses: 2 },
    'large-class': { enabled: true, maxLines: 250, maxMethods: 12 },
    'data-class': { enabled: true, minMembers: 3 },
    'refused-bequest': { enabled: true },
    comments: { enabled: true }
  }
});

export function defineConfig(config) {
  return config;
}

function mergeConfig(base, override = {}) {
  return {
    ...base,
    ...override,
    exclude: override.exclude ?? base.exclude,
    rules: Object.fromEntries(
      [...new Set([...Object.keys(base.rules), ...Object.keys(override.rules ?? {})])]
        .map((id) => [id, { ...(base.rules[id] ?? {}), ...(override.rules?.[id] ?? {}) }])
    )
  };
}

export async function loadConfig(cwd, explicitPath) {
  const candidates = explicitPath
    ? [path.resolve(cwd, explicitPath)]
    : ['code-scent.config.js', 'code-scent.config.mjs', 'code-scent.config.cjs', 'code-scent.config.json']
        .map((name) => path.join(cwd, name));

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
    } catch {
      continue;
    }

    let loaded;
    if (candidate.endsWith('.json')) {
      loaded = JSON.parse(await fs.readFile(candidate, 'utf8'));
    } else {
      const module = await import(`${pathToFileURL(candidate).href}?t=${Date.now()}`);
      loaded = module.default ?? module;
    }
    return { config: mergeConfig(defaultConfig, loaded), path: candidate };
  }

  if (explicitPath) throw new Error(`Config file not found: ${explicitPath}`);
  return { config: mergeConfig(defaultConfig), path: null };
}
