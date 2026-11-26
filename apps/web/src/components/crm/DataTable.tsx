import { ReactNode } from 'react';

export function DataTable({ caption, children }: { caption?: string; children: ReactNode }) {
  return (
    <div className="tbl-wrap">
      <table>
        {caption ? <caption className="bi-sr">{caption}</caption> : null}
        {children}
      </table>
    </div>
  );
}
