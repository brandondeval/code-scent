export const smellCatalog = [
  ['mysterious-name', 'Mysterious Name', 'A name does not communicate the purpose of the thing it identifies.', 'heuristic'],
  ['duplicated-code', 'Duplicated Code', 'The same meaningful code structure appears in more than one place.', 'heuristic'],
  ['long-function', 'Long Function', 'A function has grown large enough to hide its intent and structure.', 'heuristic'],
  ['long-parameter-list', 'Long Parameter List', 'A function requires more separate arguments than callers can comfortably understand.', 'heuristic'],
  ['global-data', 'Global Data', 'Mutable state is available at module or global scope.', 'heuristic'],
  ['mutable-data', 'Mutable Data', 'Repeated mutation makes state changes harder to reason about.', 'heuristic'],
  ['divergent-change', 'Divergent Change', 'One module changes for several unrelated reasons.', 'review'],
  ['shotgun-surgery', 'Shotgun Surgery', 'A single conceptual change requires small edits across many modules.', 'history'],
  ['feature-envy', 'Feature Envy', 'A function is more interested in another object than its own context.', 'heuristic'],
  ['data-clumps', 'Data Clumps', 'The same group of values repeatedly travels together.', 'heuristic'],
  ['primitive-obsession', 'Primitive Obsession', 'Primitive values stand in for a domain concept that deserves a type or object.', 'heuristic'],
  ['repeated-switches', 'Repeated Switches', 'The same switching logic is repeated in several places.', 'heuristic'],
  ['loops', 'Loops', 'An involved imperative loop obscures a collection transformation.', 'heuristic'],
  ['lazy-element', 'Lazy Element', 'A program element does too little to justify its existence.', 'review'],
  ['speculative-generality', 'Speculative Generality', 'Abstraction exists for flexibility that is not currently needed.', 'review'],
  ['temporary-field', 'Temporary Field', 'A field is meaningful only during a narrow part of an object’s lifecycle.', 'heuristic'],
  ['message-chains', 'Message Chains', 'A client navigates a long chain of object relationships.', 'heuristic'],
  ['middle-man', 'Middle Man', 'A class mostly delegates work without adding behavior.', 'heuristic'],
  ['insider-trading', 'Insider Trading', 'Modules reach too deeply into one another’s internal details.', 'heuristic'],
  ['large-class', 'Large Class', 'A class owns too many responsibilities, fields, or methods.', 'heuristic'],
  ['alternative-classes-different-interfaces', 'Alternative Classes with Different Interfaces', 'Classes serving the same role expose needlessly different interfaces.', 'review'],
  ['data-class', 'Data Class', 'A class exposes data while contributing little behavior.', 'heuristic'],
  ['refused-bequest', 'Refused Bequest', 'A subtype inherits an interface or behavior it rejects.', 'heuristic'],
  ['comments', 'Comments', 'A comment may be compensating for code that does not explain itself.', 'heuristic']
].map(([id, name, description, detection]) => ({ id, name, description, detection }));

export const catalogById = new Map(smellCatalog.map((smell) => [smell.id, smell]));
