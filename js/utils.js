// Small, dependency-free helpers used across the app.

export const pad = (n) => String(n).padStart(2, '0');

/** A local calendar date as "YYYY-MM-DD". Never UTC, so an 11pm log lands on the right day. */
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" -> Date at local noon (noon keeps daylight-saving shifts from changing the day). */
export function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export const todayKey = () => dateKey(new Date());

export const isDateKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);

export function addDays(key, n) {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

/** First day of the week that contains `key`. weekStart: 0 = Sunday, 1 = Monday. */
export function startOfWeek(key, weekStart = 0) {
  const d = parseKey(key);
  d.setDate(d.getDate() - ((d.getDay() - weekStart + 7) % 7));
  return dateKey(d);
}

export function fmtDate(key, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return parseKey(key).toLocaleDateString(undefined, opts);
}

/** "Today", "Yesterday", "Tomorrow", "Mon, Dec 7", or "Dec 7, 2025" for other years. */
export function relDay(key) {
  const today = todayKey();
  if (key === today) return 'Today';
  if (key === addDays(today, -1)) return 'Yesterday';
  if (key === addDays(today, 1)) return 'Tomorrow';
  const sameYear = key.slice(0, 4) === today.slice(0, 4);
  return fmtDate(key, sameYear
    ? { weekday: 'short', month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Whole days from `fromKey` to `toKey` (negative if `toKey` is earlier). */
export function daysBetween(fromKey, toKey) {
  return Math.round((parseKey(toKey) - parseKey(fromKey)) / 86400000);
}

/** Weekday name for a day index (0 = Sunday). style: 'narrow' (M), 'short' (Mon) or 'long'. */
export function weekdayName(dayIndex, style = 'short') {
  // January 4, 2026 was a Sunday.
  return new Date(2026, 0, 4 + dayIndex, 12).toLocaleDateString(undefined, { weekday: style });
}

/** 45 -> "45m", 90 -> "1h 30m", 120 -> "2h" */
export function fmtMin(min) {
  const total = Math.round(min || 0);
  if (total < 60) return `${total}m`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Compact version for tight spaces: 45m, 2h, 1.5h */
export function fmtMinShort(min) {
  const total = Math.round(min || 0);
  if (total < 60) return `${total}m`;
  return `${Math.round((total / 60) * 10) / 10}h`;
}

/** Stopwatch display: 04:09 or 1:04:09 */
export function fmtClock(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** "15:30" -> "3:30 PM" (or "15:30" on a device set to the 24-hour clock). */
export function fmtTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(2026, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** A moment (ms since 1970) as a clock time: "3:30 PM". */
export const fmtTimeAt = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

const clockMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minutes from `start` to `end` ("HH:MM"). An end earlier than the start is on the next day. */
export const spanMinutes = (start, end) => (clockMinutes(end) - clockMinutes(start) + 1440) % 1440;

/** "4:00 – 5:30 PM" for a start and an end ("HH:MM"); one that ends the next day: "11:00 PM – 1:00 AM". */
export function fmtTimeRange(start, end) {
  if (end < start) return `${fmtTime(start)} – ${fmtTime(end)}`;
  const at = (hhmm) => new Date(2026, 0, 1, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)));
  const fmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  return fmt.formatRange ? fmt.formatRange(at(start), at(end)) : `${fmtTime(start)} – ${fmtTime(end)}`;
}

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th", 11 -> "11th", 22 -> "22nd" */
export function ordinal(n) {
  if (n % 100 >= 11 && n % 100 <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;
}

/** How the date fields show a date: "Tue, Dec 8th, 2026". */
export function fmtFieldDate(key) {
  const d = parseKey(key);
  const name = (opts) => d.toLocaleDateString('en-US', opts);
  return `${name({ weekday: 'short' })}, ${name({ month: 'short' })} ${ordinal(d.getDate())}, ${d.getFullYear()}`;
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape anything typed by the user before it goes into HTML. */
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Blend two "#rrggbb" colors: t = 0 gives `base`, t = 1 gives `color`. */
export function mixHex(color, base, t) {
  const a = parseInt(color.slice(1), 16);
  const b = parseInt(base.slice(1), 16);
  return `#${[16, 8, 0].map((shift) => {
    const from = (b >> shift) & 255;
    const to = (a >> shift) & 255;
    return Math.round(from + (to - from) * t).toString(16).padStart(2, '0');
  }).join('')}`;
}

/** Whole number clamped to [min, max]; anything unreadable becomes `min`. */
export function toInt(value, min, max) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
