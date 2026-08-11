import { isFunction, lineCount, nearest, parseSource, propertyName, sourceFor, walk } from './ast.js';
import { createFinding } from './finding.js';

const statementTypes = /(?:Statement|Declaration)$/;
const loopTypes = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const primitiveTypes = new Set(['TSStringKeyword', 'TSNumberKeyword', 'TSBooleanKeyword', 'TSBigIntKeyword', 'TSSymbolKeyword']);
const harmlessShortNames = new Set(['i', 'j', 'k', 'x', 'y', 'z', 'e', 'id', 'db', 'fs', 'fn', 'cb', 'ui']);
const suspiciousNames = new Set(['foo', 'bar', 'baz', 'data', 'info', 'obj', 'object', 'thing', 'stuff', 'temp', 'tmp', 'value', 'val']);
const commonGlobals = new Set(['console', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Date', 'Promise', 'Reflect', 'process']);

function rule(config, id) {
  return config.rules[id] ?? { enabled: false };
}

function functionName(node, ancestors) {
  if (node.id?.name) return node.id.name;
  const key = propertyName(node.key);
  if (key) return key;
  const parent = ancestors.at(-1);
  if (parent?.type === 'VariableDeclarator') return propertyName(parent.id) ?? '<anonymous>';
  if (parent?.type === 'ObjectProperty') return propertyName(parent.key) ?? '<anonymous>';
  return '<anonymous>';
}

function parameterName(param) {
  if (!param) return null;
  if (param.type === 'Identifier') return param.name;
  if (param.type === 'AssignmentPattern') return parameterName(param.left);
  if (param.type === 'RestElement') return parameterName(param.argument);
  if (param.type === 'TSParameterProperty') return parameterName(param.parameter);
  return null;
}

function countStatements(node) {
  let count = 0;
  walk(node, (child, ancestors) => {
    if (child !== node && isFunction(child)) return;
    const nestedFunction = nearest(ancestors, (ancestor) => ancestor !== node && isFunction(ancestor));
    if (!nestedFunction && statementTypes.test(child.type)) count += 1;
  });
  return count;
}

function memberRoot(node) {
  let current = node;
  while (current?.type === 'MemberExpression' || current?.type === 'OptionalMemberExpression') current = current.object;
  if (current?.type === 'CallExpression' || current?.type === 'OptionalCallExpression') return memberRoot(current.callee);
  return current?.type === 'Identifier' || current?.type === 'ThisExpression' ? current : null;
}

function chainDepth(node) {
  if (!node) return 0;
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') return 1 + chainDepth(node.object);
  if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') return chainDepth(node.callee);
  return 0;
}

function isOutermostMember(node, ancestors) {
  const parent = ancestors.at(-1);
  if (!parent) return true;
  return !(
    (parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') && parent.object === node
  ) && !(
    (parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') && parent.callee === node
  );
}

function isSimpleDelegate(method) {
  const statements = method.body?.body ?? [];
  if (statements.length !== 1) return false;
  const expression = statements[0].type === 'ReturnStatement' ? statements[0].argument : statements[0].expression;
  if (expression?.type !== 'CallExpression' && expression?.type !== 'OptionalCallExpression') return false;
  const callee = expression.callee;
  return callee?.type === 'MemberExpression' || callee?.type === 'OptionalMemberExpression';
}

function isGetterSetterLike(method) {
  if (method.kind === 'get' || method.kind === 'set') return true;
  const statements = method.body?.body ?? [];
  if (statements.length !== 1) return false;
  const statement = statements[0];
  if (statement.type === 'ReturnStatement') return statement.argument?.type === 'MemberExpression' && statement.argument.object?.type === 'ThisExpression';
  if (statement.type === 'ExpressionStatement' && statement.expression?.type === 'AssignmentExpression') {
    return statement.expression.left?.type === 'MemberExpression' && statement.expression.left.object?.type === 'ThisExpression';
  }
  return false;
}

function primitiveAnnotation(param) {
  let candidate = param;
  if (candidate?.type === 'TSParameterProperty') candidate = candidate.parameter;
  if (candidate?.type === 'AssignmentPattern') candidate = candidate.left;
  if (candidate?.type === 'RestElement') candidate = candidate.argument;
  return candidate?.typeAnnotation?.typeAnnotation?.type;
}

function normalizeDuplicateBody(source, node) {
  const body = node.body?.type === 'BlockStatement' ? sourceFor(source, node.body) : sourceFor(source, node);
  return body
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function looksLikeCommentedCode(value) {
  const text = value.trim();
  if (text.length < 12) return false;
  return /(?:\b(?:const|let|var|function|class|return|if|for|while|import|export)\b.*[;{]|=>|\w+\s*\([^)]*\)\s*;)/.test(text);
}

export function analyzeFile({ file, source, config }) {
  const findings = [];
  let ast;
  try {
    ast = parseSource(source, file);
  } catch (error) {
    return {
      file,
      findings: [createFinding('parse-error', file, { loc: error.loc ? { start: error.loc } : undefined }, error.message, 'Fix the syntax error or exclude this file.', 'error')],
      facts: { functions: [], switches: [], identifiers: [], classes: [] }
    };
  }

  const functions = [];
  const classes = [];
  const switches = [];
  const nameOccurrences = new Map();
  const mutations = new Map();
  const foreignAccesses = new Map();
  const privateForeignAccesses = new Map();
  const reportedChains = new Set();

  walk(ast, (node, ancestors) => {
    const parent = ancestors.at(-1);
    const enclosingFunction = nearest(ancestors, isFunction);

    if (isFunction(node)) {
      const name = functionName(node, ancestors);
      const parameters = (node.params ?? []).map(parameterName).filter(Boolean);
      const fact = {
        node,
        name,
        parameters,
        lines: lineCount(node),
        statements: countStatements(node.body ?? node),
        normalizedBody: normalizeDuplicateBody(source, node)
      };
      functions.push(fact);

      const longRule = rule(config, 'long-function');
      if (longRule.enabled && (fact.lines > longRule.maxLines || fact.statements > longRule.maxStatements)) {
        findings.push(createFinding('long-function', file, node,
          `${name} spans ${fact.lines} lines and ${fact.statements} statements.`,
          'Extract cohesive steps into well-named functions.'));
      }

      const paramsRule = rule(config, 'long-parameter-list');
      if (paramsRule.enabled && parameters.length > paramsRule.maxParameters) {
        findings.push(createFinding('long-parameter-list', file, node,
          `${name} declares ${parameters.length} parameters (limit: ${paramsRule.maxParameters}).`,
          'Group related values into a parameter object or preserve a whole object.'));
      }

      const primitiveRule = rule(config, 'primitive-obsession');
      const primitiveCount = (node.params ?? []).filter((param) => primitiveTypes.has(primitiveAnnotation(param))).length;
      if (primitiveRule.enabled && primitiveCount >= primitiveRule.minPrimitiveParameters) {
        findings.push(createFinding('primitive-obsession', file, node,
          `${name} models a concept with ${primitiveCount} primitive-typed parameters.`,
          'Introduce a domain object or parameter object for values that belong together.'));
      }
    }

    if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      const name = node.id?.name ?? '<anonymous class>';
      const members = node.body?.body ?? [];
      const methods = members.filter((member) => ['ClassMethod', 'ClassPrivateMethod'].includes(member.type) && member.kind !== 'constructor');
      const fields = members.filter((member) => ['ClassProperty', 'ClassPrivateProperty', 'PropertyDefinition'].includes(member.type));
      const classFact = { node, name, methods, fields, superClass: node.superClass ? sourceFor(source, node.superClass) : null };
      classes.push(classFact);

      const largeRule = rule(config, 'large-class');
      const lines = lineCount(node);
      if (largeRule.enabled && (lines > largeRule.maxLines || methods.length > largeRule.maxMethods)) {
        findings.push(createFinding('large-class', file, node,
          `${name} spans ${lines} lines and defines ${methods.length} methods.`,
          'Extract a class around a cohesive subset of fields and behavior.'));
      }

      const middleRule = rule(config, 'middle-man');
      const delegates = methods.filter(isSimpleDelegate).length;
      if (middleRule.enabled && methods.length >= middleRule.minMethods && delegates / methods.length >= middleRule.minRatio) {
        findings.push(createFinding('middle-man', file, node,
          `${delegates} of ${methods.length} methods in ${name} only delegate.`,
          'Let callers use the delegate directly, or move real behavior onto this class.'));
      }

      const dataRule = rule(config, 'data-class');
      const dataLikeMethods = methods.filter(isGetterSetterLike).length;
      if (dataRule.enabled && fields.length + dataLikeMethods >= dataRule.minMembers && methods.length === dataLikeMethods) {
        findings.push(createFinding('data-class', file, node,
          `${name} contains data access but no detected domain behavior.`,
          'Move behavior that uses this data into the class, and reduce unnecessary accessors.'));
      }

      const refusedRule = rule(config, 'refused-bequest');
      if (refusedRule.enabled && node.superClass) {
        const rejected = methods.filter((method) => {
          const text = sourceFor(source, method);
          return /throw\s+new\s+(?:Error|TypeError)\s*\(\s*['\"](?:not (?:implemented|supported)|unsupported)/i.test(text);
        });
        if (rejected.length) {
          findings.push(createFinding('refused-bequest', file, rejected[0],
            `${name} rejects ${rejected.length} inherited operation${rejected.length === 1 ? '' : 's'}.`,
            'Replace the inheritance relationship with delegation or narrow the superclass contract.'));
        }
      }

      const temporaryRule = rule(config, 'temporary-field');
      if (temporaryRule.enabled) {
        for (const field of fields) {
          const fieldName = propertyName(field.key);
          const looksTemporary = !field.value || field.value.type === 'NullLiteral' || (field.value.type === 'Identifier' && field.value.name === 'undefined');
          if (!fieldName || !looksTemporary) continue;
          const usedBy = methods.filter((method) => sourceFor(source, method).includes(`this.${fieldName}`));
          if (usedBy.length === 1) {
            findings.push(createFinding('temporary-field', file, field,
              `${name}.${fieldName} is empty by default and used by only ${propertyName(usedBy[0].key) ?? 'one method'}.`,
              'Move the temporary state into a local variable or a dedicated method object.'));
          }
        }
      }
    }

    if (node.type === 'VariableDeclaration') {
      const logicalParent = parent?.type === 'ExportNamedDeclaration' ? ancestors.at(-2) : parent;
      const globalRule = rule(config, 'global-data');
      if (globalRule.enabled && logicalParent?.type === 'Program' && node.kind !== 'const') {
        const names = node.declarations.map((declaration) => propertyName(declaration.id)).filter(Boolean);
        findings.push(createFinding('global-data', file, node,
          `Module-scope ${node.kind} ${names.join(', ') || '<destructured value>'} is mutable.`,
          'Encapsulate access to the state or keep it inside the narrowest owning scope.'));
      }

      for (const declaration of node.declarations) {
        if (declaration.id?.type === 'Identifier') {
          const name = declaration.id.name;
          if ((name.length === 1 && !harmlessShortNames.has(name)) || suspiciousNames.has(name)) {
            const occurrences = nameOccurrences.get(name) ?? [];
            occurrences.push(declaration.id);
            nameOccurrences.set(name, occurrences);
          }
        }
      }
    }

    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') {
      if (enclosingFunction) mutations.set(enclosingFunction, (mutations.get(enclosingFunction) ?? 0) + 1);
    }

    if (node.type === 'SwitchStatement') {
      const labels = node.cases.map((caseNode) => caseNode.test ? sourceFor(source, caseNode.test).replace(/\s+/g, '') : 'default');
      if (labels.length >= 2) switches.push({ node, labels, discriminator: sourceFor(source, node.discriminant).replace(/\s+/g, '') });
    }

    if (loopTypes.has(node.type)) {
      const loopRule = rule(config, 'loops');
      if (loopRule.enabled && lineCount(node) > loopRule.maxLines) {
        findings.push(createFinding('loops', file, node,
          `This loop spans ${lineCount(node)} lines (limit: ${loopRule.maxLines}).`,
          'Consider a collection pipeline or extract the loop body into a named function.'));
      }
    }

    if ((node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') && isOutermostMember(node, ancestors)) {
      const messageRule = rule(config, 'message-chains');
      const depth = chainDepth(node);
      if (messageRule.enabled && depth > messageRule.maxDepth && !reportedChains.has(node.start)) {
        reportedChains.add(node.start);
        findings.push(createFinding('message-chains', file, node,
          `This expression navigates ${depth} object relationships.`,
          'Hide the navigation behind a method on the object that owns the relationship.'));
      }

      if (enclosingFunction) {
        const root = memberRoot(node);
        if (root?.type === 'ThisExpression') {
          const roots = foreignAccesses.get(enclosingFunction) ?? new Map();
          roots.set('this', (roots.get('this') ?? 0) + 1);
          foreignAccesses.set(enclosingFunction, roots);
        } else if (root?.type === 'Identifier' && !commonGlobals.has(root.name)) {
          const roots = foreignAccesses.get(enclosingFunction) ?? new Map();
          roots.set(root.name, (roots.get(root.name) ?? 0) + 1);
          foreignAccesses.set(enclosingFunction, roots);

          const memberName = propertyName(node.property);
          if (memberName?.startsWith('_')) {
            privateForeignAccesses.set(enclosingFunction, (privateForeignAccesses.get(enclosingFunction) ?? 0) + 1);
          }
        }
      }
    }
  });

  const mutableRule = rule(config, 'mutable-data');
  if (mutableRule.enabled) {
    for (const [node, count] of mutations) {
      if (count > mutableRule.maxMutations) {
        findings.push(createFinding('mutable-data', file, node,
          `${functionName(node, [])} performs ${count} assignments or updates.`,
          'Reduce mutation by deriving new values, splitting phases, or narrowing state ownership.'));
      }
    }
  }

  const nameRule = rule(config, 'mysterious-name');
  if (nameRule.enabled) {
    for (const [name, nodes] of nameOccurrences) {
      if (nodes.length >= nameRule.minOccurrences) {
        findings.push(createFinding('mysterious-name', file, nodes[0],
          `The low-information name “${name}” is declared ${nodes.length} times in this file.`,
          'Rename it to communicate its role in the domain or computation.'));
      }
    }
  }

  const featureRule = rule(config, 'feature-envy');
  const insiderRule = rule(config, 'insider-trading');
  for (const fact of functions) {
    const roots = foreignAccesses.get(fact.node) ?? new Map();
    const [root, count] = [...roots.entries()].filter(([name]) => name !== 'this').sort((a, b) => b[1] - a[1])[0] ?? [];
    const ownCount = roots.get('this') ?? 0;
    const isMethod = fact.node.type === 'ClassMethod' || fact.node.type === 'ClassPrivateMethod';
    if (featureRule.enabled && isMethod && count >= featureRule.minForeignAccesses && count > ownCount) {
      findings.push(createFinding('feature-envy', file, fact.node,
        `${fact.name} reaches into “${root}” ${count} times.`,
        `Consider moving this behavior closer to ${root}.`));
    }
    const privateCount = privateForeignAccesses.get(fact.node) ?? 0;
    if (insiderRule.enabled && privateCount >= insiderRule.minAccesses) {
      findings.push(createFinding('insider-trading', file, fact.node,
        `${fact.name} reaches into another object’s private-looking members ${privateCount} times.`,
        'Expose a meaningful operation instead of sharing internal details.'));
    }
  }

  const commentsRule = rule(config, 'comments');
  if (commentsRule.enabled) {
    for (const comment of ast.comments ?? []) {
      if (looksLikeCommentedCode(comment.value)) {
        findings.push(createFinding('comments', file, comment,
          'This comment looks like disabled code.',
          'Delete dead code; version control can recover it if needed.'));
      }
    }
  }

  return { file, findings, facts: { functions, switches, classes } };
}
