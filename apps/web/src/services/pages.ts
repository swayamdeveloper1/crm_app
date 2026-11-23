import { apiRequest } from './api';

export const PICKER_PAGE_CAP = 20;
export const PICKER_CAP_MESSAGE = 'This list is larger than the picker can load. Narrow the search and try again.';

export async function collectPages<T>(path: string, pageSize = 100, cap = PICKER_PAGE_CAP): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages && page <= cap) {
    const joiner = path.includes('?') ? '&' : '?';
    const res = await apiRequest(`${path}${joiner}page=${page}&pageSize=${pageSize}`);
    items.push(...(res.data as T[]));
    totalPages = res.pagination?.totalPages ?? page;
    page += 1;
  }
  if (totalPages > cap) throw new Error(PICKER_CAP_MESSAGE);
  return items;
}
