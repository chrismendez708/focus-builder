// Calendar: a square for every day, colored in when habits were done (brighter = more).
// Month shows the dates and time spent; Year zooms out to a GitHub-style overview.
// Tap any day to expand it and see which habits were done that day and for how long.
// Scheduled items never mark the squares: they show only in a tapped day (later days included).
import { data, getHabit, habitStreaks, dayAgenda } from '../store.js';
import {
  esc, todayKey, pad, parseKey, dateKey, addDays, startOfWeek, daysBetween, fmtMin, fmtMinShort, weekdayName, plural,
} from '../utils.js';
import { icon } from '../ui.js';
import { ACCENT, GOLD, heatVars, dayDetail } from './shared.js';

// View state (not saved).
let mode = 'month'; // 'month' | 'year'
let month = todayKey().slice(0, 7);
let filter = 'all'; // 'all' | 'wrestling' | a habit id
let selected = todayKey(); // the expanded day, or null
let animate = false; // play the expand animation on the next draw only

/** Wide screens fit a whole year on one row; phones split each year into two halves. */
export const wideYear = matchMedia('(min-width: 720px)');

/** Jump here from elsewhere with one habit selected. */
export function showHabit(id) {
  filter = id;
  mode = 'month';
  month = todayKey().slice(0, 7);
}

function shiftMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1, 12);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** How far ahead the month view goes, for looking at what's scheduled. */
const lastMonth = (today) => shiftMonth(today.slice(0, 7), 12);

export const actions = {
  'cal:mode': (el) => { mode = el.dataset.mode === 'year' ? 'year' : 'month'; return 'render'; },
  'cal:prev': () => { month = shiftMonth(month, -1); return 'render'; },
  'cal:next': () => { month = shiftMonth(month, 1); return 'render'; },
  'cal:today': () => { month = todayKey().slice(0, 7); return 'render'; },
  'cal:filter': (el) => { filter = el.dataset.filter; return 'render'; },
  'cal:pick': (el) => {
    selected = selected === el.dataset.date ? null : el.dataset.date;
    animate = Boolean(selected);
    return 'render';
  },
  'cal:month': (el) => { month = el.dataset.month; mode = 'month'; return 'render'; },
};

export function render() {
  if (filter !== 'all' && filter !== 'wrestling' && !getHabit(filter)) filter = 'all';
  const today = todayKey();
  if (month > lastMonth(today)) month = lastMonth(today);

  const score = scorer();
  let color = ACCENT;
  if (filter === 'wrestling') color = GOLD;
  else if (filter !== 'all') color = getHabit(filter).color;
  const body = mode === 'year' ? yearView(score, today) : monthView(score, today);
  animate = false;

  return `
    <header class="view-head">
      <div><p class="eyebrow">History</p><h1>Calendar</h1></div>
      <div class="segmented" role="group" aria-label="Zoom">
        <button type="button" data-action="cal:mode" data-mode="month" aria-pressed="${mode === 'month'}">Month</button>
        <button type="button" data-action="cal:mode" data-mode="year" aria-pressed="${mode === 'year'}">Year</button>
      </div>
    </header>

    ${filterChips()}

    <div class="cal-body ${mode}" style="${heatVars(color)}">${body}</div>`;
}

// ---------- Scoring: how strongly to color each day

/** Returns date -> { level 0–4, minutes, count, practice, text } for the current filter. */
function scorer() {
  const habitDays = new Map(); // date -> Map(habitId -> minutes)
  for (const l of data.logs) {
    let day = habitDays.get(l.date);
    if (!day) habitDays.set(l.date, (day = new Map()));
    day.set(l.habitId, (day.get(l.habitId) || 0) + l.minutes);
  }
  const practiceDays = new Map(); // date -> { count, minutes }
  for (const p of data.practices) {
    const day = practiceDays.get(p.date) || { count: 0, minutes: 0 };
    day.count += 1;
    day.minutes += p.minutes;
    practiceDays.set(p.date, day);
  }
  const none = { level: 0, minutes: 0, count: 0, practice: false, text: 'nothing logged' };

  if (filter === 'wrestling') {
    return (key) => {
      const p = practiceDays.get(key);
      if (!p) return none;
      return {
        level: 4, minutes: p.minutes, count: p.count, practice: true,
        text: `${plural(p.count, 'practice')}${p.minutes ? `, ${fmtMin(p.minutes)}` : ''}`,
      };
    };
  }

  if (filter === 'all') {
    // Brighter = more of your habits done that day; full color = all of them.
    const total = data.habits.length;
    return (key) => {
      const day = habitDays.get(key);
      const practice = practiceDays.has(key);
      if (!day) return practice ? { ...none, practice, text: 'practice' } : none;
      let minutes = 0;
      day.forEach((m) => { minutes += m; });
      const count = day.size;
      const level = count >= total ? 4 : Math.max(1, Math.min(3, Math.ceil((3 * count) / total)));
      return {
        level, minutes, count, practice,
        text: `${count} of ${plural(total, 'habit')}${minutes ? `, ${fmtMin(minutes)}` : ''}${practice ? ', practice' : ''}`,
      };
    };
  }

  // One habit: brighter = more time. Full color = the daily goal, or (with no goal)
  // one of its longer days. A day checked off without time counts as solid.
  const h = getHabit(filter);
  const amounts = [];
  habitDays.forEach((day) => { if (day.get(h.id)) amounts.push(day.get(h.id)); });
  amounts.sort((a, b) => a - b);
  const full = h.goal || amounts[Math.floor(0.75 * (amounts.length - 1))] || 1;
  const checkLevel = amounts.length ? 3 : 4;
  return (key) => {
    const minutes = habitDays.get(key)?.get(h.id);
    if (minutes === undefined) return none;
    let level = checkLevel;
    if (minutes) level = minutes >= full ? 4 : 1 + Math.floor((3 * minutes) / full);
    return { level, minutes, count: 1, practice: false, text: minutes ? fmtMin(minutes) : 'done' };
  };
}

/** Totals for the days from `start` to `end` (only up to today). */
function tally(start, end, score, today) {
  const t = { days: 0, minutes: 0, count: 0, practices: 0 };
  const last = end < today ? end : today;
  for (let key = start; key <= last; key = addDays(key, 1)) {
    const s = score(key);
    if (s.level) t.days += 1;
    t.minutes += s.minutes;
    t.count += s.count;
  }
  t.practices = data.practices.filter((p) => p.date >= start && p.date <= last).length;
  return t;
}

const expansion = (date) => `<div class="expand${animate ? ' anim' : ''}">${dayDetail(date)}</div>`;

// ---------- Month view

function monthView(score, today) {
  const current = today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const ws = data.settings.weekStart;
  const firstDay = parseKey(`${month}-01`);
  const lead = (firstDay.getDay() - ws + 7) % 7;

  const keys = Array(lead).fill(null);
  for (let d = 1; d <= daysInMonth; d += 1) keys.push(`${month}-${pad(d)}`);
  while (keys.length % 7) keys.push(null);

  let grid = '';
  for (let i = 0; i < 7; i += 1) grid += `<span class="dow">${weekdayName((i + ws) % 7, 'short')}</span>`;
  for (let r = 0; r < keys.length; r += 7) {
    const week = keys.slice(r, r + 7);
    grid += week.map((key) => monthCell(key, score, today)).join('');
    // The expanded day opens right under its week.
    if (selected && week.includes(selected)) grid += expansion(selected);
  }

  return `<div class="cal-cols">
    <section class="card cal">
      <div class="cal-nav">
        <button type="button" class="icon-btn" data-action="cal:prev" aria-label="Previous month">${icon('chevronLeft')}</button>
        <h2>${firstDay.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
        <button type="button" class="icon-btn" data-action="cal:next" aria-label="Next month"${month >= lastMonth(today) ? ' disabled' : ''}>${icon('chevronRight')}</button>
      </div>
      <div class="mgrid">${grid}</div>
      <div class="cal-foot">
        ${legend(true)}
        ${month !== current ? '<button type="button" class="text-btn" data-action="cal:today">Back to this month</button>' : ''}
      </div>
    </section>
    ${monthStats(score, today, daysInMonth)}
  </div>`;
}

function monthCell(key, score, today) {
  if (!key) return '<span class="cell blank" aria-hidden="true"></span>';
  const day = Number(key.slice(8));
  const longDate = parseKey(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  if (key > today) {
    return `<button type="button" class="cell future${key === selected ? ' sel' : ''}"
      data-action="cal:pick" data-date="${key}" aria-expanded="${key === selected}" aria-label="${esc(`${longDate}: coming up`)}">
      <span class="num">${day}</span>
    </button>`;
  }
  const s = score(key);
  const label = `${longDate}: ${s.text}`;
  return `<button type="button" class="cell l${s.level}${key === today ? ' today' : ''}${key === selected ? ' sel' : ''}"
    data-action="cal:pick" data-date="${key}" aria-expanded="${key === selected}" aria-label="${esc(label)}">
    <span class="num">${day}</span>${s.practice && filter === 'all' ? '<i class="pmark"></i>' : ''}${s.minutes ? `<span class="mins">${fmtMinShort(s.minutes)}</span>` : ''}
  </button>`;
}

function monthStats(score, today, daysInMonth) {
  const start = `${month}-01`;
  const end = `${month}-${pad(daysInMonth)}`;
  const name = parseKey(start).toLocaleDateString(undefined, { month: 'long' });
  const stats = (title, items) => `<section class="card cal-stats">
    <h2 class="card-title">${esc(title)}</h2>
    <div class="stat-row" style="--cols:${items.length === 4 ? 2 : items.length}">${items.map(([value, label]) => `<div class="stat"><b>${value}</b><span>${label}</span></div>`).join('')}</div>
  </section>`;

  if (start > today) {
    // A month that hasn't started: count what's scheduled instead of what was done.
    const counts = (s) => filter === 'all' || (filter === 'wrestling' ? !s.habitId : s.habitId === filter);
    let items = 0;
    let practices = 0;
    let planned = 0;
    for (let key = start; key <= end; key = addDays(key, 1)) {
      dayAgenda(key).forEach(({ schedule: s }) => {
        if (!counts(s)) return;
        items += 1;
        planned += s.minutes;
        if (!s.habitId) practices += 1;
      });
    }
    if (filter === 'all') {
      return stats(`${name}, planned`, [[items, 'scheduled'], [practices, practices === 1 ? 'practice' : 'practices']]);
    }
    let unit = items === 1 ? 'session' : 'sessions';
    if (filter === 'wrestling') unit = items === 1 ? 'practice' : 'practices';
    return stats(`${name}, planned`, [[items, unit], [fmtMin(planned), 'planned time']]);
  }

  const t = tally(start, end, score, today);

  if (filter === 'all') {
    return stats(`${name} at a glance`, [
      [t.days, t.days === 1 ? 'day with a habit' : 'days with a habit'],
      [fmtMin(t.minutes), 'habit time'],
      [t.practices, t.practices === 1 ? 'practice' : 'practices'],
    ]);
  }
  if (filter === 'wrestling') {
    return stats(`Wrestling in ${name}`, [
      [t.count, t.count === 1 ? 'practice' : 'practices'],
      [fmtMin(t.minutes), 'on the mat'],
    ]);
  }
  const h = getHabit(filter);
  const daysSoFar = month === today.slice(0, 7) ? Number(today.slice(8)) : daysInMonth;
  const { current, best } = habitStreaks(h.id);
  return stats(`${h.name} in ${name}`, [
    [`${t.days}<small>/${daysSoFar}</small>`, 'days done'],
    [fmtMin(t.minutes), 'time spent'],
    [current, 'day streak'],
    [best, 'best streak'],
  ]);
}

// ---------- Year view (zoomed out)

function yearView(score, today) {
  const thisYear = Number(today.slice(0, 4));
  let first = thisYear;
  for (const l of data.logs) first = Math.min(first, Number(l.date.slice(0, 4)));
  for (const p of data.practices) first = Math.min(first, Number(p.date.slice(0, 4)));
  first = Math.max(first, thisYear - 50);
  let html = '';
  for (let year = thisYear; year >= first; year -= 1) html += yearCard(year, score, today, year === thisYear);
  return html;
}

function yearCard(year, score, today, showLegend) {
  const parts = wideYear.matches
    ? [[`${year}-01-01`, `${year}-12-31`]]
    : [[`${year}-01-01`, `${year}-06-30`], [`${year}-07-01`, `${year}-12-31`]];
  const t = tally(`${year}-01-01`, `${year}-12-31`, score, today);
  let summary = `${plural(t.days, 'day')}${t.minutes ? ` · ${fmtMin(t.minutes)}` : ''}`;
  if (filter === 'wrestling') summary = `${plural(t.count, 'practice')}${t.minutes ? ` · ${fmtMin(t.minutes)}` : ''}`;

  return `<section class="card ycard">
    <div class="yhead"><h2>${year}</h2><span>${summary}</span></div>
    ${parts.map(([start, end]) => graph(start, end, score, today)
      + (selected && selected >= start && selected <= end ? expansion(selected) : '')).join('')}
    ${showLegend ? `<div class="cal-foot">${legend(false)}</div>` : ''}
  </section>`;
}

/** GitHub-style grid: one column per week, one row per weekday. */
function graph(start, end, score, today) {
  const ws = data.settings.weekStart;
  const wide = wideYear.matches;
  const gridStart = startOfWeek(start, ws);
  const cols = Math.floor(daysBetween(gridStart, end) / 7) + 1;
  const year = start.slice(0, 4);

  // Each month's label sits over the first week that starts inside that month.
  let months = '';
  for (let m = Number(start.slice(5, 7)); m <= Number(end.slice(5, 7)); m += 1) {
    const first = `${year}-${pad(m)}-01`;
    const col = Math.ceil(daysBetween(gridStart, first) / 7) + 1;
    if (col > cols) continue;
    const date = parseKey(first);
    const name = date.toLocaleDateString(undefined, { month: 'short' });
    months += `<button type="button" class="ym" style="grid-column:${col}" data-action="cal:month" data-month="${year}-${pad(m)}"
      aria-label="Open ${date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}">${name}</button>`;
  }

  let days = '';
  for (let i = 0; i < 7; i += 1) days += `<span>${weekdayName((i + ws) % 7, wide ? 'short' : 'narrow')}</span>`;

  const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  let cells = '';
  const d = parseKey(gridStart);
  for (let i = 0; i < cols * 7; i += 1) {
    const key = dateKey(d);
    if (key < start || key > end) cells += '<span class="yc out"></span>';
    else if (key > today) {
      const label = esc(fmt.format(d));
      cells += `<button type="button" class="yc future${key === selected ? ' sel' : ''}" data-action="cal:pick" data-date="${key}" aria-expanded="${key === selected}" title="${label}" aria-label="${label}: coming up"></button>`;
    } else {
      const s = score(key);
      const label = esc(`${fmt.format(d)}: ${s.text}`);
      cells += `<button type="button" class="yc l${s.level}${key === today ? ' today' : ''}${key === selected ? ' sel' : ''}" data-action="cal:pick" data-date="${key}" aria-expanded="${key === selected}" title="${label}" aria-label="${label}"></button>`;
    }
    d.setDate(d.getDate() + 1);
  }

  return `<div class="yg${wide ? ' wide' : ''}" style="--cols:${cols}">
    <div class="yg-months">${months}</div>
    <div class="yg-days" aria-hidden="true">${days}</div>
    <div class="yg-cells">${cells}</div>
  </div>`;
}

// ---------- Filters and legend

function filterChips() {
  const items = [
    { id: 'all', label: 'All habits', color: ACCENT },
    { id: 'wrestling', label: 'Wrestling', color: GOLD },
    ...data.habits.map((h) => ({ id: h.id, label: h.name, color: h.color })),
  ];
  return `<div class="chips" role="group" aria-label="Show on the calendar">${items.map((c) => {
    const on = filter === c.id;
    return `<button type="button" class="chip${on ? ' on' : ''}" data-action="cal:filter" data-filter="${esc(c.id)}" style="--c:${c.color}" aria-pressed="${on}"><i class="chip-sq"></i>${esc(c.label)}</button>`;
  }).join('')}</div>`;
}

function legend(inMonth) {
  const scale = [0, 1, 2, 3, 4].map((l) => `<i class="l${l}"></i>`).join('');
  let hint = 'Colored = a practice day';
  if (filter === 'all') hint = 'Brighter = more of your habits done';
  else if (filter !== 'wrestling') hint = 'Brighter = more time';
  return `<div class="legend">
    <span class="legend-scale">Less ${scale} More</span>
    ${inMonth && filter === 'all' ? '<span class="legend-item"><i class="pmark"></i>Practice</span>' : ''}
    <span class="legend-hint">${hint}</span>
  </div>`;
}
