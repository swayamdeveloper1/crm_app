import { statusTone } from './statusTone';

export function StatusBadge({ value, suffix }: { value: string; suffix?: string }) {
  const label = `${value.replaceAll('_', ' ')}${suffix ? ` ${suffix}` : ''}`;
  return <span className={`badge ${statusTone(value)}`}>{label}</span>;
}
