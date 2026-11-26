export function SortHeader({ label, column, sort, direction, onSort }: { label: string; column: string; sort: string; direction: 'asc' | 'desc'; onSort: (column: string) => void }) {
  const active = sort === column;
  const mark = active ? (direction === 'asc' ? ' ↑' : ' ↓') : '';
  return (
    <th aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(column)}>{label}{mark}</button>
    </th>
  );
}
