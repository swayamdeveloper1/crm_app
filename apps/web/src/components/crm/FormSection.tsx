import { ReactNode } from 'react';

export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="crm-card form-section">
      <h3>{title}</h3>
      {description ? <p className="small muted">{description}</p> : null}
      {children}
    </section>
  );
}

export function FormActions({ children }: { children: ReactNode }) {
  return <div className="crm-row form-actions">{children}</div>;
}

export function FormField({
  label,
  value,
  error,
  onChange,
  placeholder,
  type = 'text',
  required
}: {
  label: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="crm-field">
      <span>{label}{required ? <abbr className="req" title="Required">*</abbr> : null}</span>
      <input type={type} value={value} placeholder={placeholder} required={required} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)} />
      {error ? <span className="text-danger">{error}</span> : null}
    </label>
  );
}
