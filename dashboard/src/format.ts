const countFormat = new Intl.NumberFormat();
const costFormat = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 });
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const count = (value: number | null | undefined) => value == null ? '—' : countFormat.format(value);
export const percent = (value: number | null | undefined) => value == null ? '—' : `${(value * 100).toFixed(1)}%`;
export const money = (value: number | null | undefined) => value == null ? '—' : costFormat.format(value);
export const duration = (value: number | null | undefined) => value == null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`;
export const date = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : '—';
export const short = (value: string | null | undefined, length = 23) => value != null && value.length > length ? `${value.slice(0, length - 1)}…` : value || '—';
export const taskHref = (id: string) => `/tasks/${encodeURIComponent(id)}`;
