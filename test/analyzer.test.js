import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyze, defaultConfig, smellCatalog } from '../src/index.js';

async function withProject(files, callback) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'code-scent-'));
  try {
    await Promise.all(Object.entries(files).map(async ([name, source]) => {
      const filename = path.join(directory, name);
      await fs.mkdir(path.dirname(filename), { recursive: true });
      await fs.writeFile(filename, source);
    }));
    return await callback(directory);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('catalog contains all 24 second-edition smell names', () => {
  assert.equal(smellCatalog.length, 24);
  assert.ok(smellCatalog.some((smell) => smell.name === 'Mysterious Name'));
  assert.ok(smellCatalog.some((smell) => smell.name === 'Comments'));
});

test('detects local structural smells with source locations', async () => {
  await withProject({
    'sample.ts': `
      let sharedState = 0;
      export function ship(a: string, b: number, c: boolean, d: string, e: number) {
        a = a.trim();
        sharedState++;
        sharedState++;
        sharedState++;
        sharedState++;
        return customer.account.profile.address.city.name;
      }
    `
  }, async (cwd) => {
    const result = await analyze(['sample.ts'], { cwd, config: defaultConfig });
    const ids = new Set(result.findings.map((finding) => finding.ruleId));
    assert.ok(ids.has('global-data'));
    assert.ok(ids.has('long-parameter-list'));
    assert.ok(ids.has('primitive-obsession'));
    assert.ok(ids.has('mutable-data'));
    assert.ok(ids.has('message-chains'));
    assert.ok(result.findings.every((finding) => finding.line > 0 && finding.column > 0));
  });
});

test('detects exact duplicated functions and repeated parameter groups', async () => {
  const body = `{
    const subtotal = price * quantity;
    const tax = subtotal * taxRate;
    const shipping = quantity * 2;
    const total = subtotal + tax + shipping;
    return Math.round(total);
  }`;
  await withProject({
    'one.js': `export function first(price, quantity, taxRate) ${body}`,
    'two.js': `export function second(price, quantity, taxRate) ${body}`
  }, async (cwd) => {
    const result = await analyze(['one.js', 'two.js'], { cwd, config: defaultConfig });
    assert.equal(result.findings.filter((finding) => finding.ruleId === 'duplicated-code').length, 2);
    assert.equal(result.findings.filter((finding) => finding.ruleId === 'data-clumps').length, 2);
  });
});

test('reports syntax failures as findings rather than crashing the run', async () => {
  await withProject({ 'broken.js': 'export function nope( {' }, async (cwd) => {
    const result = await analyze(['broken.js'], { cwd, config: defaultConfig });
    assert.equal(result.findings[0].severity, 'error');
    assert.equal(result.findings[0].ruleId, 'parse-error');
  });
});
