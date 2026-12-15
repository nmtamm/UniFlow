// Date helpers. All dates are local calendar dates in 'YYYY-MM-DD' form.

/**
 * The sample data is dated around 17 October 2026, so the demo treats that day as "today".
 * Switch to the real date once services/api serves live data.
 */
export const DEMO_TODAY = '2026-10-17';

export function today(): string {
  return toIsoDate(new Date());
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function parseDate(iso: string): Date {
  const datePart = iso.slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);

  return new Date(y, m - 1, d);
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** The local calendar day for an ISO timestamp returned by the backend. */
export function localDateKey(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return toIsoDate(new Date(value));
}

/** The local time for an ISO timestamp returned by the backend, in 24-hour HH:mm form. */
export function localTime(value: string): string {
  const date = new Date(value);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * The 'YYYY-MM-DD' key a date or datetime belongs to. The API returns task due dates as DATETIME
 * ('2026-11-21T17:00:00+07:00'), so anything grouping by calendar day has to cut the time off first.
 */
export function dayKey(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : '';
}

export function addDays(iso: string, days: number): string {
  const date = parseDate(iso);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(from: string, to: string): number {
  const ms = parseDate(to).getTime() - parseDate(from).getTime();
  return Math.round(ms / 86_400_000);
}

export function monthName(month: number): string {
  return MONTHS[month];
}

/** "Oct 17" */
export function formatShort(date?: string | null): string {
  if (!date) return 'No due date';

  return date.slice(0, 10);
}

/** "Oct 17, 2026": the whole date, short enough for a narrow column. */
export function formatMedium(iso: string): string {
  const date = parseDate(iso);
  return `${MONTHS[date.getMonth()].slice(0, 3)} ${date.getDate()}, ${date.getFullYear()}`;
}

/** "Saturday, October 17, 2026" */
export function formatLong(iso: string): string {
  const date = parseDate(iso);
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

/** "Oct 17 (Today)" or "Oct 18" */
export function formatDue(iso: string, now: string = today()): string {
  return iso === now ? `${formatShort(iso)} (Today)` : formatShort(iso);
}

export type TimeGroup = 'Due today' | 'Due this week' | 'Upcoming / later';

export const TIME_GROUPS: TimeGroup[] = ['Due today', 'Due this week', 'Upcoming / later'];

export function timeGroupOf(dueDate: string, now: string = today()): TimeGroup {
  const days = diffDays(now, dueDate);
  if (days === 0) return 'Due today';
  if (days <= 3) return 'Due this week';
  return 'Upcoming / later';
}

export interface CalendarCell {
  date: string;
  day: number;
  inMonth: boolean;
}

/** Monday-first weeks covering the whole month, padded with days from the neighbouring months. */
export function monthGrid(year: number, month: number): CalendarCell[] {
  const first = new Date(year, month, 1);
  const leading = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const total = Math.ceil((leading + daysInMonth) / 7) * 7;
  const cells: CalendarCell[] = [];
  for (let i = 0; i < total; i++) {
    const date = new Date(year, month, 1 - leading + i);
    cells.push({ date: toIsoDate(date), day: date.getDate(), inMonth: date.getMonth() === month });
  }
  return cells;
}
