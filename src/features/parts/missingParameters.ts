import type { Part } from '../../api/partbook/generated/model';

/** The ids of the required parameters to warn about. A template part may leave them to its variants, so it misses none. */
export function missingParameterIds(part: Pick<Part, 'isTemplate' | 'missingParameters'>): string[] {
  return part.isTemplate ? [] : part.missingParameters.map((m) => m.templateId);
}
