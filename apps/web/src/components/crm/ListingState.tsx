import { ReactNode } from 'react';

export function LoadingState() {
  return (
    <div className="tbl-wrap crm-skel-table" aria-busy="true" aria-label="Loading records">
      <div className="crm-skel-head" />
      {Array.from({ length: 6 }, (_, index) => <div className="crm-skel-row" key={index} />)}
    </div>
  );
}

export function Notice({ children, tone = 'ok' }: { children: ReactNode; tone?: 'ok' | 'bad' }) {
  return <div className={`crm-notice is-${tone}`} role={tone === 'bad' ? 'alert' : 'status'}>{children}</div>;
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="crm-card empty">
      <p className="b">{title}</p>
      {children}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="crm-card empty" role="alert">
      <p>{message}</p>
      {onRetry ? <button className="btn btn-outline" type="button" onClick={onRetry}>Try again</button> : null}
    </div>
  );
}
