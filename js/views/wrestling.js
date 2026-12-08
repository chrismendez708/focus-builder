// Wrestling: the next scheduled practice, practice count, and notes on what you learned and what to change.
import { practiceStats, practicesByDate, latestFocusNote, nextScheduledPractice } from '../store.js';
import { esc, fmtMinShort, relDay, plural, parseKey } from '../utils.js';
import { icon } from '../ui.js';
import { practiceCard, agendaList } from './shared.js';

let typeFilter = 'all';

export const actions = {
  'wr:filter': (el) => { typeFilter = el.dataset.type; return 'render'; },
};

export function render() {
  const stats = practiceStats();
  const all = practicesByDate();
  const numbers = new Map(all.map((p, i) => [p.id, i + 1]));
  const typeCounts = new Map();
  all.forEach((p) => typeCounts.set(p.type, (typeCounts.get(p.type) || 0) + 1));
  if (typeFilter !== 'all' && !typeCounts.has(typeFilter)) typeFilter = 'all';
  const shown = all.filter((p) => typeFilter === 'all' || p.type === typeFilter).reverse();
  const note = latestFocusNote();

  return `
    <header class="view-head">
      <div><p class="eyebrow">Practice log</p><h1>Wrestling</h1></div>
      <button type="button" class="btn gold sm" data-action="practice:new">${icon('plus')} Log practice</button>
    </header>

    <section class="wr-stats">
      <div class="wr-total"><b>${stats.total}</b><span>${stats.total === 1 ? 'practice' : 'practices'} logged</span></div>
      <div class="wr-mini"><b>${stats.week}</b><span>this week</span></div>
      <div class="wr-mini"><b>${stats.month}</b><span>this month</span></div>
      <div class="wr-mini"><b>${fmtMinShort(stats.minutes)}</b><span>mat time</span></div>
    </section>

    <div class="wr-cols has-side">
      <aside class="wr-side">
        ${nextPracticeCard()}
        ${note ? `<section class="card focus-card">
          <p class="focus-note-label">Work on next practice</p>
          <p class="focus-card-text">${esc(note.change)}</p>
          <p class="muted small">From ${esc(relDay(note.date))} · ${esc(note.type)}</p>
        </section>` : ''}
      </aside>
      <div class="wr-main">
        ${typeCounts.size > 1 ? typeChips(typeCounts, all.length) : ''}
        ${shown.length ? monthGroups(shown, numbers) : emptyState()}
      </div>
    </div>`;
}

/** The next practice on the schedule (Begin / Complete once it's today), or a way to schedule some. */
function nextPracticeCard() {
  const next = nextScheduledPractice();
  return `<section class="card next-card">
    <div class="card-head">
      <h2>Next practice</h2>
      ${next ? `<button type="button" class="text-btn" data-action="sched:open">${icon('clock')} Schedule</button>` : ''}
    </div>
    ${next
      ? agendaList([next], { showDay: true })
      : `<p class="muted small">Nothing scheduled. Add your practice days and they’ll show up here and on Today.</p>
        <button type="button" class="btn gold sm next-add" data-action="sched:new" data-kind="wrestling">${icon('plus')} Schedule practices</button>`}
  </section>`;
}

function typeChips(counts, total) {
  const chip = (type, label, count) => `<button type="button" class="chip${typeFilter === type ? ' on' : ''}"
    data-action="wr:filter" data-type="${esc(type)}" style="--c:var(--gold)" aria-pressed="${typeFilter === type}">${esc(label)} <span class="chip-count">${count}</span></button>`;
  return `<div class="chips" role="group" aria-label="Filter by type">
    ${chip('all', 'All', total)}
    ${[...counts].map(([type, count]) => chip(type, type, count)).join('')}
  </div>`;
}

/** Newest first, with a heading for each month. */
function monthGroups(items, numbers) {
  const groups = new Map();
  items.forEach((p) => {
    const key = p.date.slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  });
  return [...groups].map(([ym, list]) => {
    const label = parseKey(`${ym}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    return `<h3 class="group-label">${label}<span>${plural(list.length, 'practice')}</span></h3>
      <div class="practice-list">${list.map((p) => practiceCard(p, numbers.get(p.id))).join('')}</div>`;
  }).join('');
}

function emptyState() {
  return `<section class="card empty">
    <p class="empty-title">No practices logged yet</p>
    <p class="muted small">After each practice, log it here and jot down what you learned and what you need to fix. Your practice count adds up automatically.</p>
    <button type="button" class="btn gold" data-action="practice:new">${icon('plus')} Log your first practice</button>
  </section>`;
}
