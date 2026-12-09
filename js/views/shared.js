// Pieces of UI used on more than one screen.
import {
  data, getHabit, getBook, minutesFor, isDone, habitStreaks, logsFor, practicesByDate, dayAgenda, readingBooks, planRounds,
  tracksWrestling,
} from '../store.js';
import {
  esc, fmtMin, fmtTime, fmtTimeRange, fmtClock, todayKey, relDay, fmtDate, mixHex, plural, weekdayName,
} from '../utils.js';
import { icon } from '../ui.js';

// Theme colors JavaScript needs (keep them the same as the top of css/styles.css).
export const ACCENT = '#5fb7a2'; // teal
export const GOLD = '#e2b15b'; // honey, for wrestling
const CELL = '#41342a'; // an empty calendar square

/** One-shot animation flag: "habitId|date" of the habit that was just checked off. */
export const fx = { pop: null };

/** Set by app.js when the browser offers to install the app. */
export const appState = { installPrompt: null };

export const SUGGESTED_HABITS = ['Lift', 'Run', 'Stretch', 'Film study', 'Study', 'Read'];

const LEVELS = [0.3, 0.52, 0.76, 1];
/** Inline CSS variables --l1 … --l4: four shades of `color`, from faint to full. */
export const heatVars = (color) => LEVELS.map((t, i) => `--l${i + 1}:${mixHex(color, CELL, t)}`).join(';');

/**
 * A habit with its check box for one day.
 * Today it also gets a timer button; with `entries` it lists that day's timed/noted entries.
 */
export function habitRow(h, date, { entries = false } = {}) {
  const minutes = minutesFor(h.id, date);
  const done = isDone(h.id, date);
  const isToday = date === todayKey();
  const timing = data.timer?.habitId === h.id;

  const meta = [];
  if (timing) meta.push('<span class="live-dot"></span>Timing now');
  // A habit that tracks books shows the book being read (or timed) today.
  const book = h.books && isToday ? (timing ? getBook(data.timer.bookId) : readingBooks()[0]) : null;
  if (book) meta.push(`<span class="hm-book">${esc(book.title)}</span>`);
  if (minutes) meta.push(h.goal ? `${fmtMin(minutes)} of ${fmtMin(h.goal)}` : fmtMin(minutes));
  else if (done) meta.push('Done');
  else if (h.goal) meta.push(`Goal ${fmtMin(h.goal)}`);
  if (isToday) {
    const streak = habitStreaks(h.id).current;
    if (streak >= 2) meta.push(`${streak}-day streak`);
  }
  if (!meta.length && !data.logs.some((l) => l.habitId === h.id)) meta.push('Tap the box when it’s done');

  let timerButton = '';
  if (isToday) {
    timerButton = timing
      ? `<button type="button" class="icon-btn live" data-action="timer:focus" aria-label="Open the running timer">${icon('timer')}</button>`
      : `<button type="button" class="icon-btn" data-action="timer:start" data-id="${esc(h.id)}" aria-label="Start a timer for ${esc(h.name)}">${icon('play')}</button>`;
  }

  // Goal progress: a checked-off day without logged time counts as complete.
  const progress = done && !minutes ? 1 : minutes / (h.goal || 1);
  const bar = h.goal
    ? `<div class="goalbar" aria-hidden="true"><i style="width:${Math.round(Math.min(1, progress) * 100)}%"></i></div>`
    : '';

  return `<li class="habit-row${done ? ' is-done' : ''}${fx.pop === `${h.id}|${date}` ? ' pop' : ''}" style="--c:${h.color}">
    <div class="habit-main">
      <button type="button" class="check" data-action="habit:check" data-id="${esc(h.id)}" data-date="${date}"
        aria-pressed="${done}" aria-label="${esc(h.name)}: ${done ? 'done' : 'mark as done'}"><span class="box">${done ? icon('check') : ''}</span></button>
      <div class="habit-text">
        <div class="habit-name">${esc(h.name)}</div>
        ${meta.length ? `<div class="habit-meta">${meta.join(' · ')}</div>` : ''}
        ${bar}
      </div>
      ${timerButton}
      <button type="button" class="icon-btn" data-action="log:new" data-id="${esc(h.id)}" data-date="${date}" aria-label="Log time for ${esc(h.name)}">${icon('plus')}</button>
    </div>
    ${entries ? entryList(h, date) : ''}
  </li>`;
}

function entryList(h, date) {
  const items = logsFor(h.id, date).filter((l) => l.minutes || l.note || l.bookId);
  if (!items.length) return '';
  return `<ul class="entries">${items.map((l) => {
    const text = [l.start ? fmtTimeRange(l.start, l.end) : '', getBook(l.bookId)?.title, l.note].filter(Boolean).join(' · ');
    return `
    <li><button type="button" class="entry" data-action="log:edit" data-id="${esc(l.id)}"
      aria-label="Edit ${esc(h.name)} entry: ${l.minutes ? fmtMin(l.minutes) : 'no time'}${text ? `, ${esc(text)}` : ''}">
      <span class="entry-min">${l.minutes ? fmtMin(l.minutes) : '—'}</span>
      <span class="entry-note">${text ? esc(text) : '<span class="faint">No note</span>'}</span>
      ${icon('chevronRight', 'entry-chev')}
    </button></li>`;
  }).join('')}
  </ul>`;
}

/** A wrestling practice with its notes. `number` is its position in the all-time count. */
export function practiceCard(p, number) {
  const notes = [
    p.learned ? `<div class="note learned"><span class="note-label">What I learned</span><p>${esc(p.learned)}</p></div>` : '',
    p.change ? `<div class="note change"><span class="note-label">What I need to change</span><p>${esc(p.change)}</p></div>` : '',
  ].join('');
  // Each part stays on one line, so a narrow card wraps only between them.
  const when = [p.start ? fmtTimeRange(p.start, p.end) : '', p.minutes ? fmtMin(p.minutes) : '']
    .filter(Boolean).map((part) => ` · <span>${esc(part)}</span>`).join('');
  return `<article class="practice">
    <header class="practice-head">
      <div class="practice-when"><b>${esc(relDay(p.date))}</b>${when}</div>
      <span class="badge">${esc(p.type)}</span>
      ${number ? `<span class="practice-num">#${number}</span>` : ''}
      <button type="button" class="icon-btn sm ghost" data-action="practice:edit" data-id="${esc(p.id)}" aria-label="Edit practice">${icon('edit')}</button>
    </header>
    ${notes || `<button type="button" class="add-notes" data-action="practice:edit" data-id="${esc(p.id)}">${icon('plus')} Add notes</button>`}
  </article>`;
}

// ---------- Schedule

/** What a schedule (or anything with habitId / practiceType) is for: a name and a color. */
export function scheduleSubject(s) {
  if (!s.habitId) return { name: s.practiceType || 'Practice', color: GOLD };
  const h = getHabit(s.habitId);
  return { name: h ? h.name : 'Habit', color: h ? h.color : ACCENT };
}

/**
 * The running timer's name and color (null when no timer runs).
 * `habit` is set for habit timers, and `book` when one is being read.
 */
export function timerSubject(t = data.timer) {
  if (!t) return null;
  if (!t.habitId) return { name: t.practiceType || 'Practice', color: GOLD, habit: null, book: null };
  const habit = getHabit(t.habitId);
  return habit ? { name: habit.name, color: habit.color, habit, book: getBook(t.bookId) || null } : null;
}

/** The clock for a timer phase: time left in this focus or break when counting down, else time so far. */
export const timerClock = (phase) => (phase.countdown
  ? fmtClock(Math.ceil(phase.remainingMs / 1000) * 1000)
  : fmtClock(phase.focusMs));

/** How full each round of a count-down is (0 to 1), from the focus time done so far. */
export function roundFills(plan, phase) {
  let before = 0;
  return planRounds(plan).map((minutes) => {
    const len = minutes * 60000;
    const fill = Math.min(1, Math.max(0, (phase.focusMs - before) / len));
    before += len;
    return fill;
  });
}

/** A bar for each round of a count-down (the gaps are its breaks), filling up as you go. */
export function timerRounds(t, phase) {
  const fills = roundFills(t.plan, phase);
  return `<div class="focus-rounds" data-timer-rounds aria-hidden="true">${planRounds(t.plan).map((minutes, i) =>
    `<i style="flex-grow:${minutes}"><b style="width:${(fills[i] * 100).toFixed(2)}%"></b></i>`).join('')}</div>`;
}

/** "Mar 3", or "Mar 3, 2025" in another year. */
export const shortDate = (key) => fmtDate(key, {
  month: 'short', day: 'numeric', ...(key.slice(0, 4) === todayKey().slice(0, 4) ? {} : { year: 'numeric' }),
});

/** "Every Monday", "Mon, Wed, Fri", "Weekdays", "Every day" (listed from the first day of the week). */
export function daysLabel(days) {
  const set = new Set(days);
  if (set.size === 7) return 'Every day';
  if (set.size === 1) return `Every ${weekdayName(days[0], 'long')}`;
  if (set.size === 5 && !set.has(0) && !set.has(6)) return 'Weekdays';
  if (set.size === 2 && set.has(0) && set.has(6)) return 'Weekends';
  const ws = data.settings.weekStart;
  return [0, 1, 2, 3, 4, 5, 6].map((i) => (i + ws) % 7).filter((d) => set.has(d)).map((d) => weekdayName(d)).join(', ');
}

/** When a schedule happens, as plain text: "Weekdays · from Jan 5 · 3:30 PM · 2h". */
export function scheduleWhen(s) {
  const today = todayKey();
  const parts = [];
  if (s.repeat === 'weekly') {
    parts.push(daysLabel(s.days));
    if (s.date > today) parts.push(`from ${shortDate(s.date)}`);
    if (s.until) parts.push(`${s.until < today ? 'ended' : 'until'} ${shortDate(s.until)}`);
  } else {
    parts.push(relDay(s.date));
  }
  if (s.time) parts.push(fmtTime(s.time));
  if (s.minutes) parts.push(fmtMin(s.minutes));
  return parts.join(' · ');
}

/**
 * Scheduled items (from dayAgenda) with what you can do about each one: today, Begin (starts the
 * timer) or Complete (logs it without timing); earlier days, Complete; later days, nothing yet.
 * Tapping an open item changes its schedule; tapping a done one edits what was logged.
 */
export function agendaList(items, { showDay = false } = {}) {
  if (!items.length) return '';
  const today = todayKey();
  return `<ul class="ag">${items.map((it) => agendaRow(it, today, showDay)).join('')}</ul>`;
}

function agendaRow({ schedule: s, date, entry, done }, today, showDay) {
  const { name, color } = scheduleSubject(s);
  const t = data.timer;
  const timing = Boolean(t && t.scheduleId === s.id && t.date === date);
  const ref = `data-id="${esc(s.id)}" data-date="${date}"`;

  const meta = [];
  if (showDay) meta.push(relDay(date));
  if (s.time) meta.push(fmtTime(s.time));
  if (timing) meta.push('<span class="live-dot"></span>In progress');
  else if (done) meta.push(entry.minutes ? `Done · ${fmtMin(entry.minutes)}` : 'Done');
  else {
    if (s.minutes) meta.push(fmtMin(s.minutes));
    if (date < today) meta.push('<span class="ag-late">Not done</span>');
  }

  let actions = '';
  if (timing) {
    actions = `<button type="button" class="btn sm tint" data-action="timer:focus">${icon('timer')} Open</button>`;
  } else if (!done && date <= today) {
    const complete = `<button type="button" class="btn sm tint" data-action="sched:done" ${ref}>${icon('check')} Complete</button>`;
    actions = date === today
      ? `<button type="button" class="btn sm" data-action="sched:begin" ${ref}>${icon('play')} Begin</button>${complete}`
      : complete;
  }

  return `<li class="ag-item${done ? ' done' : ''}" style="--c:${color}">
    <span class="ag-sq" aria-hidden="true">${done ? icon('check') : ''}</span>
    <button type="button" class="ag-text" data-action="${done ? 'sched:entry' : 'sched:edit'}" ${ref}
      title="${done ? 'Edit what you logged' : 'Change this schedule'}">
      <span class="ag-name">${esc(name)}</span>
      ${meta.length ? `<span class="ag-meta">${meta.join(' · ')}</span>` : ''}
    </button>
    ${actions ? `<div class="ag-acts">${actions}</div>` : ''}
  </li>`;
}

/**
 * Everything on one day: each habit done with its time and notes, then wrestling, then anything
 * scheduled that isn't done yet. Later days show only what's scheduled.
 * Shown when a day is expanded on the calendar.
 */
export function dayDetail(date) {
  const today = todayKey();
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  const title = fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  const agenda = dayAgenda(date);

  if (date > today) {
    return `<div class="detail">
      <div class="detail-head">
        <div class="detail-title">
          <b>${title}</b>
          <span>${agenda.length ? `${agenda.length} scheduled` : 'Nothing scheduled'}</span>
        </div>
        <button type="button" class="btn sm" data-action="sched:new" data-date="${date}">${icon('plus')} Schedule</button>
      </div>
      ${agenda.length ? `<div class="dl-section">${agendaList(agenda)}</div>` : ''}
    </div>`;
  }

  const all = practicesByDate();
  const practices = all.filter((p) => p.date === date);
  const done = data.habits.filter((h) => isDone(h.id, date));
  const missed = data.habits.filter((h) => !isDone(h.id, date));
  const minutes = done.reduce((sum, h) => sum + minutesFor(h.id, date), 0);
  const open = agenda.filter((it) => !it.done);

  const habitItems = done.map((h) => {
    const time = minutesFor(h.id, date);
    const logs = logsFor(h.id, date);
    const books = [...new Set(logs.map((l) => getBook(l.bookId)?.title).filter(Boolean))];
    const notes = [...books, ...logs.map((l) => l.note).filter(Boolean)];
    return `<li style="--c:${h.color}">
      <i class="sq"></i>
      <span class="dl-name">${esc(h.name)}</span>
      <span class="dl-time">${time ? fmtMin(time) : 'Done'}</span>
      ${notes.length ? `<span class="dl-note">${esc(notes.join(' · '))}</span>` : ''}
    </li>`;
  }).join('');

  const practiceItems = practices.map((p) => `<li style="--c:${GOLD}">
      <i class="sq"></i>
      <span class="dl-name">${esc(p.type)} <span class="faint">#${all.indexOf(p) + 1}</span></span>
      <span class="dl-time">${p.minutes ? fmtMin(p.minutes) : ''}</span>
      ${p.change ? `<span class="dl-note">To change: ${esc(p.change)}</span>` : ''}
    </li>`).join('');

  // Wrestling counts as one of the habits: done on a day with a practice.
  const total = minutes + practices.reduce((sum, p) => sum + p.minutes, 0);
  const parts = [];
  if (done.length) parts.push(plural(done.length, 'habit'));
  if (practices.length) parts.push(plural(practices.length, 'practice'));
  if (total) parts.push(fmtMin(total));
  const empty = !done.length && !practices.length;
  const notDone = missed.map((h) => h.name);
  if (!practices.length && tracksWrestling()) notDone.push('Wrestling');

  return `<div class="detail">
    <div class="detail-head">
      <div class="detail-title">
        <b>${title}</b>
        <span>${empty ? 'Nothing logged' : parts.join(' · ')}</span>
      </div>
      <button type="button" class="btn sm" data-action="day:open" data-date="${date}">${empty ? `${icon('plus')} Log` : `${icon('edit')} Edit`}</button>
    </div>
    ${empty ? '' : `<ul class="dl">${habitItems}${practiceItems}</ul>`}
    ${notDone.length && !empty ? `<p class="dl-missed">Not done: ${notDone.map(esc).join(', ')}</p>` : ''}
    ${open.length ? `<div class="dl-section"><p class="dl-label">Scheduled</p>${agendaList(open)}</div>` : ''}
  </div>`;
}

/** First-run state: one-tap starter habits. */
export function habitSuggestions() {
  return `<div class="empty">
    <p class="empty-title">What do you want to build?</p>
    <p class="muted small">Pick a starter habit or make your own. You can change it any time.</p>
    <div class="suggest">${SUGGESTED_HABITS.map((name, i) => `
      <button type="button" class="chip" data-action="habit:suggest" data-index="${i}">${esc(name)}</button>`).join('')}
    </div>
    <button type="button" class="btn primary" data-action="habit:new">${icon('plus')} Create your own</button>
  </div>`;
}
