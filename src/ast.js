import { parse } from '@babel/parser';

const metadataKeys = new Set([
  'loc', 'start', 'end', 'extra', 'leadingComments', 'innerComments', 'trailingComments',
  'comments', 'tokens', 'errors'
]);

export function parseSource(source, filename) {
  const isTypeScript = /\.(?:cts|mts|ts|tsx)$/i.test(filename);
  const isJsx = /\.(?:jsx|tsx)$/i.test(filename);
  const plugins = [
    'decorators-legacy',
    'importAttributes',
    'explicitResourceManagement',
    ...(isTypeScript ? ['typescript'] : []),
    ...(isJsx ? ['jsx'] : [])
  ];

  return parse(source, {
    sourceType: 'unambiguous',
    sourceFilename: filename,
    allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: true,
    errorRecovery: false,
    plugins
  });
}

export function walk(node, visitor, ancestors = []) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') visitor(node, ancestors);
  const nextAncestors = typeof node.type === 'string' ? [...ancestors, node] : ancestors;

  for (const [key, value] of Object.entries(node)) {
    if (metadataKeys.has(key) || key === 'type') continue;
    if (Array.isArray(value)) {
      for (const child of value) walk(child, visitor, nextAncestors);
    } else if (value && typeof value === 'object') {
      walk(value, visitor, nextAncestors);
    }
  }
}

export function isFunction(node) {
  return ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod'].includes(node?.type);
}

export function lineCount(node) {
  return node?.loc ? node.loc.end.line - node.loc.start.line + 1 : 0;
}

export function sourceFor(source, node) {
  return Number.isInteger(node?.start) && Number.isInteger(node?.end) ? source.slice(node.start, node.end) : '';
}

export function propertyName(node) {
  if (!node) return null;
  if (node.type === 'Identifier' || node.type === 'PrivateName') return node.name ?? node.id?.name ?? null;
  if (['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(node.type)) return String(node.value);
  return null;
}

export function nearest(ancestors, predicate) {
  for (let index = ancestors.length - 1; index >= 0; index -= 1) {
    if (predicate(ancestors[index])) return ancestors[index];
  }
  return null;
}
