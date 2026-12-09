// Focus Builder — app entry.
// Draws the current tab, sends taps to actions, and keeps the timer display ticking.
import {
  data, subscribe, getHabit, getLog, getPractice, getSchedule, getBook, isDone, toggleCheck,
  addLog, deleteLog, addPractice, deletePractice, practicesByDate, scheduledItem,
  startTimer, pauseTimer, resumeTimer, timerPhase, endTimer, skipBreak,
  updateBook, bookTotals, readingHabitFor, ensureReadingHabit,
} from './store.js';
import { icon, toast, refreshLiveSheets, closeSheet, isSheetOpen } from './ui.js';
import { esc, fmtMin, todayKey } from './utils.js';
import { unlockSound, onSoundReady, scheduleChime, quietSound } from './sound.js';
import { canPopOut, isPoppedOut, popOutDoc, renderPopOut, setPopOutHooks, togglePopOut } from './pip.js';
import * as sheets from './sheets.js';
import { fx, appState, SUGGESTED_HABITS, timerSubject, timerClock, roundFills } from './views/shared.js';
import * as today from './views/today.js';
import * as calendar from './views/calendar.js';
import * as wrestling from './views/wrestling.js';
import * as books from './views/books.js';
import * as habits from './views/habits.js';

const TABS = [
  { id: 'today', label: 'Today', icon: 'today', view: today },
  { id: 'calendar', label: 'Calendar', icon: 'calendar', view: calendar },
  { id: 'wrestling', label: 'Wrestling', icon: 'medal', view: wrestling },
  { id: 'books', label: 'Books', icon: 'book', view: books },
  { id: 'habits', label: 'Habits', icon: 'habits', view: habits },
];

const viewEl = document.getElementById('view');
const tabsEl = document.getElementById('tabs');
const timerBar = document.getElementById('timerbar');

const currentTab = () => TABS.find((t) => `#${t.id}` === location.hash) || TABS[0];
let renderedDay = todayKey();

function render() {
  const tab = currentTab();
  renderedDay = todayKey();
  viewEl.className = `view view-${tab.id}`;
  viewEl.innerHTML = tab.view.render();
  fx.pop = null;
  tabsEl.querySelectorAll('a').forEach((a) => {
    const on = a.dataset.tab === tab.id;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  renderTimerBar();
}

function renderTabs() {
  tabsEl.innerHTML = TABS.map((t) =>
    `<a href="#${t.id}" data-tab="${t.id}">${icon(t.icon)}<span>${t.label}</span></a>`).join('');
}

function renderTimerBar() {
  const t = data.timer;
  const subject = timerSubject(t);
  document.body.classList.toggle('has-timer', Boolean(subject));
  if (!subject) {
    timerBar.hidden = true;
    timerBar.innerHTML = '';
    return;
  }
  const phase = timerPhase(t);
  const running = Boolean(t.runningSince);
  // The state goes first so a long name can't cut it off.
  let state = '';
  if (t.ended) state = 'Time’s up · ';
  else if (phase.kind === 'break') state = running ? 'Break · ' : 'Break, paused · ';
  else if (!running) state = 'Paused · ';
  timerBar.hidden = false;
  timerBar.style.setProperty('--c', subject.color);
  timerBar.innerHTML = `
    <button type="button" class="tb-main" data-action="timer:focus" aria-label="Open the focus timer">
      <span class="tb-dot${running ? ' live' : ''}"></span>
      <span class="tb-name">${state}${esc(subject.book ? subject.book.title : subject.name)}</span>
      <span class="tb-clock" data-timer-clock>${timerClock(phase)}</span>
    </button>
    ${canPopOut() ? `<button type="button" class="icon-btn" data-action="timer:pip" aria-pressed="${isPoppedOut()}" aria-label="Pop-out timer" title="${isPoppedOut() ? 'Close the pop-out timer' : 'Pop out: a small timer window that stays on top'}">${icon('pip')}</button>` : ''}
    ${t.ended ? '' : `<button type="button" class="icon-btn" data-action="timer:toggle" aria-label="${running ? 'Pause' : 'Resume'} timer">${icon(running ? 'pause' : 'play')}</button>`}
    <button type="button" class="btn sm primary" data-action="timer:finish">${t.ended ? 'Save' : 'Finish'}</button>`;
}

// ---------- Timer display: only the clock text (and count-down bars) change each second.
let ticker = null;

function updateClocks() {
  const t = data.timer;
  const subject = timerSubject(t);
  const phase = subject ? timerPhase(t) : null;
  const text = phase ? timerClock(phase) : '';
  const docs = [document, popOutDoc()].filter(Boolean);
  docs.forEach((doc) => doc.querySelectorAll('[data-timer-clock]').forEach((el) => { el.textContent = text; }));
  if (phase?.countdown) {
    const fills = roundFills(t.plan, phase);
    docs.forEach((doc) => doc.querySelectorAll('[data-timer-rounds]').forEach((el) => {
      el.querySelectorAll('b').forEach((b, i) => { b.style.width = `${((fills[i] || 0) * 100).toFixed(2)}%`; });
    }));
  }
  document.title = subject ? `${text}${phase.kind === 'break' ? ' · Break' : ''} · ${subject.name}` : 'Focus Builder';
  watchPhase(phase);
}

// ---------- Count-downs: a chime and a buzz between focus and break; at the end it stops to be saved.
const seen = { timer: 0, key: '', skipMs: 0 };

/** Notice when a count-down moves on to a break, back to focus, or reaches its end. */
function watchPhase(phase) {
  const t = data.timer;
  if (!t || !phase?.countdown) {
    seen.timer = 0;
    return;
  }
  const key = `${phase.kind}|${phase.round}`;
  if (seen.timer === t.startedAt && seen.key === key) return;
  const first = seen.timer !== t.startedAt; // just started, or the app just opened
  const skipped = !first && seen.skipMs !== t.skipMs;
  Object.assign(seen, { timer: t.startedAt, key, skipMs: t.skipMs });
  if (phase.kind === 'done') {
    if (t.ended) return;
    endTimer();
    if (!first) navigator.vibrate?.([120, 80, 120]);
    sheets.openTimerFinish();
    return;
  }
  if (first) return;
  if (!skipped) navigator.vibrate?.(phase.kind === 'break' ? [80, 60, 80] : 160);
  renderTimerBar();
  refreshLiveSheets();
  renderPopOut();
  syncAlarm();
}

/** Queue the chime for the next change of a running count-down (sound keeps time even in the background). */
function syncAlarm() {
  const t = data.timer;
  const phase = t?.runningSince ? timerPhase(t) : null;
  if (!phase?.countdown || phase.kind === 'done') {
    quietSound();
    return;
  }
  let next = 'focus';
  if (phase.kind === 'focus') next = phase.round === phase.rounds ? 'done' : 'break';
  scheduleChime(next, phase.remainingMs);
}
onSoundReady(syncAlarm);

// The pop-out timer ticks the clocks itself (a hidden tab's timers slow down), and its button shows when it's open.
setPopOutHooks({
  tick: updateClocks,
  change: () => {
    renderTimerBar();
    refreshLiveSheets();
  },
});

// Browsers allow sound only after a tap, so taps wake it while a count-down is running or about to start.
const wakeSound = (e) => {
  if (data.timer?.plan || e.target.closest?.('[data-sound]')) unlockSound();
};
document.addEventListener('click', wakeSound, true);
document.addEventListener('keydown', wakeSound, true);

// ---------- Scheduled items: begin (timer) or complete (one tap), never done on their own
function beginScheduled(id) {
  const s = getSchedule(id);
  if (!s) return;
  const t = data.timer;
  if (t) {
    if (t.scheduleId === s.id) sheets.openFocus();
    else toast('Finish the timer that’s already running first.');
    return;
  }
  // A habit gets the Start screen (count up or down); a practice starts counting up right away.
  if (s.habitId) {
    sheets.openTimerStart({ habitId: s.habitId, scheduleId: s.id, minutes: s.minutes });
    return;
  }
  startTimer({ practiceType: s.practiceType, scheduleId: s.id });
  sheets.openFocus();
}

// ---------- Books: read (time it), log time, finish
/** The habit a book's reading goes to (turning book tracking on for one if none has it yet). */
const readingHabit = (bookId) => readingHabitFor(bookId) || ensureReadingHabit().habit;

function readBook(id) {
  if (!getBook(id)) return;
  const t = data.timer;
  if (t) {
    if (t.bookId === id) sheets.openFocus();
    else toast('Finish the timer that’s already running first.');
    return;
  }
  sheets.openTimerStart({ habitId: readingHabit(id).id, bookId: id });
}

function finishBook(id) {
  const book = getBook(id);
  if (!book || book.finishedOn) return;
  updateBook(id, { finishedOn: todayKey() });
  const minutes = bookTotals().get(id)?.minutes;
  navigator.vibrate?.(12);
  toast(`Finished “${book.title}”${minutes ? ` · ${fmtMin(minutes)} read` : ''}`, {
    actionText: 'Undo', onAction: () => updateBook(id, { finishedOn: '' }),
  });
}

/** Log a scheduled item as done without timing it, using its planned length. */
function completeScheduled(id, date) {
  const item = scheduledItem(id, date);
  if (!item || item.done || date > todayKey()) return;
  const s = item.schedule;
  navigator.vibrate?.(12);
  if (s.habitId) {
    const log = addLog({ habitId: s.habitId, date, minutes: s.minutes, scheduleId: s.id });
    toast(`${getHabit(s.habitId).name} done${s.minutes ? ` · ${fmtMin(s.minutes)}` : ''}`, {
      actions: [
        { text: 'Add note', run: () => { const l = getLog(log.id); if (l) sheets.openLogForm({ log: l }); } },
        { text: 'Undo', run: () => deleteLog(log.id) },
      ],
    });
    return;
  }
  const practice = addPractice({ date, type: s.practiceType, minutes: s.minutes, scheduleId: s.id });
  const number = practicesByDate().findIndex((p) => p.id === practice.id) + 1;
  toast(`Practice #${number} logged`, {
    actions: [
      { text: 'Add notes', run: () => { const p = getPractice(practice.id); if (p) sheets.openPracticeForm({ practice: p }); } },
      { text: 'Undo', run: () => deletePractice(practice.id) },
    ],
  });
}

/** A done item: open what was logged for it, to add notes or fix the time. */
function openScheduledEntry(id, date) {
  const item = scheduledItem(id, date);
  if (!item?.entry) return;
  if (item.schedule.habitId) sheets.openLogForm({ log: item.entry });
  else sheets.openPracticeForm({ practice: item.entry });
}

function syncTicker() {
  const running = Boolean(data.timer?.runningSince);
  if (running && !ticker) ticker = setInterval(updateClocks, 1000);
  if (!running && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
  updateClocks();
}

// ---------- Actions: tapping an element with data-action="name" runs ACTIONS[name](element).
// Returning 'render' redraws the tab (for view-only state such as the calendar's month).
const ACTIONS = {
  'habit:new': () => sheets.openHabitForm(),
  'habit:suggest': (el) => sheets.openHabitForm(null, { name: SUGGESTED_HABITS[Number(el.dataset.index)] || '' }),
  'habit:edit': (el) => {
    const habit = getHabit(el.dataset.id);
    if (habit) sheets.openHabitForm(habit);
  },
  'habit:check': (el) => {
    const { id, date } = el.dataset;
    fx.pop = isDone(id, date) ? null : `${id}|${date}`;
    const result = toggleCheck(id, date);
    if (result === 'checked') navigator.vibrate?.(12);
    if (result === 'has-entries') {
      if (!isSheetOpen('day')) sheets.openDaySheet(date);
      toast('This day has logged time. Edit or delete those entries to change it.');
    }
  },
  'log:new': (el) => sheets.openLogForm({ habitId: el.dataset.id, date: el.dataset.date }),
  'log:edit': (el) => {
    const log = getLog(el.dataset.id);
    if (log) sheets.openLogForm({ log });
  },
  'practice:new': (el) => sheets.openPracticeForm({ date: el.dataset.date }),
  'practice:edit': (el) => {
    const practice = getPractice(el.dataset.id);
    if (practice) sheets.openPracticeForm({ practice });
  },
  'day:open': (el) => sheets.openDaySheet(el.dataset.date),
  'sched:open': () => sheets.openScheduleList(),
  'sched:new': (el) => sheets.openScheduleForm({ date: el.dataset.date, kind: el.dataset.kind }),
  'sched:edit': (el) => {
    const schedule = getSchedule(el.dataset.id);
    if (schedule) sheets.openScheduleForm({ schedule });
  },
  'sched:begin': (el) => beginScheduled(el.dataset.id),
  'sched:done': (el) => completeScheduled(el.dataset.id, el.dataset.date),
  'sched:entry': (el) => openScheduledEntry(el.dataset.id, el.dataset.date),
  'timer:start': (el) => sheets.openTimerStart({ habitId: el.dataset.id }),
  'timer:toggle': () => {
    if (data.timer?.runningSince) pauseTimer();
    else resumeTimer();
  },
  'timer:skip': () => skipBreak(),
  'timer:finish': () => sheets.openTimerFinish(),
  'timer:focus': () => sheets.openFocus(),
  'timer:pip': () => togglePopOut(),
  'book:new': () => sheets.openBookForm(),
  'book:open': (el) => sheets.openBookSheet(el.dataset.id),
  'book:edit': (el) => {
    const book = getBook(el.dataset.id);
    if (book) sheets.openBookForm(book);
  },
  'book:read': (el) => readBook(el.dataset.id),
  'book:log': (el) => {
    if (getBook(el.dataset.id)) sheets.openLogForm({ habitId: readingHabit(el.dataset.id).id, bookId: el.dataset.id });
  },
  'book:finish': (el) => finishBook(el.dataset.id),
  'book:reopen': (el) => {
    updateBook(el.dataset.id, { finishedOn: '' });
    toast('Back on your Reading now list');
  },
  'app:install': () => installApp(),
  ...calendar.actions,
  ...wrestling.actions,
  ...habits.actions,
};
const CHANGES = { ...habits.changes };
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/** A selector that finds "the same button" again after the view is redrawn. */
function sameButton(el) {
  const keys = ['action', 'date', 'id', 'mode', 'filter', 'month', 'type'].filter((k) => el.dataset[k] !== undefined);
  return keys.map((k) => `[data-${k}="${CSS.escape(el.dataset[k])}"]`).join('');
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled || !has(ACTIONS, el.dataset.action)) return;
  e.preventDefault();
  if (ACTIONS[el.dataset.action](el, e) !== 'render') return;
  // Redraw, then keep keyboard focus on the button that was pressed.
  const hadFocus = document.activeElement === el;
  const selector = sameButton(el);
  render();
  if (hadFocus) viewEl.querySelector(selector)?.focus({ preventScroll: true });
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el && has(CHANGES, el.dataset.change)) CHANGES[el.dataset.change](el, e);
});

// ---------- Redraw after every data change
subscribe(({ saved, outdated }) => {
  if (!data.timer) closeSheet('focus');
  render();
  refreshLiveSheets();
  renderPopOut();
  syncTicker();
  syncAlarm();
  if (saved) return;
  if (outdated) {
    toast('A newer version of Focus Builder is open in another window. Reload this one to keep saving.', {
      actionText: 'Reload', onAction: () => location.reload(), ms: 12000,
    });
  } else toast('Couldn’t save. This browser is blocking storage, or it’s full.');
});

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

// The year calendar has a phone layout and a wide layout.
calendar.wideYear.addEventListener('change', () => {
  if (currentTab().id === 'calendar') render();
});

// ---------- Install as an app (Chrome and Edge offer this on computers and Android)
function syncInstallButtons() {
  document.querySelectorAll('[data-install]').forEach((el) => { el.hidden = !appState.installPrompt; });
}

async function installApp() {
  const prompt = appState.installPrompt;
  if (!prompt) return;
  appState.installPrompt = null; // each offer can only be used once
  try {
    await prompt.prompt();
  } catch {
    toast('Use the install button in the address bar instead.');
  }
  syncInstallButtons();
  render();
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // show our own button instead of the browser's mini bar
  appState.installPrompt = e;
  syncInstallButtons();
  if (currentTab().id === 'habits') render();
});
window.addEventListener('appinstalled', () => {
  appState.installPrompt = null;
  syncInstallButtons();
  render();
  toast('Installed. Open Focus Builder from your apps.');
});

// Roll over to a new day (and catch the clock up) when the app comes back to the screen.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (todayKey() !== renderedDay) render();
  updateClocks();
  syncAlarm();
});
setInterval(() => {
  if (todayKey() !== renderedDay) render();
}, 60 * 1000);

renderTabs();
render();
syncTicker();
syncAlarm();

// Offline support + "Add to Home Screen" install.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable:', err));
}
// Ask the browser not to clear our saved data when the device is low on space.
navigator.storage?.persisted?.()
  .then((persisted) => { if (!persisted) return navigator.storage.persist?.(); })
  .catch(() => {});
