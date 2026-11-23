export function pageWindow(filters: Record<string, string | undefined>) {
  const parsedPage = parseInt(filters.page ?? '1', 10);
  const page = Math.max(Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1, 1);
  const requestedSize = parseInt(filters.pageSize ?? '25', 10);
  const pageSize = Math.min(Math.max(Number.isFinite(requestedSize) && requestedSize > 0 ? requestedSize : 25, 1), 100);
  return { page, pageSize };
}

export function pageMeta(total: number, page: number, pageSize: number) {
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  return { page, pageSize, total, totalPages };
}
