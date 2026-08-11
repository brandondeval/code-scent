import { createFinding } from './finding.js';

function enabled(config, id) {
  return config.rules[id]?.enabled;
}

export function analyzeProject(results, config) {
  const findings = results.flatMap((result) => result.findings);

  if (enabled(config, 'duplicated-code')) {
    const duplicateRule = config.rules['duplicated-code'];
    const groups = new Map();
    for (const result of results) {
      for (const fact of result.facts.functions) {
        if (fact.lines < duplicateRule.minLines || fact.normalizedBody.length < duplicateRule.minCharacters) continue;
        const occurrences = groups.get(fact.normalizedBody) ?? [];
        occurrences.push({ result, fact });
        groups.set(fact.normalizedBody, occurrences);
      }
    }
    for (const occurrences of groups.values()) {
      if (occurrences.length < 2) continue;
      const locations = occurrences.map(({ result, fact }) => `${result.file}:${fact.node.loc?.start.line ?? 1}`);
      for (const { result, fact } of occurrences) {
        const others = locations.filter((location) => !location.startsWith(`${result.file}:${fact.node.loc?.start.line ?? 1}`));
        findings.push(createFinding('duplicated-code', result.file, fact.node,
          `${fact.name} duplicates a function body found at ${others.join(', ')}.`,
          'Extract the shared behavior and give it one source of truth.'));
      }
    }
  }

  if (enabled(config, 'data-clumps')) {
    const clumpRule = config.rules['data-clumps'];
    const groups = new Map();
    for (const result of results) {
      for (const fact of result.facts.functions) {
        if (fact.parameters.length < clumpRule.minParameters) continue;
        const key = [...fact.parameters].sort().join('|');
        const occurrences = groups.get(key) ?? [];
        occurrences.push({ result, fact });
        groups.set(key, occurrences);
      }
    }
    for (const occurrences of groups.values()) {
      if (occurrences.length < clumpRule.minOccurrences) continue;
      const names = occurrences[0].fact.parameters.join(', ');
      for (const { result, fact } of occurrences) {
        findings.push(createFinding('data-clumps', result.file, fact.node,
          `The parameter group (${names}) appears in ${occurrences.length} functions.`,
          'Introduce a parameter object that names and validates this concept.'));
      }
    }
  }

  if (enabled(config, 'repeated-switches')) {
    const switchRule = config.rules['repeated-switches'];
    const groups = new Map();
    for (const result of results) {
      for (const fact of result.facts.switches) {
        const key = [...fact.labels].sort().join('|');
        const occurrences = groups.get(key) ?? [];
        occurrences.push({ result, fact });
        groups.set(key, occurrences);
      }
    }
    for (const occurrences of groups.values()) {
      if (occurrences.length < switchRule.minOccurrences) continue;
      for (const { result, fact } of occurrences) {
        findings.push(createFinding('repeated-switches', result.file, fact.node,
          `The same ${fact.labels.length}-branch switch shape appears ${occurrences.length} times.`,
          'Centralize the dispatch or replace repeated type switches with polymorphism.'));
      }
    }
  }

  return findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
}
