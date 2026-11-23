export function PendingModule({ group, title, detail }: { group: string; title: string; detail: string }) {
  return (
    <>
      <p className="crumbs">{group}</p>
      <div className="crm-head">
        <div>
          <h1>{title}</h1>
          <p>{detail}</p>
        </div>
      </div>
      <div className="crm-card empty">
        <p className="b">Nothing here yet</p>
        <p>This module is not connected to the database. No sample records are shown.</p>
      </div>
    </>
  );
}
