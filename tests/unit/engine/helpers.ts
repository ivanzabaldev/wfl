import type { FilterDef, FilterState } from '../../../src/engine/types';
import { emptyState } from '../../../src/engine/types';

export function def(field: string, overrides: Partial<FilterDef> = {}): FilterDef {
  return { key: field, field, op: 'eq', match: 'any', ...overrides };
}

export function state(overrides: Partial<FilterState> = {}): FilterState {
  return { ...emptyState(), ...overrides };
}
