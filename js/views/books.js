// Books: what you're reading, the time read for each book, and the books you've finished.
import { data, bookTotals, readingBooks, finishedBooks, bookHabits } from '../store.js';
import { esc, fmtMin, fmtMinShort, relDay, plural, todayKey } from '../utils.js';
import { icon } from '../ui.js';
import { ACCENT, shortDate } from './shared.js';

/** "today", "yesterday", or a date, to follow "last read". */
function lastRead(date) {
  const day = relDay(date);
  return day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day;
}

export function render() {
  const totals = bookTotals();
  const reading = readingBooks(totals);
  const finished = finishedBooks();
  const year = todayKey().slice(0, 4);
  const color = bookHabits()[0]?.color || ACCENT;
  let minutes = 0;
  totals.forEach((t) => { minutes += t.minutes; });

  const head = `
    <header class="view-head">
      <div><p class="eyebrow">Reading</p><h1>Books</h1></div>
      ${data.books.length ? `<button type="button" class="btn primary sm" data-action="book:new">${icon('plus')} Add book</button>` : ''}
    </header>`;
  if (!data.books.length) return `${head}${emptyState()}`;

  return `${head}
    <section class="wr-stats bk-stats" style="--c:${color}">
      <div class="wr-total"><b>${finished.length}</b><span>${finished.length === 1 ? 'book' : 'books'} read</span></div>
      <div class="wr-mini"><b>${finished.filter((b) => b.finishedOn.startsWith(year)).length}</b><span>read in ${year}</span></div>
      <div class="wr-mini"><b>${fmtMinShort(minutes)}</b><span>time read</span></div>
      <div class="wr-mini"><b>${reading.length}</b><span>reading now</span></div>
    </section>

    <h3 class="group-label">Reading now${reading.length ? `<span>${plural(reading.length, 'book')}</span>` : ''}</h3>
    ${reading.length
      ? `<div class="book-grid">${reading.map((b) => bookCard(b, totals.get(b.id), color)).join('')}</div>`
      : '<p class="muted small bk-none">Nothing on the go. Add the next book you start.</p>'}
    ${finishedGroups(finished, totals, color)}`;
}

/** A book you're reading, with Read (time it), Log (add time by hand) and Finished. */
function bookCard(b, total, color) {
  const timing = data.timer?.bookId === b.id;
  const meta = [];
  if (timing) meta.push('<span class="live-dot"></span>Reading now');
  if (total) {
    if (total.minutes) meta.push(fmtMin(total.minutes));
    meta.push(plural(total.sessions, 'session'), `last read ${esc(lastRead(total.last))}`);
  } else if (!timing) meta.push('Not started yet');
  const id = esc(b.id);
  return `<article class="book" style="--c:${color}">
    <button type="button" class="book-main" data-action="book:open" data-id="${id}" aria-label="${esc(b.title)}: details and sessions">
      <i class="book-spine" aria-hidden="true"></i>
      <span class="book-text"><b>${esc(b.title)}</b>${b.author ? `<span>${esc(b.author)}</span>` : ''}</span>
      ${icon('chevronRight', 'entry-chev')}
    </button>
    <p class="book-meta">${meta.join(' · ')}</p>
    <div class="book-acts">
      ${timing
        ? `<button type="button" class="btn sm tint" data-action="timer:focus">${icon('timer')} Open</button>`
        : `<button type="button" class="btn sm tint" data-action="book:read" data-id="${id}">${icon('play')} Read</button>`}
      <button type="button" class="btn sm" data-action="book:log" data-id="${id}">${icon('plus')} Log time</button>
      <button type="button" class="btn sm" data-action="book:finish" data-id="${id}">${icon('check')} Finished</button>
    </div>
  </article>`;
}

/** Finished books by the year they were finished, newest first. */
function finishedGroups(finished, totals, color) {
  const years = new Map();
  finished.forEach((b) => {
    const y = b.finishedOn.slice(0, 4);
    if (!years.has(y)) years.set(y, []);
    years.get(y).push(b);
  });
  return [...years].map(([y, list]) => `
    <h3 class="group-label">Finished in ${y}<span>${plural(list.length, 'book')}</span></h3>
    <ul class="book-list">${list.map((b) => {
      const minutes = totals.get(b.id)?.minutes;
      const sub = [b.author, `Finished ${shortDate(b.finishedOn)}`, minutes ? fmtMin(minutes) : ''].filter(Boolean);
      return `<li><button type="button" class="sched-row book-row" data-action="book:open" data-id="${esc(b.id)}" style="--c:${color}">
        <i class="book-spine" aria-hidden="true"></i>
        <span class="sched-text"><b>${esc(b.title)}</b><span>${esc(sub.join(' · '))}</span></span>
        ${icon('chevronRight', 'entry-chev')}
      </button></li>`;
    }).join('')}</ul>`).join('');
}

function emptyState() {
  return `<section class="card empty">
    <p class="empty-title">No books yet</p>
    <p class="muted small">Add the book you’re reading. Tap Read to time a session, or log time after you read. The time adds up for each book and shows on your calendar.</p>
    <button type="button" class="btn primary" data-action="book:new">${icon('plus')} Add a book</button>
  </section>`;
}
