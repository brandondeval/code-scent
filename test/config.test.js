import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../src/config.js';

test('merges user rule thresholds with defaults', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'code-scent-config-'));
  try {
    await fs.writeFile(path.join(directory, 'code-scent.config.mjs'), `export default {
      failOn: 'error',
      rules: { 'long-function': { maxLines: 80 }, loops: { enabled: false } }
    };`);
    const { config, path: configPath } = await loadConfig(directory);
    assert.ok(configPath.endsWith('code-scent.config.mjs'));
    assert.equal(config.failOn, 'error');
    assert.equal(config.rules['long-function'].maxLines, 80);
    assert.equal(config.rules['long-function'].enabled, true);
    assert.equal(config.rules.loops.enabled, false);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
