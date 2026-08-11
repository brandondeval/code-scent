import fs from 'node:fs/promises';
import path from 'node:path';

const supportedExtension = /\.(?:js|cjs|mjs|jsx|ts|cts|mts|tsx)$/i;

async function statOrNull(filename) {
  try {
    return await fs.stat(filename);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function walkDirectory(directory, excluded, files) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  await Promise.all(entries.map(async (entry) => {
    if (excluded.has(entry.name)) return;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return walkDirectory(absolute, excluded, files);
    if (entry.isFile() && supportedExtension.test(entry.name)) files.push(absolute);
  }));
}

export async function discoverFiles(inputs, cwd, config) {
  const roots = inputs.length ? inputs : ['src'];
  const excluded = new Set(config.exclude ?? []);
  const files = [];

  for (const input of roots) {
    const absolute = path.resolve(cwd, input);
    const stats = await statOrNull(absolute);
    if (!stats) throw new Error(`Source path not found: ${input}`);
    if (stats.isDirectory()) await walkDirectory(absolute, excluded, files);
    else if (stats.isFile() && supportedExtension.test(absolute)) files.push(absolute);
  }

  return [...new Set(files)].sort();
}
