import fs from 'node:fs/promises';
import path from 'node:path';
import { analyzeFile } from './analyze-file.js';
import { analyzeProject } from './analyze-project.js';
import { defaultConfig } from './config.js';

export { defineConfig, defaultConfig, loadConfig } from './config.js';
export { smellCatalog } from './catalog.js';

export async function analyze(files, options = {}) {
  const config = options.config ?? defaultConfig;
  const cwd = options.cwd ?? process.cwd();
  const results = await Promise.all(files.map(async (filename) => {
    const absolute = path.resolve(cwd, filename);
    const source = await fs.readFile(absolute, 'utf8');
    return analyzeFile({ file: path.relative(cwd, absolute) || path.basename(absolute), source, config });
  }));
  return { files: results.length, findings: analyzeProject(results, config) };
}
