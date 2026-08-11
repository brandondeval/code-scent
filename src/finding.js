import { catalogById } from './catalog.js';

export function createFinding(ruleId, file, node, message, suggestion, severity = 'warning') {
  const smell = catalogById.get(ruleId);
  return {
    ruleId,
    name: smell?.name ?? ruleId,
    severity,
    file,
    line: node?.loc?.start?.line ?? 1,
    column: (node?.loc?.start?.column ?? 0) + 1,
    message,
    suggestion
  };
}
