import type { SearchOption } from './SearchSelect';

/** Shared matcher for client-side SearchableSelect filtering. */
export function matchesSearchOption(option: SearchOption, query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  const haystack = `${option.id} ${option.label} ${option.hint ?? ''} ${option.meta ?? ''}`.toLowerCase();
  return haystack.includes(term);
}
