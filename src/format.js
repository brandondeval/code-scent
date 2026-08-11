import path from 'node:path';

const ansiPattern = /\u001b\[[0-9;]*m/g;

function colors(enabled) {
  const wrap = (code) => (value) => enabled ? `\u001b[${code}m${value}\u001b[0m` : String(value);
  return {
    bold: wrap(1), dim: wrap(2), red: wrap(31), yellow: wrap(33), cyan: wrap(36), green: wrap(32)
  };
}

export function formatPretty(result, { cwd, color = true, elapsedMs = 0 } = {}) {
  const c = colors(color);
  const lines = [];
  let currentFile = null;

  for (const finding of result.findings) {
    if (finding.file !== currentFile) {
      if (lines.length) lines.push('');
      currentFile = finding.file;
      lines.push(c.bold(path.relative(cwd, path.resolve(cwd, finding.file)) || finding.file));
    }
    const severity = finding.severity === 'error' ? c.red('error') : c.yellow('warn ');
    lines.push(`  ${c.dim(`${finding.line}:${finding.column}`)}  ${severity}  ${finding.message}  ${c.cyan(finding.ruleId)}`);
    lines.push(`         ${c.dim(`↳ ${finding.suggestion}`)}`);
  }

  if (result.findings.length) lines.push('');
  const errors = result.findings.filter((finding) => finding.severity === 'error').length;
  const warnings = result.findings.length - errors;
  const status = result.findings.length ? c.yellow('Smells detected') : c.green('No detectable smells');
  lines.push(`${status} ${c.dim(`· ${result.files} file${result.files === 1 ? '' : 's'} · ${warnings} warning${warnings === 1 ? '' : 's'} · ${errors} error${errors === 1 ? '' : 's'} · ${elapsedMs}ms`)}`);
  return lines.join('\n');
}

export function formatJson(result) {
  return JSON.stringify(result, null, 2);
}

export function visibleLength(value) {
  return value.replace(ansiPattern, '').length;
}
