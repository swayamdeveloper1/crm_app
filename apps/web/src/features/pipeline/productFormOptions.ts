export function optionIdAfterOptionsLoad(editing: boolean, currentId: string, firstOptionId: string | undefined): string {
  if (editing) return currentId;
  return currentId || firstOptionId || '';
}
