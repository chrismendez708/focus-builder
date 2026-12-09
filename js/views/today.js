// Today: what's scheduled, checking off habits, starting a focus timer, and logging wrestling practice.
import {
  data, isDone, practiceStats, practicesByDate, latestFocusNote, dayAgenda, tracksWrestling, practicedOn,
} from '../store.js';
import { esc, todayKey, fmtDate, fmtMin, relDay } from '../utils.js';
import { icon } from '../ui.js';
import { GOLD, habitRow, habitSuggestions, agendaList } from './shared.js';

export function render() {
  const today = todayKey();
  const habits = data.habits;
  const onToday = (sum, entry) => (entry.date === today ? sum + entry.minutes : sum);
  const minutes = data.logs.reduce(onToday, 0) + data.practices.reduce(onToday, 0);

  return `
    <header class="view-head">
      <div>
        <p class="eyebrow">${fmtDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <h1>Today</h1>
      </div>
      <button type="button" class="btn sm" data-action="sched:open">${icon('clock')} Schedule</button>
    </header>

    ${habits.length || tracksWrestling() ? summary(habits, today, minutes) : ''}

    <div class="today-cols">
      <div class="today-main">
        <section class="card">
          <div class="card-head">
            <h2>Habits</h2>
            ${habits.length ? `<button type="button" class="text-btn" data-action="habit:new">${icon('plus')} New</button>` : ''}
          </div>
          ${habits.length
            ? `<ul class="habit-list">${habits.map((h) => habitRow(h, today)).join('')}</ul>`
            : habitSuggestions()}
        </section>
      </div>
      <div class="today-side">
        ${scheduleCard(today)}
        ${wrestlingCard(today)}
      </div>
    </div>`;
}

/**
 * "2 of 4 done" with one bar segment per habit, filled in that habit's color once it's done.
 * Wrestling counts as one of them, done once there's a practice today.
 */
function summary(habits, today, minutes) {
  const items = habits.map((h) => ({ color: h.color, done: isDone(h.id, today) }));
  if (tracksWrestling()) items.push({ color: GOLD, done: practicedOn(today) });
  const doneCount = items.filter((it) => it.done).length;
  let title = `${doneCount} of ${items.length} done`;
  if (doneCount === items.length) title = items.length === 1 ? 'Done for today' : `All ${items.length} habits done`;
  const segments = items.map((it) => `<i${it.done ? ` style="background:${it.color}"` : ''}></i>`).join('');
  return `<section class="summary">
    <div class="summary-text">
      <p class="summary-title">${title}</p>
      <p class="muted small">${minutes ? `${fmtMin(minutes)} logged today` : 'No time logged yet'}</p>
    </div>
    <div class="segbar" aria-hidden="true">${segments}</div>
  </section>`;
}

/** Today's scheduled items, each with Begin and Complete. Hidden on days with nothing scheduled. */
function scheduleCard(today) {
  const items = dayAgenda(today);
  if (!items.length) return '';
  const left = items.filter((it) => !it.done).length;
  return `<section class="card sched-card">
    <div class="card-head">
      <h2>Scheduled</h2>
      <span class="muted small">${left ? `${left} to go` : 'All done'}</span>
    </div>
    ${agendaList(items)}
  </section>`;
}

function wrestlingCard(today) {
  const stats = practiceStats();
  const all = practicesByDate();
  const todays = all.filter((p) => p.date === today).at(-1);
  const note = latestFocusNote();

  const action = todays
    ? `<button type="button" class="btn done-btn" data-action="practice:edit" data-id="${esc(todays.id)}">${icon('check')} Practice #${all.indexOf(todays) + 1}</button>`
    : `<button type="button" class="btn gold" data-action="practice:new">${icon('plus')} Log practice</button>`;

  return `<section class="card wrestle-card">
    <div class="card-head">
      <h2>Wrestling</h2>
      <a class="text-btn" href="#wrestling">Practice log ${icon('chevronRight')}</a>
    </div>
    <div class="wc-row">
      <div class="mini-stat"><b>${stats.week}</b><span>this week</span></div>
      <div class="mini-stat"><b>${stats.total}</b><span>all time</span></div>
      ${action}
    </div>
    ${note ? `<a class="focus-note" href="#wrestling">
      <span class="focus-note-label">Work on next practice</span>
      <span class="focus-note-text">${esc(note.change)}</span>
      <span class="focus-note-from">From ${esc(relDay(note.date))} · ${esc(note.type)}</span>
    </a>` : ''}
  </section>`;
}
