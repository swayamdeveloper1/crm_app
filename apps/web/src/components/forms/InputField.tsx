import { InputHTMLAttributes, useId } from 'react';

type InputFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  hint?: string;
};

export function InputField({ label, error, hint, className = '', id, ...props }: InputFieldProps) {
  const generatedId = useId();
  const inputId = id || generatedId;

  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={inputId} className="block text-sm font-semibold text-brand">{label}{props.required ? <abbr className="req" title="Required">*</abbr> : null}</label>
      <input
        id={inputId}
        className={`field ${className}`}
        {...props}
      />
      {hint && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
