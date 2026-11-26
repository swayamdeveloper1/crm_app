import { ReactNode } from 'react';

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busy,
  onConfirm,
  onCancel
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="crm-dialog-back" role="presentation" onClick={busy ? undefined : onCancel}>
      <div className="crm-dialog" role="dialog" aria-modal="true" aria-labelledby="crm-dialog-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="crm-dialog-title">{title}</h2>
        <div className="crm-dialog-body">{children}</div>
        <div className="crm-row">
          <button className="btn btn-primary" type="button" disabled={busy} onClick={onConfirm}>{busy ? 'Working…' : confirmLabel}</button>
          <button className="btn btn-outline" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
