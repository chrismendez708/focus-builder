// Focus Builder data store.
// Everything lives in one plain object that is saved to localStorage after every change.
// Read `data` anywhere; change it only through the functions exported from this file.
import { uid, todayKey, addDays, startOfWeek, isDateKey, parseKey } from './utils.js';

const STORAGE_KEY = 'focus-builder/data';
const SCHEMA_VERSION = 5;
const MINUTE = 60000;

/** Habit colors, picked to sit well on the brown theme. */
export const HABIT_COLORS = ['#5fb7a2', '#93bf72', '#6fa6d6', '#8e96dc', '#b38fd0', '#d98aa6', '#d9776a', '#d98b52'];
/** Version 1 used brighter colors; each one maps to its closest match above. */
const V1_COLORS = {
  '#ff6b6b': '#d9776a', '#ff922b': '#d98b52', '#69db7c': '#93bf72', '#38d9a9': '#5fb7a2',
  '#4dabf7': '#6fa6d6', '#748ffc': '#8e96dc', '#b197fc': '#b38fd0', '#f783ac': '#d98aa6',
};
export const PRACTICE_TYPES = ['Practice', 'Technique', 'Tournament'];
/** Break patterns everyone starts with: `every` minutes of focus, then a `rest`-minute break. */
const DEFAULT_INTERVALS = [
  { id: 'focus-25', every: 25, rest: 5, createdAt: 0 },
  { id: 'focus-50', every: 50, rest: 10, createdAt: 1 },
];
/** A habit with this name gets book tracking when the first book is added. */
export const READING_NAME = /^read(ing)?\b/i;

function emptyData() {
  return {
    version: SCHEMA_VERSION,
    // goal: minutes per day (0 = no goal). books: its entries can say which book was read.
    // timer: how its timer last started: mode 'up' or 'down', count-down `minutes`, break pattern `intervalId` ('' = none).
    habits: [],    // { id, name, color, goal, books, timer: { mode, minutes, intervalId }, createdAt }
    // start/end: when it was done ('HH:MM', or both '' when only the minutes were entered).
    // With them, minutes is the time from start to end (an end before the start is the next day).
    logs: [],      // { id, habitId, date: 'YYYY-MM-DD', minutes, start, end, note, scheduleId, bookId, createdAt }
    practices: [], // { id, date, type, minutes, start, end, learned, change, scheduleId, createdAt }
    // finishedOn is '' while reading. Time read is the minutes of the entries that name the book.
    books: [],     // { id, title, author, finishedOn: 'YYYY-MM-DD' or '', createdAt }
    intervals: DEFAULT_INTERVALS.map((i) => ({ ...i })), // { id, every, rest, createdAt }
    // Planned items. habitId null = a wrestling practice of `practiceType`.
    // repeat 'once' happens on `date`; 'weekly' happens on `days` (0 = Sunday) from `date` until `until` ('' = no end).
    schedules: [], // { id, habitId, practiceType, repeat, days, date, until, time: 'HH:MM' or '', minutes, createdAt }
    // One running timer. habitId null = a practice of `practiceType`. runningSince is null while paused.
    // accMs counts all time run, breaks included; timerPhase() turns it into focus time.
    // plan: count down `total` minutes of focus, with a `rest`-minute break after every `every` minutes (null = count up).
    // skipMs: break time skipped. ended: a count-down reached its end and is waiting to be saved.
    timer: null,   // { habitId, practiceType, scheduleId, bookId, date, startedAt, accMs, runningSince, skipMs, plan, ended }
    // timeAs: how new habit entries (log) and practices take their time: 'minutes' or 'range' (start and end).
    settings: { weekStart: 0, lastBackup: null, timeAs: { log: 'minutes', practice: 'minutes' } },
  };
}
// A log's or practice's scheduleId is the schedule it was begun or completed from (null if none).
// dayAgenda() pairs each scheduled item with the entry that completed it.

const text = (v, max = 5000) => String(v ?? '').slice(0, max);
const whole = (v) => Math.max(0, Math.round(Number(v) || 0));
const upTo = (v, max) => Math.min(max, whole(v));
const list = (v) => (Array.isArray(v) ? v : []);
const ref = (v) => (v ? text(v, 64) : null);
const clock = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '');
/** An entry's start and end times, kept only as a pair. */
const span = (v) => (clock(v.start) && clock(v.end) && v.start !== v.end
  ? { start: v.start, end: v.end }
  : { start: '', end: '' });
const timeAs = (v) => (v === 'range' ? 'range' : 'minutes');

/** Clean loaded or imported data so the rest of the app can trust its shape. */
function normalize(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  // Upgrades from older versions: v1 habits had an emoji (now dropped) and brighter colors.
  const fromV1 = !(Number(d.version) >= 2);
  const color = (c) => {
    const hex = /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : HABIT_COLORS[0];
    return fromV1 ? V1_COLORS[hex] || hex : hex;
  };
  const habits = list(d.habits)
    .filter((h) => h && h.id && h.name)
    .map((h) => ({
      id: text(h.id, 64),
      name: text(h.name, 60),
      color: color(h.color),
      goal: upTo(h.goal, 1440),
      books: Boolean(h.books),
      timer: {
        mode: h.timer?.mode === 'down' ? 'down' : 'up',
        minutes: upTo(h.timer?.minutes, 600),
        intervalId: text(h.timer?.intervalId, 64),
      },
      createdAt: whole(h.createdAt) || Date.now(),
    }));
  const habitIds = new Set(habits.map((h) => h.id));
  const books = list(d.books)
    .filter((b) => b && b.id && String(b.title ?? '').trim())
    .map((b) => ({
      id: text(b.id, 64),
      title: text(b.title, 120),
      author: text(b.author, 80),
      finishedOn: isDateKey(b.finishedOn) ? b.finishedOn : '',
      createdAt: whole(b.createdAt) || Date.now(),
    }));
  const bookIds = new Set(books.map((b) => b.id));
  const bookRef = (v) => (v && bookIds.has(v) ? v : null);
  const logs = list(d.logs)
    .filter((l) => l && l.id && habitIds.has(l.habitId) && isDateKey(l.date))
    .map((l) => ({
      id: text(l.id, 64),
      habitId: l.habitId,
      date: l.date,
      minutes: upTo(l.minutes, 1440),
      ...span(l),
      note: text(l.note),
      scheduleId: ref(l.scheduleId),
      bookId: bookRef(l.bookId),
      createdAt: whole(l.createdAt) || Date.now(),
    }));
  const intervals = Array.isArray(d.intervals)
    ? d.intervals
      .filter((i) => i && i.id && whole(i.every) >= 1 && whole(i.rest) >= 1)
      .map((i) => ({ id: text(i.id, 64), every: upTo(i.every, 600), rest: upTo(i.rest, 240), createdAt: whole(i.createdAt) }))
    : DEFAULT_INTERVALS.map((i) => ({ ...i }));
  const practices = list(d.practices)
    .filter((p) => p && p.id && isDateKey(p.date))
    .map((p) => ({
      id: text(p.id, 64),
      date: p.date,
      type: text(p.type, 40) || PRACTICE_TYPES[0],
      minutes: Math.min(1440, whole(p.minutes)),
      ...span(p),
      learned: text(p.learned),
      change: text(p.change),
      scheduleId: ref(p.scheduleId),
      createdAt: whole(p.createdAt) || Date.now(),
    }));
  const schedules = list(d.schedules)
    .filter((s) => s && s.id && isDateKey(s.date) && (!s.habitId || habitIds.has(s.habitId)))
    .map((s) => {
      const days = [...new Set(list(s.days).map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).sort((a, b) => a - b);
      const weekly = s.repeat === 'weekly' && days.length > 0;
      return {
        id: text(s.id, 64),
        habitId: s.habitId || null,
        practiceType: s.habitId ? '' : text(s.practiceType, 40) || PRACTICE_TYPES[0],
        repeat: weekly ? 'weekly' : 'once',
        days: weekly ? days : [],
        date: s.date,
        until: weekly && isDateKey(s.until) && s.until >= s.date ? s.until : '',
        time: clock(s.time),
        minutes: Math.min(1440, whole(s.minutes)),
        createdAt: whole(s.createdAt) || Date.now(),
      };
    });
  const t = d.timer;
  const timerHabit = t && t.habitId && habitIds.has(t.habitId) ? t.habitId : null;
  const timerType = t && !t.habitId ? text(t.practiceType, 40) : '';
  let timer = null;
  if (timerHabit || timerType) {
    const p = t.plan && typeof t.plan === 'object' ? t.plan : null;
    const plan = p && whole(p.total) >= 1
      ? { total: upTo(p.total, 600), every: upTo(p.every, 600), rest: upTo(p.rest, 240) }
      : null;
    const ended = Boolean(plan && t.ended);
    timer = {
      habitId: timerHabit,
      practiceType: timerHabit ? null : timerType,
      scheduleId: ref(t.scheduleId),
      bookId: timerHabit ? bookRef(t.bookId) : null,
      date: isDateKey(t.date) ? t.date : todayKey(),
      startedAt: whole(t.startedAt) || whole(t.runningSince) || Date.now(),
      accMs: whole(t.accMs),
      runningSince: t.runningSince && !ended ? whole(t.runningSince) : null,
      skipMs: whole(t.skipMs),
      plan,
      ended,
    };
  }
  const s = d.settings && typeof d.settings === 'object' ? d.settings : {};
  return {
    version: SCHEMA_VERSION,
    habits,
    logs,
    practices,
    books,
    intervals,
    schedules,
    timer,
    settings: {
      weekStart: Number(s.weekStart) === 1 ? 1 : 0,
      lastBackup: whole(s.lastBackup) || null,
      timeAs: { log: timeAs(s.timeAs?.log), practice: timeAs(s.timeAs?.practice) },
    },
  };
}

/**
 * True once another window saved data from a newer version of the app.
 * This copy then stops saving, so it can't overwrite anything it doesn't understand.
 */
let outdated = false;

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return emptyData(); // storage blocked (e.g. some private-browsing modes)
  }
  if (!raw) return emptyData();
  try {
    const parsed = JSON.parse(raw);
    if (Number(parsed?.version) > SCHEMA_VERSION) outdated = true;
    return normalize(parsed);
  } catch (err) {
    console.error('Saved data could not be read. A copy was kept and the app started fresh.', err);
    try { localStorage.setItem(`${STORAGE_KEY}/unreadable-${Date.now()}`, raw); } catch { /* ignore */ }
    return emptyData();
  }
}

/** The live data. */
export const data = load();

const listeners = new Set();
/** Run `fn({ saved, outdated })` after every change. */
export function subscribe(fn) {
  listeners.add(fn);
}

function commit() {
  let saved = !outdated;
  if (saved) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (err) {
      saved = false;
      console.error('Could not save', err);
    }
  }
  listeners.forEach((fn) => fn({ saved, outdated }));
}

function replaceAll(next) {
  for (const key of Object.keys(data)) delete data[key];
  Object.assign(data, next);
}

// The app is open in another tab or window and saved something: switch to that version,
// so this copy never overwrites it with older data.
window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY && e.key !== null) return;
  replaceAll(load());
  listeners.forEach((fn) => fn({ saved: true, outdated }));
});

// ---------- Lookups
export const getHabit = (id) => data.habits.find((h) => h.id === id);
export const getLog = (id) => data.logs.find((l) => l.id === id);
export const getPractice = (id) => data.practices.find((p) => p.id === id);
export const getSchedule = (id) => data.schedules.find((s) => s.id === id);
export const getBook = (id) => data.books.find((b) => b.id === id);
export const getInterval = (id) => data.intervals.find((i) => i.id === id);

export const logsFor = (habitId, date) => data.logs.filter((l) => l.habitId === habitId && l.date === date);
export const minutesFor = (habitId, date) => logsFor(habitId, date).reduce((sum, l) => sum + l.minutes, 0);
/** A habit counts as done on a day if anything was logged for it that day. */
export const isDone = (habitId, date) => data.logs.some((l) => l.habitId === habitId && l.date === date);

/**
 * Wrestling counts as one of your habits (a day with a practice is a day it's done) once you
 * log or schedule a practice.
 */
export const tracksWrestling = () => data.practices.length > 0 || data.schedules.some((s) => !s.habitId);
export const practicedOn = (date) => data.practices.some((p) => p.date === date);

/** Map of date -> { minutes, count } for one habit. */
export function habitDays(habitId) {
  const days = new Map();
  for (const l of data.logs) {
    if (l.habitId !== habitId) continue;
    const day = days.get(l.date) || { minutes: 0, count: 0 };
    day.minutes += l.minutes;
    day.count += 1;
    days.set(l.date, day);
  }
  return days;
}

/** Current and best streak, in consecutive days. */
export function habitStreaks(habitId, days = habitDays(habitId)) {
  let best = 0;
  let run = 0;
  let prev = null;
  for (const day of [...days.keys()].sort()) {
    run = prev && addDays(prev, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    prev = day;
  }
  let current = 0;
  let day = todayKey();
  if (!days.has(day)) day = addDays(day, -1); // today isn't over, so yesterday keeps a streak alive
  while (days.has(day)) {
    current += 1;
    day = addDays(day, -1);
  }
  return { current, best };
}

/** Practices from oldest to newest (a practice's position here is its number). */
export function practicesByDate() {
  return [...data.practices].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

export function practiceStats() {
  const today = todayKey();
  const weekStart = startOfWeek(today, data.settings.weekStart);
  const month = today.slice(0, 7);
  let week = 0;
  let thisMonth = 0;
  let minutes = 0;
  for (const p of data.practices) {
    minutes += p.minutes;
    if (p.date > today) continue;
    if (p.date >= weekStart) week += 1;
    if (p.date.startsWith(month)) thisMonth += 1;
  }
  return { total: data.practices.length, week, month: thisMonth, minutes };
}

/** The most recent practice with a "what I need to change" note. */
export function latestFocusNote() {
  const sorted = practicesByDate();
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    if (sorted[i].change.trim()) return sorted[i];
  }
  return null;
}

// ---------- Schedule lookups
/** Whether a schedule has an item on `date`. */
export function occursOn(s, date) {
  if (s.repeat !== 'weekly') return s.date === date;
  return s.date <= date && (!s.until || date <= s.until) && s.days.includes(parseKey(date).getDay());
}

/**
 * Everything scheduled on a day, earliest first (items without a time go last), each with the
 * entry that completed it. Only something you logged completes an item, never the clock:
 * an entry begun or completed from an item completes that one, and anything logged another way
 * (checking a habit off, logging a practice) completes the first open item for that habit,
 * or for a practice (the same type first). Each entry completes one item at most.
 */
export function dayAgenda(date) {
  const items = data.schedules
    .filter((s) => occursOn(s, date))
    .sort((a, b) => (a.time || '99').localeCompare(b.time || '99') || a.createdAt - b.createdAt)
    .map((schedule) => ({ schedule, date, entry: null, done: false }));
  if (!items.length) return items;
  const take = (entry, fits) => {
    const item = items.find((it) => !it.entry && fits(it.schedule));
    if (item) item.entry = entry;
    return Boolean(item);
  };
  const looseLogs = [];
  for (const l of data.logs) {
    if (l.date !== date) continue;
    if (!(l.scheduleId && take(l, (s) => s.id === l.scheduleId && s.habitId === l.habitId))) looseLogs.push(l);
  }
  const loosePractices = [];
  for (const p of data.practices) {
    if (p.date !== date) continue;
    if (!(p.scheduleId && take(p, (s) => s.id === p.scheduleId && !s.habitId))) loosePractices.push(p);
  }
  looseLogs.forEach((l) => take(l, (s) => s.habitId === l.habitId));
  loosePractices.forEach((p) => take(p, (s) => !s.habitId && s.practiceType === p.type) || take(p, (s) => !s.habitId));
  items.forEach((it) => { it.done = Boolean(it.entry); });
  return items;
}

/** One schedule's item on `date` (with the entry that completed it), or null if it isn't on that day. */
export const scheduledItem = (id, date) => dayAgenda(date).find((it) => it.schedule.id === id) || null;

/** The next practice on the schedule that isn't done yet, from today on. */
export function nextScheduledPractice(lookAhead = 60) {
  const today = todayKey();
  for (let i = 0; i <= lookAhead; i += 1) {
    const item = dayAgenda(addDays(today, i)).find((it) => !it.schedule.habitId && !it.done);
    if (item) return item;
  }
  return null;
}

// ---------- Book lookups
/** Habits whose entries can name a book. */
export const bookHabits = () => data.habits.filter((h) => h.books);

/** Map of bookId -> { minutes, sessions, first, last (dates), lastAt, habitId (of the latest session) }. */
export function bookTotals() {
  const totals = new Map();
  for (const l of data.logs) {
    if (!l.bookId) continue;
    let t = totals.get(l.bookId);
    if (!t) {
      t = { minutes: 0, sessions: 0, first: l.date, last: '', lastAt: 0, habitId: l.habitId };
      totals.set(l.bookId, t);
    }
    t.minutes += l.minutes;
    t.sessions += 1;
    if (l.date < t.first) t.first = l.date;
    if (l.date > t.last || (l.date === t.last && l.createdAt > t.lastAt)) {
      t.last = l.date;
      t.lastAt = l.createdAt;
      t.habitId = l.habitId;
    }
  }
  return totals;
}

/** Books not finished yet, the one added or read most recently first. */
export function readingBooks(totals = bookTotals()) {
  const recent = (b) => Math.max(b.createdAt, totals.get(b.id)?.lastAt || 0);
  return data.books.filter((b) => !b.finishedOn).sort((a, b) => recent(b) - recent(a));
}

/** Finished books, the latest first. */
export function finishedBooks() {
  return data.books.filter((b) => b.finishedOn).sort((a, b) => b.finishedOn.localeCompare(a.finishedOn) || b.createdAt - a.createdAt);
}

/** The habit a book's reading time goes to: the one used last for it, else the first that tracks books. */
export function readingHabitFor(bookId, totals = bookTotals()) {
  const last = getHabit(totals.get(bookId)?.habitId);
  return last?.books ? last : bookHabits()[0] || null;
}

// ---------- Habits
export function addHabit(fields) {
  const habit = {
    id: uid(), name: '', color: HABIT_COLORS[0], goal: 0, books: false, timer: { mode: 'up', minutes: 0, intervalId: '' },
    ...fields,
    createdAt: Date.now(),
  };
  data.habits.push(habit);
  commit();
  return habit;
}

export function updateHabit(id, fields) {
  const habit = getHabit(id);
  if (!habit) return;
  Object.assign(habit, fields);
  commit();
}

/** Deletes the habit, every entry logged for it, and its schedules. */
export function deleteHabit(id) {
  data.habits = data.habits.filter((h) => h.id !== id);
  data.logs = data.logs.filter((l) => l.habitId !== id);
  data.schedules = data.schedules.filter((s) => s.habitId !== id);
  if (data.timer?.habitId === id) data.timer = null;
  commit();
}

// ---------- Habit entries
export function addLog({ habitId, date, minutes = 0, start = '', end = '', note = '', scheduleId = null, bookId = null }) {
  const log = { id: uid(), habitId, date, minutes, start, end, note, scheduleId, bookId, createdAt: Date.now() };
  data.logs.push(log);
  commit();
  return log;
}

export function updateLog(id, fields) {
  const log = getLog(id);
  if (!log) return;
  Object.assign(log, fields);
  commit();
}

export function deleteLog(id) {
  data.logs = data.logs.filter((l) => l.id !== id);
  commit();
}

/** Put back an entry that was just deleted (for "Undo"). */
export function restoreLog(log) {
  if (!getHabit(log.habitId) || getLog(log.id)) return;
  data.logs.push({ ...log, bookId: getBook(log.bookId) ? log.bookId : null });
  commit();
}

/**
 * One-tap complete for a habit on a day.
 * Returns 'checked', 'unchecked', or 'has-entries' when timed or noted entries exist
 * (those are never removed by a tap; they get edited instead).
 */
export function toggleCheck(habitId, date) {
  const dayLogs = logsFor(habitId, date);
  if (!dayLogs.length) {
    addLog({ habitId, date });
    return 'checked';
  }
  if (dayLogs.every((l) => !l.minutes && !l.note)) {
    data.logs = data.logs.filter((l) => !(l.habitId === habitId && l.date === date));
    commit();
    return 'unchecked';
  }
  return 'has-entries';
}

// ---------- Wrestling practices
export function addPractice(fields) {
  const practice = {
    id: uid(), date: todayKey(), type: PRACTICE_TYPES[0], minutes: 0, start: '', end: '', learned: '', change: '', scheduleId: null,
    ...fields,
    createdAt: Date.now(),
  };
  data.practices.push(practice);
  commit();
  return practice;
}

export function updatePractice(id, fields) {
  const practice = getPractice(id);
  if (!practice) return;
  Object.assign(practice, fields);
  commit();
}

export function deletePractice(id) {
  data.practices = data.practices.filter((p) => p.id !== id);
  commit();
}

export function restorePractice(practice) {
  if (getPractice(practice.id)) return;
  data.practices.push(practice);
  commit();
}

// ---------- Schedules (completing an item is the user's call: nothing here marks one done)
export function addSchedule(fields) {
  const schedule = {
    id: uid(), habitId: null, practiceType: '', repeat: 'once', days: [], date: todayKey(), until: '', time: '', minutes: 0,
    ...fields,
    createdAt: Date.now(),
  };
  data.schedules.push(schedule);
  commit();
  return schedule;
}

export function updateSchedule(id, fields) {
  const schedule = getSchedule(id);
  if (!schedule) return;
  Object.assign(schedule, fields);
  commit();
}

/** Removes the plan only; entries already logged for it stay. */
export function deleteSchedule(id) {
  data.schedules = data.schedules.filter((s) => s.id !== id);
  if (data.timer?.scheduleId === id) data.timer.scheduleId = null;
  commit();
}

export function restoreSchedule(schedule) {
  if (getSchedule(schedule.id) || (schedule.habitId && !getHabit(schedule.habitId))) return;
  data.schedules.push(schedule);
  commit();
}

// ---------- Books
/**
 * The habit reading time goes to. When no habit tracks books yet, this turns it on for one
 * named Read or Reading, or adds a Read habit. Returns { habit, added, turnedOn }.
 */
export function ensureReadingHabit() {
  const tracking = bookHabits()[0];
  if (tracking) return { habit: tracking, added: false, turnedOn: false };
  const named = data.habits.find((h) => READING_NAME.test(h.name.trim()));
  if (named) {
    named.books = true;
    commit();
    return { habit: named, added: false, turnedOn: true };
  }
  const used = new Set(data.habits.map((h) => h.color));
  const habit = addHabit({ name: 'Read', color: HABIT_COLORS.find((c) => !used.has(c)) || HABIT_COLORS[2], books: true });
  return { habit, added: true, turnedOn: false };
}

export function addBook({ title, author = '', finishedOn = '' }) {
  const book = { id: uid(), title, author, finishedOn, createdAt: Date.now() };
  data.books.push(book);
  commit();
  return book;
}

export function updateBook(id, fields) {
  const book = getBook(id);
  if (!book) return;
  Object.assign(book, fields);
  commit();
}

/** Removes a book. Its reading time stays on the habit; returns the ids of the entries that named it. */
export function deleteBook(id) {
  const logIds = [];
  for (const l of data.logs) {
    if (l.bookId !== id) continue;
    l.bookId = null;
    logIds.push(l.id);
  }
  data.books = data.books.filter((b) => b.id !== id);
  if (data.timer?.bookId === id) data.timer.bookId = null;
  commit();
  return logIds;
}

/** Put back a book that was just deleted, with the entries that named it (for "Undo"). */
export function restoreBook(book, logIds = []) {
  if (getBook(book.id)) return;
  data.books.push(book);
  const ids = new Set(logIds);
  data.logs.forEach((l) => { if (ids.has(l.id) && !l.bookId) l.bookId = book.id; });
  commit();
}

// ---------- Break patterns for count-down timers
/** Adds a pattern, or returns the one that already has these numbers. */
export function addInterval({ every, rest }) {
  const same = data.intervals.find((i) => i.every === every && i.rest === rest);
  if (same) return same;
  const interval = { id: uid(), every, rest, createdAt: Date.now() };
  data.intervals.push(interval);
  commit();
  return interval;
}

export function deleteInterval(id) {
  data.intervals = data.intervals.filter((i) => i.id !== id);
  commit();
}

export function restoreInterval(interval) {
  if (getInterval(interval.id)) return;
  data.intervals.push(interval);
  data.intervals.sort((a, b) => a.createdAt - b.createdAt);
  commit();
}

// ---------- Focus timer (one at a time, for a habit or a practice; survives closing the app)
/** `plan` makes it count down: { total, every, rest } in minutes (every/rest 0 = no breaks). */
export function startTimer({ habitId = null, practiceType = null, scheduleId = null, bookId = null, plan = null } = {}) {
  const now = Date.now();
  data.timer = {
    habitId,
    practiceType: habitId ? null : practiceType || PRACTICE_TYPES[0],
    scheduleId,
    bookId: habitId ? bookId : null,
    date: todayKey(),
    startedAt: now,
    accMs: 0,
    runningSince: now,
    skipMs: 0,
    plan,
    ended: false,
  };
  commit();
}

export function pauseTimer() {
  const t = data.timer;
  if (!t?.runningSince) return;
  t.accMs += Math.max(0, Date.now() - t.runningSince);
  t.runningSince = null;
  commit();
}

export function resumeTimer() {
  const t = data.timer;
  if (!t || t.runningSince || t.ended) return;
  t.runningSince = Date.now();
  commit();
}

export function clearTimer() {
  data.timer = null;
  commit();
}

/** Save a habit timer as an entry (on the day it started) and stop it. `bookId` defaults to the timer's book. */
export function finishTimer({ minutes, note = '', bookId }) {
  const t = data.timer;
  if (!t?.habitId) return null;
  const log = {
    id: uid(), habitId: t.habitId, date: t.date, minutes, start: '', end: '', note, scheduleId: t.scheduleId,
    bookId: bookId === undefined ? t.bookId : bookId,
    createdAt: Date.now(),
  };
  data.logs.push(log);
  data.timer = null;
  commit();
  return log;
}

/** Save a practice timer as a practice (on the day it started) and stop it. */
export function finishPracticeTimer({ type, minutes, learned = '', change = '' }) {
  const t = data.timer;
  if (!t || t.habitId) return null;
  const practice = {
    id: uid(), date: t.date, type: type || t.practiceType || PRACTICE_TYPES[0], minutes, start: '', end: '', learned, change,
    scheduleId: t.scheduleId,
    createdAt: Date.now(),
  };
  data.practices.push(practice);
  data.timer = null;
  commit();
  return practice;
}

/** Minutes of focus in each round of a count-down plan: [25, 25, 10] for 60 minutes with a break every 25. */
export function planRounds({ total, every, rest }) {
  if (!(every > 0 && rest > 0 && every < total)) return [total];
  const rounds = [];
  for (let left = total; left > 0; left -= every) rounds.push(Math.min(every, left));
  return rounds;
}

/**
 * Where a timer is. Count-up: { countdown: false, kind: 'focus', focusMs }.
 * Count-down: kind 'focus', 'break' or 'done'; round of rounds; remainingMs left in this focus or break;
 * focusMs done so far (breaks don't count); endMs = the whole run with breaks; untilEndMs = what's left of it.
 */
export function timerPhase(t = data.timer, now = Date.now()) {
  if (!t) return null;
  const ran = t.accMs + (t.runningSince ? Math.max(0, now - t.runningSince) : 0);
  if (!t.plan) {
    return { countdown: false, kind: 'focus', round: 1, rounds: 1, remainingMs: 0, focusMs: ran, totalMs: 0, endMs: 0, untilEndMs: 0 };
  }
  const lens = planRounds(t.plan).map((m) => m * MINUTE);
  const rounds = lens.length;
  const rest = rounds > 1 ? t.plan.rest * MINUTE : 0;
  const total = t.plan.total * MINUTE;
  const endMs = total + (rounds - 1) * rest;
  const pos = Math.min(ran + t.skipMs, endMs);
  const base = { countdown: true, rounds, totalMs: total, endMs, untilEndMs: endMs - pos };
  let start = 0;
  let focus = 0;
  for (let round = 1; round <= rounds; round += 1) {
    const len = lens[round - 1];
    if (pos < start + len) return { ...base, kind: 'focus', round, remainingMs: start + len - pos, focusMs: focus + pos - start };
    focus += len;
    start += len;
    if (round < rounds) {
      if (pos < start + rest) return { ...base, kind: 'break', round, remainingMs: start + rest - pos, focusMs: focus };
      start += rest;
    }
  }
  return { ...base, kind: 'done', round: rounds, remainingMs: 0, focusMs: total };
}

/** Focus time so far, in ms (breaks don't count). */
export const timerElapsed = () => timerPhase()?.focusMs || 0;

/** Stop a count-down that reached its end. It waits, stopped, until it's saved or discarded. */
export function endTimer() {
  const t = data.timer;
  const phase = timerPhase(t);
  if (!phase || phase.kind !== 'done' || t.ended) return;
  t.accMs = Math.max(0, phase.endMs - t.skipMs);
  t.runningSince = null;
  t.ended = true;
  commit();
}

/** Jump to the end of the current break. */
export function skipBreak() {
  const t = data.timer;
  const phase = timerPhase(t);
  if (!phase || phase.kind !== 'break') return;
  t.skipMs += phase.remainingMs;
  commit();
}

// ---------- Settings & backups
export function setSetting(key, value) {
  data.settings[key] = value;
  commit();
}

export function backupJSON() {
  return JSON.stringify({ app: 'focus-builder', exportedAt: new Date().toISOString(), ...data }, null, 2);
}

export function markBackup() {
  data.settings.lastBackup = Date.now();
  commit();
}

/** Read a backup file's text. Throws a friendly Error if it isn't one. */
export function parseBackup(json) {
  let raw;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('That file isn’t a Focus Builder backup.');
  }
  const looksRight = raw && typeof raw === 'object'
    && ['habits', 'practices', 'schedules', 'books'].some((key) => Array.isArray(raw[key]));
  if (!looksRight) throw new Error('That file isn’t a Focus Builder backup.');
  if (Number(raw.version) > SCHEMA_VERSION) {
    throw new Error('That backup is from a newer version of Focus Builder. Reload the app, then try again.');
  }
  const next = normalize(raw);
  next.timer = null; // an old running timer would show a huge time
  return next;
}

/**
 * Add a backup on top of `base`. Nothing in `base` is changed or removed:
 * - anything it already has (same id) is skipped,
 * - a habit with the same name, a book with the same title and author, or a schedule for the same thing
 *   at the same time counts as the one already here, and the backup's entries for it are added to that one,
 * - the running timer and settings stay as they are (an empty device takes the backup's week start).
 * Returns { merged, added: { habits, logs, practices, books, schedules }, kept }.
 */
function mergeInto(base, incoming) {
  const merged = structuredClone(base);
  const added = { habits: 0, logs: 0, practices: 0, books: 0, schedules: 0 };
  let kept = 0;
  const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  // Each map turns a backup id into the id it has here.
  const habitIds = new Map();
  const bookIds = new Map();
  const scheduleIds = new Map();
  const intervalIds = new Map();
  const take = (kind, item, ids, isSame) => {
    const found = merged[kind].find((x) => x.id === item.id) || merged[kind].find(isSame);
    if (found) {
      ids.set(item.id, found.id);
      kept += 1;
      return;
    }
    ids.set(item.id, item.id);
    merged[kind].push(item);
    added[kind] += 1;
  };

  // Break patterns: add ones with new numbers (but not a default this device deleted).
  for (const i of incoming.intervals) {
    const found = merged.intervals.find((x) => x.every === i.every && x.rest === i.rest);
    if (found) intervalIds.set(i.id, found.id);
    else if (!DEFAULT_INTERVALS.some((d) => d.id === i.id)) {
      const item = { ...i, id: merged.intervals.some((x) => x.id === i.id) ? uid() : i.id };
      merged.intervals.push(item);
      intervalIds.set(i.id, item.id);
    }
  }
  for (const h of incoming.habits) {
    const timer = { ...h.timer, intervalId: intervalIds.get(h.timer.intervalId) || '' };
    take('habits', { ...h, timer }, habitIds, (x) => same(x.name, h.name));
  }
  for (const b of incoming.books) {
    take('books', { ...b }, bookIds, (x) => same(x.title, b.title) && same(x.author, b.author));
  }
  const slot = (s) => [
    s.habitId || `practice:${s.practiceType}`, s.repeat,
    s.repeat === 'weekly' ? `${s.days.join(',')}~${s.until}` : s.date, s.time,
  ].join('|');
  for (const s of incoming.schedules) {
    const item = { ...s, days: [...s.days], habitId: s.habitId ? habitIds.get(s.habitId) : null };
    take('schedules', item, scheduleIds, (x) => slot(x) === slot(item));
  }
  const scheduleRef = (id) => (id ? scheduleIds.get(id) || id : null);
  const logIds = new Set(merged.logs.map((l) => l.id));
  for (const l of incoming.logs) {
    if (logIds.has(l.id)) {
      kept += 1;
      continue;
    }
    merged.logs.push({
      ...l,
      habitId: habitIds.get(l.habitId),
      bookId: l.bookId ? bookIds.get(l.bookId) || null : null,
      scheduleId: scheduleRef(l.scheduleId),
    });
    added.logs += 1;
  }
  const practiceIds = new Set(merged.practices.map((p) => p.id));
  for (const p of incoming.practices) {
    if (practiceIds.has(p.id)) {
      kept += 1;
      continue;
    }
    merged.practices.push({ ...p, scheduleId: scheduleRef(p.scheduleId) });
    added.practices += 1;
  }
  const wasEmpty = ['habits', 'logs', 'practices', 'books', 'schedules'].every((k) => base[k].length === 0);
  if (wasEmpty) merged.settings.weekStart = incoming.settings.weekStart;
  return { merged, added, kept };
}

/** What adding a backup would do: { added: { habits, logs, practices, books, schedules }, kept }. */
export function previewMerge(next) {
  const { added, kept } = mergeInto(data, next);
  return { added, kept };
}

/** Add a backup on top of this device's data (see mergeInto). Returns the counts and an undo. */
export function mergeBackup(next) {
  const before = structuredClone(data);
  const { merged, added, kept } = mergeInto(data, next);
  replaceAll(merged);
  commit();
  const undo = () => {
    replaceAll({ ...before, timer: data.timer }); // keep a timer started since
    commit();
  };
  return { added, kept, undo };
}

export function eraseAll() {
  replaceAll(emptyData());
  commit();
}
