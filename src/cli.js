import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { smellCatalog } from './catalog.js';
import { loadConfig } from './config.js';
import { discoverFiles } from './discover.js';
import { formatJson, formatPretty } from './format.js';
import { analyze } from './index.js';

const packageJson = JSON.parse(await fsPromises.readFile(new URL('../package.json', import.meta.url), 'utf8'));

const help = `
code-scent ${packageJson.version}

Detect code smells in JavaScript and TypeScript.

Usage:
  code-scent [paths...] [options]

Examples:
  code-scent
  code-scent src packages/core
  code-scent src --watch
  code-scent . --format json --fail-on error

Options:
  -w, --watch              Re-run when source files change
  -c, --config <file>      Use a specific config file
  -f, --format <format>    Output format: pretty or json
      --fail-on <level>    Exit failure threshold: warning, error, or never
      --max-warnings <n>   Fail when warning count exceeds n
      --rule <id=value>    Enable or disable a rule (repeatable)
      --list-smells        Print the Fowler smell catalog and detection level
      --no-color           Disable ANSI colors
  -v, --version            Print the version
  -h, --help               Print this help
`;

function valueAfter(args, index, option) {
  const value = args[index + 1];
  if (!value || value.startsWith('-')) throw new Error(`${option} requires a value.`);
  return value;
}

function parseArgs(args) {
  const options = { paths: [], rules: [], color: process.stdout.isTTY };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--') {
      options.paths.push(...args.slice(index + 1));
      break;
    }
    if (!argument.startsWith('-')) { options.paths.push(argument); continue; }
    if (argument === '-w' || argument === '--watch') options.watch = true;
    else if (argument === '--no-color') options.color = false;
    else if (argument === '--list-smells') options.listSmells = true;
    else if (argument === '-h' || argument === '--help') options.help = true;
    else if (argument === '-v' || argument === '--version') options.version = true;
    else if (argument === '-c' || argument === '--config') options.config = valueAfter(args, index++, argument);
    else if (argument === '-f' || argument === '--format') options.format = valueAfter(args, index++, argument);
    else if (argument === '--fail-on') options.failOn = valueAfter(args, index++, argument);
    else if (argument === '--max-warnings') options.maxWarnings = Number(valueAfter(args, index++, argument));
    else if (argument === '--rule') options.rules.push(valueAfter(args, index++, argument));
    else throw new Error(`Unknown option: ${argument}`);
  }
  return options;
}

function applyCliOptions(config, options) {
  const next = {
    ...config,
    format: options.format ?? config.format,
    failOn: options.failOn ?? config.failOn,
    rules: Object.fromEntries(Object.entries(config.rules).map(([id, value]) => [id, { ...value }]))
  };
  if (!['pretty', 'json'].includes(next.format)) throw new Error(`Unknown format: ${next.format}`);
  if (!['warning', 'error', 'never'].includes(next.failOn)) throw new Error(`Unknown fail-on level: ${next.failOn}`);
  if (options.maxWarnings !== undefined && (!Number.isInteger(options.maxWarnings) || options.maxWarnings < 0)) {
    throw new Error('--max-warnings must be a non-negative integer.');
  }
  for (const setting of options.rules) {
    const [id, rawValue] = setting.split('=');
    if (!next.rules[id]) throw new Error(`Unknown rule: ${id}`);
    if (!['on', 'off', 'true', 'false'].includes(rawValue)) throw new Error(`Rule value must be on or off: ${setting}`);
    next.rules[id].enabled = rawValue === 'on' || rawValue === 'true';
  }
  return next;
}

function shouldFail(result, config, maxWarnings) {
  const errors = result.findings.filter((finding) => finding.severity === 'error').length;
  const warnings = result.findings.length - errors;
  if (Number.isInteger(maxWarnings) && warnings > maxWarnings) return true;
  if (config.failOn === 'warning') return result.findings.length > 0;
  if (config.failOn === 'error') return errors > 0;
  return false;
}

function listSmells() {
  const labels = { heuristic: 'static heuristic', history: 'needs history', review: 'manual review' };
  console.log(smellCatalog.map((smell) => `${smell.name.padEnd(48)} ${labels[smell.detection]}`).join('\n'));
}

async function execute(options, cwd, config, { watching = false } = {}) {
  const started = performance.now();
  const files = await discoverFiles(options.paths, cwd, config);
  const result = await analyze(files, { cwd, config });
  const elapsedMs = Math.round(performance.now() - started);
  if (watching && config.format === 'pretty') process.stdout.write('\x1Bc');
  const output = config.format === 'json'
    ? formatJson({ ...result, elapsedMs })
    : formatPretty(result, { cwd, color: options.color, elapsedMs });
  console.log(output);
  process.exitCode = shouldFail(result, config, options.maxWarnings) ? 1 : 0;
}

async function watch(options, cwd, config) {
  await execute(options, cwd, config, { watching: true });
  const roots = options.paths.length ? options.paths : ['src'];
  const watchers = [];
  let timer;
  let running = false;
  let queued = false;

  const rerun = async () => {
    if (running) { queued = true; return; }
    running = true;
    try { await execute(options, cwd, config, { watching: true }); }
    catch (error) { console.error(`code-scent: ${error.message}`); }
    finally {
      running = false;
      if (queued) { queued = false; void rerun(); }
    }
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void rerun(), 100);
  };

  for (const root of roots) {
    const absolute = path.resolve(cwd, root);
    const stats = await fsPromises.stat(absolute);
    const target = stats.isDirectory() ? absolute : path.dirname(absolute);
    try { watchers.push(fs.watch(target, { recursive: true }, schedule)); }
    catch { watchers.push(fs.watch(target, schedule)); }
  }
  console.log('\nWatching for changes. Press Ctrl+C to stop.');
  await new Promise((resolve) => process.once('SIGINT', resolve));
  watchers.forEach((watcher) => watcher.close());
}

export async function runCli(args, { cwd = process.cwd() } = {}) {
  const options = parseArgs(args);
  if (options.help) { console.log(help.trim()); return; }
  if (options.version) { console.log(packageJson.version); return; }
  if (options.listSmells) { listSmells(); return; }
  const loaded = await loadConfig(cwd, options.config);
  const config = applyCliOptions(loaded.config, options);
  if (options.watch) await watch(options, cwd, config);
  else await execute(options, cwd, config);
}
