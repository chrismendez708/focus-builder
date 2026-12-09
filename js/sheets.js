// Sheets that slide up over the app: forms for habits, entries, practices, books and the schedule,
// the day view, and the focus timer (with its Start screen).
import {
  data, HABIT_COLORS, PRACTICE_TYPES, READING_NAME, getHabit, getSchedule, getBook, getInterval,
  addHabit, updateHabit, deleteHabit,
  addLog, updateLog, deleteLog, restoreLog, addPractice, updatePractice, deletePractice, restorePractice,
  addSchedule, updateSchedule, deleteSchedule, restoreSchedule, dayAgenda,
  addBook, updateBook, deleteBook, restoreBook, ensureReadingHabit, bookTotals, readingBooks, finishedBooks, readingHabitFor,
  addInterval, deleteInterval, restoreInterval, planRounds,
  practicesByDate, minutesFor, startTimer, timerPhase, timerElapsed, pauseTimer, resumeTimer, clearTimer,
  finishTimer, finishPracticeTimer, setSetting,
} from './store.js';
import { openSheet, confirmDialog, toast, icon, isSheetOpen, closeSheet } from './ui.js';
import {
  esc, todayKey, isDateKey, fmtDate, fmtFieldDate, fmtMin, fmtClock, fmtTimeAt, relDay, toInt, plural, weekdayName,
  spanMinutes,
} from './utils.js';
import {
  ACCENT, GOLD, habitRow, practiceCard, agendaList, scheduleSubject, scheduleWhen, timerSubject, timerClock, timerRounds,
  shortDate,
} from './views/shared.js';
import { canPopOut, isPoppedOut } from './pip.js';

// ---------- Form helpers
const field = (form, name) => form.elements.namedItem(name);

function trackDirty(form) {
  const state = { dirty: false };
  const mark = () => { state.dirty = true; };
  form.addEventListener('input', mark);
  form.addEventListener('change', mark);
  return state;
}

/** Chips that fill a minutes field with one tap. */
function minuteChips(name, values, attrs = '') {
  return `<div class="quick"${attrs}>${values.map((v) =>
    `<button type="button" class="chip sm" data-fill="${name}" data-value="${v}">${fmtMin(v)}</button>`).join('')}</div>`;
}

function wireMinuteChips(form, state) {
  form.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-fill]');
    if (!chip) return;
    field(form, chip.dataset.fill).value = chip.dataset.value;
    state.dirty = true;
  });
}

function autoGrow(form) {
  form.querySelectorAll('textarea').forEach((ta) => {
    const fit = () => {
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight + 2}px`;
    };
    ta.addEventListener('input', fit);
    requestAnimationFrame(fit);
  });
}

/** Show `message` under the field holding input `name` (for a group of boxes, its first one). */
function showError(form, name, message) {
  const input = form.querySelector(`[name="${name}"]`);
  const wrap = input.closest('.field');
  let err = wrap.querySelector('.field-error');
  if (!err) {
    err = document.createElement('span');
    err.className = 'field-error';
    wrap.append(err);
  }
  err.textContent = message;
  err.hidden = false;
  input.classList.add('invalid');
  input.focus();
  // Changing anything in this field clears the message.
  wrap.addEventListener('input', () => {
    err.hidden = true;
    input.classList.remove('invalid');
  }, { once: true });
}

/** Valid, non-future date from the form's date field, or null (with an error shown). */
function readDate(form) {
  const value = field(form, 'date').value;
  if (!isDateKey(value)) {
    showError(form, 'date', 'Pick a date.');
    return null;
  }
  if (value > todayKey()) {
    showError(form, 'date', 'That day hasn’t happened yet.');
    return null;
  }
  return value;
}

const radio = (name, value, label, checked, attrs = '') =>
  `<label class="seg-opt"${attrs}><input type="radio" name="${name}" value="${esc(value)}"${checked ? ' checked' : ''}><span>${label}</span></label>`;

// ---------- Date fields: they read "Tue, Dec 8th, 2026", and a tap or click opens the date picker.
// The device's own date input sits invisibly on top of the text, so phones open their picker on a tap.
const dateText = (value, empty) => (isDateKey(value)
  ? esc(fmtFieldDate(value))
  : `<span class="faint">${esc(empty)}</span>`);

/** `optional` is what the field says while empty, for a date that can be left blank (it gets a clear button). */
function dateField(name, value, { max = '', optional = '' } = {}) {
  const empty = optional || 'Pick a date';
  return `<span class="date-input" data-empty="${esc(empty)}">
    <span class="date-text">${dateText(value, empty)}</span>
    ${optional ? `<button type="button" class="date-clear" data-date-clear aria-label="Clear the date"${value ? '' : ' hidden'}>${icon('x')}</button>` : ''}
    ${icon('calendar')}
    <input name="${name}" type="date" value="${esc(value)}"${max ? ` max="${max}"` : ''}>
  </span>`;
}

const isDateField = (el) => el instanceof HTMLInputElement && el.type === 'date' && Boolean(el.closest('.date-input'));

function syncDateField(input) {
  const box = input.closest('.date-input');
  box.querySelector('.date-text').innerHTML = dateText(input.value, box.dataset.empty);
  const clear = box.querySelector('[data-date-clear]');
  if (clear) clear.hidden = !input.value;
}

function openDatePicker(input) {
  try {
    input.showPicker();
  } catch {
    // Not supported here: the browser has its own way to pick.
  }
}

const mouse = matchMedia('(pointer: fine)');
document.addEventListener('input', (e) => { if (isDateField(e.target)) syncDateField(e.target); });
document.addEventListener('change', (e) => { if (isDateField(e.target)) syncDateField(e.target); });
document.addEventListener('click', (e) => {
  const clear = e.target.closest?.('[data-date-clear]');
  if (clear) {
    const input = clear.closest('.date-input').querySelector('input');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  // With a mouse, a click anywhere on the field opens the picker (a tap on a phone already does).
  if (mouse.matches && isDateField(e.target)) openDatePicker(e.target);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || !isDateField(e.target)) return;
  e.preventDefault();
  openDatePicker(e.target);
});

// ---------- Time spent: a number of minutes, or when you started and finished
/**
 * Minutes (with quick picks), or a start and an end time that work the minutes out.
 * `range` starts on start-and-end; `note` follows the label.
 */
function timeSpentFields(v, { range, chips, note = '' }) {
  return `
    <fieldset class="field">
      <legend class="field-label">Time spent${note ? ` <em>${note}</em>` : ''}</legend>
      <div class="seg seg-pick">
        ${radio('timeAs', 'minutes', 'Minutes', !range)}
        ${radio('timeAs', 'range', 'Start and end', range)}
      </div>
      <input name="minutes" type="number" inputmode="numeric" min="0" max="1440" placeholder="Minutes" aria-label="Minutes"
        value="${v.minutes || ''}" data-time="minutes">
      <div class="field-row" data-time="range">
        <label class="field"><span class="field-label">Start</span><input name="start" type="time" value="${v.start || ''}"></label>
        <label class="field"><span class="field-label">End</span><input name="end" type="time" value="${v.end || ''}"></label>
      </div>
      <p class="time-total" data-time-total hidden></p>
    </fieldset>
    ${minuteChips('minutes', chips, ' data-time="minutes"')}`;
}

const timeAsRange = (form) => form.querySelector('input[name="timeAs"]:checked')?.value === 'range';

/** Shows the inputs for the chosen way, and works out the time from start to end as they change. */
function wireTimeSpent(form) {
  const total = form.querySelector('[data-time-total]');
  const times = () => [field(form, 'start').value, field(form, 'end').value];
  const sync = () => {
    const range = timeAsRange(form);
    form.querySelectorAll('[data-time]').forEach((el) => { el.hidden = (el.dataset.time === 'range') !== range; });
    const [start, end] = times();
    total.hidden = !(range && start && end && start !== end);
    if (!total.hidden) {
      total.innerHTML = `That’s <b>${fmtMin(spanMinutes(start, end))}</b>${end < start ? ', ending the next day' : ''}`;
    }
  };
  sync();
  form.addEventListener('input', sync);
  form.addEventListener('change', (e) => {
    // Going back to minutes keeps what start to end came to.
    const [start, end] = times();
    if (e.target.name === 'timeAs' && !timeAsRange(form) && start && end && start !== end) {
      field(form, 'minutes').value = spanMinutes(start, end);
    }
    sync();
  });
}

/** { minutes, start, end } from the Time spent fields, or null after pointing out what's missing. */
function readTimeSpent(form) {
  if (!timeAsRange(form)) return { minutes: toInt(field(form, 'minutes').value || 0, 0, 1440), start: '', end: '' };
  const start = field(form, 'start').value;
  const end = field(form, 'end').value;
  if (!start && !end) return { minutes: 0, start: '', end: '' };
  if (!start) {
    showError(form, 'start', 'When did you start?');
    return null;
  }
  if (!end) {
    showError(form, 'end', 'When did you finish?');
    return null;
  }
  if (start === end) {
    showError(form, 'end', 'Pick a time after the start.');
    return null;
  }
  return { minutes: spanMinutes(start, end), start, end };
}

/** New entries of this kind ('log' or 'practice') start the way time was entered last. */
function rememberTimeAs(kind, form) {
  const as = timeAsRange(form) ? 'range' : 'minutes';
  if (data.settings.timeAs[kind] !== as) setSetting('timeAs', { ...data.settings.timeAs, [kind]: as });
}

/** Options for picking a book: "No book", the books being read, then finished ones. */
function bookOptions(selected) {
  const option = (b) => `<option value="${esc(b.id)}"${b.id === selected ? ' selected' : ''}>${esc(b.title)}</option>`;
  const finished = finishedBooks();
  return `<option value="">No book</option>${readingBooks().map(option).join('')}${finished.length
    ? `<optgroup label="Finished">${finished.map(option).join('')}</optgroup>`
    : ''}`;
}

const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ---------- Habit form
export function openHabitForm(habit = null, preset = {}) {
  const used = new Set(data.habits.map((h) => h.color));
  const v = habit || {
    name: '',
    goal: 0,
    color: HABIT_COLORS.find((c) => !used.has(c)) || HABIT_COLORS[data.habits.length % HABIT_COLORS.length],
    books: READING_NAME.test(preset.name || ''),
    timer: { mode: 'up', minutes: 0, intervalId: '' },
    ...preset,
  };
  const down = v.timer.mode === 'down';
  let state;
  const sheet = openSheet({
    title: habit ? 'Edit habit' : 'New habit',
    isDirty: () => state.dirty,
    render: () => `
      <form class="form" novalidate>
        <label class="field">
          <span class="field-label">Name</span>
          <input name="habitName" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="e.g. Lift, Study, Run" value="${esc(v.name)}">
        </label>
        <fieldset class="field">
          <legend class="field-label">Color</legend>
          <div class="swatches">${HABIT_COLORS.map((c) => `
            <label class="swatch" style="--c:${c}"><input type="radio" name="color" value="${c}"${c === v.color ? ' checked' : ''} aria-label="Color ${c}"><span></span></label>`).join('')}
          </div>
        </fieldset>
        <label class="field">
          <span class="field-label">Daily goal <em>optional · minutes</em></span>
          <input name="goal" type="number" inputmode="numeric" min="0" max="1440" placeholder="No goal" value="${v.goal || ''}">
        </label>
        ${minuteChips('goal', [15, 30, 45, 60, 90])}
        <fieldset class="field">
          <legend class="field-label">Timer</legend>
          <div class="seg seg-pick">
            ${radio('timerMode', 'up', 'Count up', !down)}
            ${radio('timerMode', 'down', 'Count down', down)}
          </div>
          <p class="field-hint" data-timer-hint></p>
        </fieldset>
        <label class="toggle">
          <input type="checkbox" name="books"${v.books ? ' checked' : ''}>
          <span class="toggle-box" aria-hidden="true">${icon('check')}</span>
          <span class="toggle-text"><b>Track books</b><span>Pick the book you read in each session. Time adds up on the Books tab.</span></span>
        </label>
        <div class="form-actions">
          ${habit ? '<button type="button" class="btn danger-ghost" data-role="delete">Delete</button>' : ''}
          <button type="submit" class="btn primary grow">${habit ? 'Save' : 'Add habit'}</button>
        </div>
      </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      state = trackDirty(form);
      wireMinuteChips(form, state);
      // The timer hint follows the choice, and the form takes on the habit's color.
      const hint = form.querySelector('[data-timer-hint]');
      const sync = () => {
        const goal = toInt(field(form, 'goal').value || 0, 0, 1440);
        hint.textContent = field(form, 'timerMode').value === 'down'
          ? `Counts down from ${goal ? 'your daily goal, or what’s left of it today' : 'the minutes you pick'}. You can add breaks when you start it.`
          : 'Counts up until you finish. You can switch to a count-down when you start it.';
        form.style.setProperty('--pick', field(form, 'color').value || v.color);
      };
      sync();
      form.addEventListener('input', sync);
      form.addEventListener('change', sync);
      form.addEventListener('click', (e) => {
        if (e.target.closest('[data-fill]')) sync();
        if (e.target.closest('[data-role="delete"]')) confirmDeleteHabit(habit, sheet);
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = field(form, 'habitName').value.trim();
        if (!name) {
          showError(form, 'habitName', 'Give your habit a name.');
          return;
        }
        const next = {
          name,
          color: field(form, 'color').value || v.color,
          goal: toInt(field(form, 'goal').value || 0, 0, 1440),
          books: field(form, 'books').checked,
          timer: { ...v.timer, mode: field(form, 'timerMode').value === 'down' ? 'down' : 'up' },
        };
        if (habit) updateHabit(habit.id, next);
        else addHabit(next);
        sheet.close();
        toast(habit ? 'Habit saved' : `Added “${name}”`);
      });
    },
  });
}

async function confirmDeleteHabit(habit, sheet) {
  const count = data.logs.filter((l) => l.habitId === habit.id).length;
  const planned = data.schedules.filter((s) => s.habitId === habit.id).length;
  const also = [count ? plural(count, 'entry', 'entries') : '', planned ? `${plural(planned, 'schedule')}` : ''].filter(Boolean);
  const ok = await confirmDialog({
    title: `Delete “${habit.name}”?`,
    message: also.length
      ? `Its ${also.join(' and ')} will be deleted too. This can’t be undone.`
      : 'This can’t be undone.',
    confirmText: 'Delete habit',
    danger: true,
  });
  if (!ok) return;
  deleteHabit(habit.id);
  sheet.close();
  toast('Habit deleted');
}

// ---------- Habit entry form (log time / add a note / backfill a day)
/** `bookId` picks the book for a habit that tracks books (else the one being read most recently). */
export function openLogForm({ habitId, date, log, bookId } = {}) {
  if (!data.habits.length) {
    toast('Add a habit first.');
    return;
  }
  const v = log || {
    habitId: getHabit(habitId) ? habitId : data.habits[0].id,
    date: date || todayKey(),
    minutes: 0,
    start: '',
    end: '',
    note: '',
    bookId: getBook(bookId) ? bookId : readingBooks()[0]?.id || null,
  };
  const range = log ? Boolean(log.start) : data.settings.timeAs.log === 'range';
  let state;
  const sheet = openSheet({
    title: log ? 'Edit entry' : 'Log habit',
    isDirty: () => state.dirty,
    render: () => `
      <form class="form" novalidate>
        <label class="field">
          <span class="field-label">Habit</span>
          <select name="habitId">${data.habits.map((h) =>
            `<option value="${esc(h.id)}"${h.id === v.habitId ? ' selected' : ''}>${esc(h.name)}</option>`).join('')}
          </select>
        </label>
        ${data.books.length ? `<label class="field" data-book-field>
          <span class="field-label">Book</span>
          <select name="bookId">${bookOptions(v.bookId)}</select>
        </label>` : ''}
        <label class="field">
          <span class="field-label">Date</span>
          ${dateField('date', v.date, { max: todayKey() })}
        </label>
        ${timeSpentFields(v, { range, chips: [15, 30, 45, 60, 90], note: 'leave blank to just check it off' })}
        <label class="field">
          <span class="field-label">Note <em>optional</em></span>
          <textarea name="note" rows="2" placeholder="How did it go?">${esc(v.note)}</textarea>
        </label>
        <div class="form-actions">
          ${log ? '<button type="button" class="btn danger-ghost" data-role="delete">Delete</button>' : ''}
          <button type="submit" class="btn primary grow">Save</button>
        </div>
      </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      state = trackDirty(form);
      wireMinuteChips(form, state);
      wireTimeSpent(form);
      autoGrow(form);
      // The book picker shows for habits that track books, and the form takes on the habit's color.
      const bookField = form.querySelector('[data-book-field]');
      const syncHabit = () => {
        const h = getHabit(field(form, 'habitId').value);
        if (bookField) bookField.hidden = !h?.books;
        form.style.setProperty('--pick', h?.color || ACCENT);
      };
      syncHabit();
      field(form, 'habitId').addEventListener('change', syncHabit);
      form.addEventListener('click', (e) => {
        if (!e.target.closest('[data-role="delete"]')) return;
        const removed = { ...log };
        deleteLog(log.id);
        sheet.close();
        toast('Entry deleted', { actionText: 'Undo', onAction: () => restoreLog(removed) });
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const day = readDate(form);
        if (!day) return;
        const time = readTimeSpent(form);
        if (!time) return;
        const habitId = field(form, 'habitId').value;
        let book = log && log.habitId === habitId ? log.bookId : null;
        if (bookField && !bookField.hidden) book = field(form, 'bookId').value || null;
        const next = {
          habitId,
          date: day,
          ...time,
          note: field(form, 'note').value.trim(),
          bookId: book,
        };
        if (!log || timeAsRange(form) !== range) rememberTimeAs('log', form);
        if (log) updateLog(log.id, next);
        else addLog(next);
        sheet.close();
        const h = getHabit(next.habitId);
        const title = getBook(book)?.title;
        toast(log
          ? 'Entry saved'
          : `${title || h.name}: ${next.minutes ? `${fmtMin(next.minutes)} logged` : 'checked off'}`);
      });
    },
  });
}

// ---------- Wrestling practice form
export function openPracticeForm({ practice, date } = {}) {
  const last = practicesByDate().at(-1);
  // Practices are usually the same length at the same time, so a new one starts from the last one.
  const v = practice || {
    date: date || todayKey(),
    type: PRACTICE_TYPES[0],
    minutes: last?.minutes || 0,
    start: last?.start || '',
    end: last?.end || '',
    learned: '',
    change: '',
  };
  const range = practice ? Boolean(practice.start) : data.settings.timeAs.practice === 'range';
  const types = PRACTICE_TYPES.includes(v.type) ? PRACTICE_TYPES : [...PRACTICE_TYPES, v.type];
  let state;
  const sheet = openSheet({
    title: practice ? 'Edit practice' : 'Log practice',
    isDirty: () => state.dirty,
    render: () => `
      <form class="form" novalidate>
        <fieldset class="field">
          <legend class="field-label">Type</legend>
          <div class="seg">${types.map((t) => radio('type', t, esc(t), t === v.type)).join('')}</div>
        </fieldset>
        <label class="field">
          <span class="field-label">Date</span>
          ${dateField('date', v.date, { max: todayKey() })}
        </label>
        ${timeSpentFields(v, { range, chips: [60, 90, 120, 150] })}
        <label class="field">
          <span class="field-label">What I learned</span>
          <textarea name="learned" rows="3" placeholder="New moves, details that clicked, what the coaches said…">${esc(v.learned)}</textarea>
        </label>
        <label class="field">
          <span class="field-label">What I need to change</span>
          <textarea name="change" rows="3" placeholder="Mistakes to fix, positions to drill next time…">${esc(v.change)}</textarea>
        </label>
        <div class="form-actions">
          ${practice ? '<button type="button" class="btn danger-ghost" data-role="delete">Delete</button>' : ''}
          <button type="submit" class="btn gold grow">${practice ? 'Save' : 'Save practice'}</button>
        </div>
      </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      state = trackDirty(form);
      wireMinuteChips(form, state);
      wireTimeSpent(form);
      autoGrow(form);
      form.addEventListener('click', (e) => {
        if (!e.target.closest('[data-role="delete"]')) return;
        const removed = { ...practice };
        deletePractice(practice.id);
        sheet.close();
        toast('Practice deleted', { actionText: 'Undo', onAction: () => restorePractice(removed) });
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const day = readDate(form);
        if (!day) return;
        const time = readTimeSpent(form);
        if (!time) return;
        const next = {
          date: day,
          type: field(form, 'type').value || PRACTICE_TYPES[0],
          ...time,
          learned: field(form, 'learned').value.trim(),
          change: field(form, 'change').value.trim(),
        };
        if (!practice || timeAsRange(form) !== range) rememberTimeAs('practice', form);
        let id = practice?.id;
        if (practice) updatePractice(id, next);
        else id = addPractice(next).id;
        sheet.close();
        const number = practicesByDate().findIndex((p) => p.id === id) + 1;
        toast(practice ? 'Practice saved' : `Practice #${number} logged`);
      });
    },
  });
}

// ---------- Schedule: plan practices or habits for certain days
export function openScheduleList() {
  if (isSheetOpen('schedule')) return;
  openSheet({
    id: 'schedule',
    title: 'Schedule',
    live: true,
    render: () => {
      const today = todayKey();
      const byTime = (a, b) => (a.time || '99').localeCompare(b.time || '99') || a.createdAt - b.createdAt;
      const weekly = data.schedules.filter((s) => s.repeat === 'weekly' && (!s.until || s.until >= today)).sort(byTime);
      const once = data.schedules.filter((s) => s.repeat !== 'weekly' && s.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b));
      const past = data.schedules.length - weekly.length - once.length;
      const row = (s) => {
        const { name, color } = scheduleSubject(s);
        return `<li><button type="button" class="sched-row" data-action="sched:edit" data-id="${esc(s.id)}" style="--c:${color}">
          <i class="sq"></i>
          <span class="sched-text"><b>${esc(name)}</b><span>${esc(scheduleWhen(s))}</span></span>
          ${icon('chevronRight', 'entry-chev')}
        </button></li>`;
      };
      const group = (label, list) => (list.length
        ? `<h3 class="section-label">${label}</h3><ul class="sched-list">${list.map(row).join('')}</ul>`
        : '');
      return `
        <p class="muted small">Plan practices or any habit for certain days. They show on Today, and on the calendar when you tap a day. Begin one to time it, or tap Complete after you’ve done it.</p>
        <button type="button" class="btn primary block sched-add" data-action="sched:new">${icon('plus')} Add to schedule</button>
        ${group('Every week', weekly)}
        ${group('One time', once)}
        ${weekly.length || once.length ? '' : '<p class="muted small sched-note">Nothing scheduled yet.</p>'}
        ${past ? `<p class="faint small sched-note">${plural(past, 'past item')} not listed. Tap ${past === 1 ? 'its day' : 'their days'} on the calendar to see ${past === 1 ? 'it' : 'them'}.</p>` : ''}`;
    },
  });
}

/**
 * Add or change a schedule. `date` starts a one-time item on that day; `kind` preselects a
 * habit id or 'wrestling'.
 */
export function openScheduleForm({ schedule = null, date = '', kind = '' } = {}) {
  const start = isDateKey(date) ? date : todayKey();
  const v = schedule || {
    habitId: getHabit(kind) ? kind : null,
    practiceType: PRACTICE_TYPES[0],
    repeat: isDateKey(date) ? 'once' : 'weekly',
    days: [],
    date: start,
    until: '',
    time: '',
    minutes: 0,
  };
  const weekly = v.repeat === 'weekly';
  const type = v.practiceType || PRACTICE_TYPES[0];
  const types = PRACTICE_TYPES.includes(type) ? PRACTICE_TYPES : [...PRACTICE_TYPES, type];
  const ws = data.settings.weekStart;
  const week = [0, 1, 2, 3, 4, 5, 6].map((i) => (i + ws) % 7);
  let state;
  const sheet = openSheet({
    title: schedule ? 'Edit schedule' : 'Add to schedule',
    isDirty: () => state.dirty,
    render: () => `
      <form class="form" novalidate>
        <fieldset class="field">
          <legend class="field-label">What</legend>
          <div class="seg">
            ${radio('what', '', '<i class="sq"></i>Wrestling', !v.habitId, ` style="--seg:${GOLD}"`)}
            ${data.habits.map((h) => radio('what', h.id, `<i class="sq"></i>${esc(h.name)}`, v.habitId === h.id, ` style="--seg:${h.color}"`)).join('')}
          </div>
        </fieldset>
        <fieldset class="field" data-show="wrestling">
          <legend class="field-label">Type</legend>
          <div class="seg">${types.map((t) => radio('type', t, esc(t), t === type)).join('')}</div>
        </fieldset>
        <fieldset class="field">
          <legend class="field-label">Repeat</legend>
          <div class="seg seg-pick">
            ${radio('repeat', 'once', 'One time', !weekly)}
            ${radio('repeat', 'weekly', 'Every week', weekly)}
          </div>
        </fieldset>
        <label class="field" data-show="once">
          <span class="field-label">Date</span>
          ${dateField('date', weekly ? start : v.date)}
        </label>
        <fieldset class="field" data-show="weekly">
          <legend class="field-label">Days</legend>
          <div class="days">${week.map((d) => `
            <label class="day-opt"><input type="checkbox" name="days" value="${d}"${v.days.includes(d) ? ' checked' : ''} aria-label="${weekdayName(d, 'long')}"><span aria-hidden="true">${weekdayName(d)}</span></label>`).join('')}
          </div>
        </fieldset>
        <label class="field" data-show="weekly">
          <span class="field-label">Starts</span>
          ${dateField('start', weekly ? v.date : start)}
        </label>
        <label class="field" data-show="weekly">
          <span class="field-label">Ends <em>optional</em></span>
          ${dateField('until', v.until, { optional: 'No end date' })}
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Time <em>optional</em></span>
            <input name="time" type="time" value="${v.time}">
          </label>
          <label class="field">
            <span class="field-label">Length <em>minutes</em></span>
            <input name="minutes" type="number" inputmode="numeric" min="0" max="1440" placeholder="—" value="${v.minutes || ''}">
          </label>
        </div>
        ${minuteChips('minutes', [30, 60, 90, 120])}
        <div class="form-actions">
          ${schedule ? '<button type="button" class="btn danger-ghost" data-role="delete">Delete</button>' : ''}
          <button type="submit" class="btn primary grow">${schedule ? 'Save' : 'Add to schedule'}</button>
        </div>
      </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      state = trackDirty(form);
      wireMinuteChips(form, state);
      const picked = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value ?? '';
      // Show only the fields that apply, tinted in the color of what's being scheduled.
      const sync = () => {
        const what = picked('what');
        const repeat = picked('repeat') || 'once';
        form.querySelectorAll('[data-show]').forEach((el) => {
          el.hidden = el.dataset.show === 'wrestling' ? Boolean(what) : el.dataset.show !== repeat;
        });
        form.style.setProperty('--pick', getHabit(what)?.color || GOLD);
      };
      sync();
      form.addEventListener('change', sync);
      form.addEventListener('click', (e) => {
        if (!e.target.closest('[data-role="delete"]')) return;
        const removed = { ...schedule, days: [...schedule.days] };
        deleteSchedule(schedule.id);
        sheet.close();
        toast('Removed from your schedule', { actionText: 'Undo', onAction: () => restoreSchedule(removed) });
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const habit = getHabit(picked('what'));
        const time = field(form, 'time').value;
        const next = {
          habitId: habit ? habit.id : null,
          practiceType: habit ? '' : picked('type') || PRACTICE_TYPES[0],
          time: /^\d{2}:\d{2}$/.test(time) ? time : '',
          minutes: toInt(field(form, 'minutes').value || 0, 0, 1440),
        };
        if (picked('repeat') === 'weekly') {
          const days = [...form.querySelectorAll('input[name="days"]:checked')].map((el) => Number(el.value)).sort((a, b) => a - b);
          const first = field(form, 'start').value;
          const until = field(form, 'until').value;
          if (!days.length) return showError(form, 'days', 'Pick at least one day.');
          if (!isDateKey(first)) return showError(form, 'start', 'Pick a start date.');
          if (isDateKey(until) && until < first) return showError(form, 'until', 'Pick a day after it starts.');
          Object.assign(next, { repeat: 'weekly', days, date: first, until: isDateKey(until) ? until : '' });
        } else {
          const day = field(form, 'date').value;
          if (!isDateKey(day)) return showError(form, 'date', 'Pick a date.');
          Object.assign(next, { repeat: 'once', days: [], date: day, until: '' });
        }
        if (schedule) updateSchedule(schedule.id, next);
        else addSchedule(next);
        sheet.close();
        toast(schedule ? 'Schedule saved' : `Scheduled ${scheduleSubject(next).name}: ${scheduleWhen(next)}`);
      });
    },
  });
}

// ---------- Day view: everything on one date, with buttons to add or fix entries
export function openDaySheet(date) {
  const sameYear = date.slice(0, 4) === todayKey().slice(0, 4);
  openSheet({
    id: 'day',
    title: fmtDate(date, { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }),
    live: true,
    render: () => {
      const all = practicesByDate();
      const dayPractices = all.filter((p) => p.date === date);
      const agenda = dayAgenda(date);
      return `
        ${agenda.length ? `<h3 class="section-label">Scheduled</h3>${agendaList(agenda)}` : ''}
        <h3 class="section-label">Habits</h3>
        ${data.habits.length
          ? `<ul class="habit-list">${data.habits.map((h) => habitRow(h, date, { entries: true })).join('')}</ul>`
          : '<p class="muted small">No habits yet — add some on the Habits tab.</p>'}
        <h3 class="section-label">Wrestling</h3>
        ${dayPractices.map((p) => practiceCard(p, all.indexOf(p) + 1)).join('') || '<p class="muted small day-empty">No practice logged this day.</p>'}
        <button type="button" class="btn block" data-action="practice:new" data-date="${date}">${icon('plus')} Log practice</button>`;
    },
  });
}

// ---------- Focus timer
const wakeLock = {
  wanted: false,
  sentinel: null,
  async acquire() {
    this.wanted = true;
    try {
      this.sentinel = await navigator.wakeLock?.request('screen');
    } catch {
      // Not supported or not allowed right now; the timer still works.
    }
  },
  release() {
    this.wanted = false;
    this.sentinel?.release().catch(() => {});
    this.sentinel = null;
  },
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wakeLock.wanted) wakeLock.acquire();
});

/**
 * Full-screen timer for a habit or a practice. Keeps the screen awake while it's open.
 * A count-down shows the time left in this round or break, with a bar for each round.
 */
export function openFocus() {
  if (!data.timer || isSheetOpen('focus')) return;
  openSheet({
    id: 'focus',
    title: 'Focus',
    className: 'sheet-focus',
    closeIcon: 'chevronDown',
    live: true,
    render: () => {
      const t = data.timer;
      const subject = timerSubject(t);
      if (!subject) return '';
      const phase = timerPhase(t);
      const running = Boolean(t.runningSince);
      const onBreak = phase.kind === 'break';
      const h = subject.habit;
      let sub = '';
      if (phase.countdown) {
        const parts = [];
        if (t.ended) parts.push(`${fmtMin(phase.totalMs / 60000)} of focus done`);
        else {
          if (phase.rounds > 1) parts.push(`Round ${phase.round} of ${phase.rounds}`);
          if (running) parts.push(`done around ${fmtTimeAt(Date.now() + phase.untilEndMs)}`);
          else parts.push(`${fmtMin(Math.ceil((phase.totalMs - phase.focusMs) / 60000))} of focus left`);
        }
        sub = capitalize(parts.join(' · '));
      } else if (h) {
        const logged = minutesFor(h.id, t.date);
        if (h.goal && logged) sub = `${fmtMin(logged)} of your ${fmtMin(h.goal)} goal already logged today`;
        else if (h.goal) sub = `Today’s goal: ${fmtMin(h.goal)}`;
        else if (logged) sub = `${fmtMin(logged)} already logged today`;
      }
      const planned = t.scheduleId ? getSchedule(t.scheduleId)?.minutes : 0;
      if (!sub && planned) sub = `Planned: ${fmtMin(planned)}`;
      let status = 'Paused';
      if (t.ended) status = 'Time’s up';
      else if (onBreak) status = running ? 'Break' : 'Break · paused';
      else if (running) status = h ? 'Focusing' : 'In progress';
      return `<div class="focus${running ? ' running' : ''}${onBreak ? ' on-break' : ''}" style="--c:${subject.color}">
        <p class="focus-name"><i class="sq"></i>${esc(subject.name)}</p>
        ${subject.book ? `<p class="focus-book">${esc(subject.book.title)}</p>` : ''}
        <p class="focus-clock" data-timer-clock>${timerClock(phase)}</p>
        ${phase.countdown ? timerRounds(t, phase) : '<span class="focus-line" aria-hidden="true"></span>'}
        <p class="focus-state">${status}</p>
        ${sub ? `<p class="focus-sub">${sub}</p>` : ''}
        <div class="focus-actions">
          ${t.ended ? '' : `<button type="button" class="btn square" data-action="timer:toggle" aria-label="${running ? 'Pause' : 'Resume'}">${icon(running ? 'pause' : 'play')}</button>`}
          <button type="button" class="btn primary" data-action="timer:finish">${t.ended ? 'Save' : 'Finish'}</button>
        </div>
        ${onBreak || canPopOut() ? `<div class="focus-links">
          ${onBreak ? `<button type="button" class="text-btn" data-action="timer:skip">${icon('skip')} Skip break</button>` : ''}
          ${canPopOut() ? `<button type="button" class="text-btn" data-action="timer:pip" title="A small timer window that stays on top of other apps">${icon('pip')} ${isPoppedOut() ? 'Close pop-out' : 'Pop out'}</button>` : ''}
        </div>` : ''}
      </div>`;
    },
    onMount: () => wakeLock.acquire(),
    onClose: () => wakeLock.release(),
  });
}

/** Pause the timer and ask what to save: time and a note, or for a practice, its notes. */
export function openTimerFinish() {
  const t = data.timer;
  const subject = timerSubject(t);
  if (!subject || isSheetOpen('finish')) return;
  pauseTimer();
  const practice = !t.habitId;
  const ended = t.ended;
  const elapsed = timerElapsed();
  const minutes = Math.max(1, Math.round(elapsed / 60000));
  const pickBook = Boolean(subject.habit?.books && data.books.length);
  let state;
  const sheet = openSheet({
    id: 'finish',
    title: ended ? 'Time’s up' : practice ? 'Save practice' : 'Save session',
    isDirty: () => state.dirty,
    render: () => `
      <form class="form" novalidate>
        <p class="finish-summary" style="--c:${subject.color}"><i class="sq"></i><b>${esc(subject.name)}</b> · ${fmtClock(elapsed)}${ended ? ' of focus' : ''}</p>
        <label class="field">
          <span class="field-label">Minutes to log</span>
          <input name="minutes" type="number" inputmode="numeric" min="1" max="1440" value="${minutes}">
        </label>
        ${pickBook ? `<label class="field">
          <span class="field-label">Book</span>
          <select name="bookId">${bookOptions(t.bookId)}</select>
        </label>` : ''}
        ${practice ? `
        <label class="field">
          <span class="field-label">What I learned</span>
          <textarea name="learned" rows="3" placeholder="New moves, details that clicked, what the coaches said…"></textarea>
        </label>
        <label class="field">
          <span class="field-label">What I need to change</span>
          <textarea name="change" rows="3" placeholder="Mistakes to fix, positions to drill next time…"></textarea>
        </label>` : `
        <label class="field">
          <span class="field-label">Note <em>optional</em></span>
          <textarea name="note" rows="2" placeholder="What did you get done?"></textarea>
        </label>`}
        <button type="submit" class="btn ${practice ? 'gold' : 'primary'} block">${practice ? 'Save practice' : `Save to ${esc(subject.name)}`}</button>
        <div class="btn-row">
          ${ended ? '' : '<button type="button" class="btn" data-role="resume">Keep going</button>'}
          <button type="button" class="btn danger-ghost" data-role="discard">Discard</button>
        </div>
      </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      state = trackDirty(form);
      autoGrow(form);
      form.addEventListener('click', async (e) => {
        const role = e.target.closest('[data-role]')?.dataset.role;
        if (role === 'resume') {
          sheet.close();
          resumeTimer();
        }
        if (role === 'discard') {
          const ok = await confirmDialog({
            title: 'Discard this session?',
            message: `${fmtClock(elapsed)} of ${subject.name} won’t be saved.`,
            confirmText: 'Discard',
            danger: true,
          });
          if (!ok) return;
          sheet.close();
          clearTimer();
          toast('Session discarded');
        }
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const mins = toInt(field(form, 'minutes').value, 1, 1440);
        sheet.close();
        if (practice) {
          const saved = finishPracticeTimer({
            minutes: mins,
            learned: field(form, 'learned').value.trim(),
            change: field(form, 'change').value.trim(),
          });
          const number = practicesByDate().findIndex((p) => p.id === saved?.id) + 1;
          toast(number ? `Practice #${number} logged` : 'Practice logged');
        } else {
          const saved = finishTimer({
            minutes: mins,
            note: field(form, 'note').value.trim(),
            bookId: pickBook ? field(form, 'bookId').value || null : undefined,
          });
          const book = getBook(saved?.bookId);
          toast(book ? `Saved ${fmtMin(mins)} of reading “${book.title}”` : `Saved ${fmtMin(mins)} of ${subject.name}`);
        }
      });
    },
  });
}

// ---------- Start screen: how a habit's timer runs (count up, or count down with breaks)
/**
 * Pick count up or count down before a habit's timer starts; the habit remembers the choice.
 * A count-down starts from `minutes` (a scheduled item's length), what's left of today's goal,
 * the last length used, or the goal. `bookId` picks the book for a habit that tracks books.
 */
export function openTimerStart({ habitId, scheduleId = null, bookId = null, minutes = 0 } = {}) {
  const habit = getHabit(habitId);
  if (!habit || isSheetOpen('start')) return;
  if (data.timer) {
    toast('Finish the timer that’s already running first.');
    return;
  }
  const pref = habit.timer;
  const left = habit.goal ? Math.max(0, habit.goal - minutesFor(habit.id, todayKey())) : 0;
  const length = Math.min(600, minutes || left || pref.minutes || habit.goal || 25);
  let lengthNote = '';
  if (minutes) lengthNote = 'as scheduled';
  else if (left && left < habit.goal) lengthNote = `what’s left of your ${fmtMin(habit.goal)} goal`;
  else if (left) lengthNote = 'your daily goal';
  const pickBook = Boolean(habit.books && data.books.length);
  const book = getBook(bookId) ? bookId : readingBooks()[0]?.id || '';

  const intervalOptions = (selected) => `
    ${radio('interval', '', 'No breaks', !selected)}
    ${data.intervals.map((i) => `<span class="seg-x">${radio('interval', i.id, `${i.every} / ${i.rest}`, i.id === selected)}<button type="button" class="seg-x-btn" data-remove-interval="${esc(i.id)}" aria-label="Remove ${i.every} minutes of focus, ${i.rest} minute break">${icon('x')}</button></span>`).join('')}
    <button type="button" class="seg-add" data-role="new-interval">${icon('plus')} Your own</button>`;

  const sheet = openSheet({
    id: 'start',
    title: `Start ${habit.name}`,
    render: () => `
      <form class="form" novalidate data-sound style="--pick:${habit.color}">
        <fieldset class="field">
          <legend class="field-label">Timer</legend>
          <div class="seg seg-pick">
            ${radio('mode', 'up', 'Count up', pref.mode !== 'down')}
            ${radio('mode', 'down', 'Count down', pref.mode === 'down')}
          </div>
        </fieldset>
        <div class="form" data-down>
          <label class="field">
            <span class="field-label">Minutes${lengthNote ? ` <em>${lengthNote}</em>` : ''}</span>
            <input name="minutes" type="number" inputmode="numeric" min="1" max="600" value="${length}">
          </label>
          ${minuteChips('minutes', [15, 25, 30, 45, 60, 90])}
          <fieldset class="field">
            <legend class="field-label">Breaks <em>minutes of focus / break</em></legend>
            <div class="seg seg-pick" data-intervals>${intervalOptions(getInterval(pref.intervalId) ? pref.intervalId : '')}</div>
            <div class="interval-new" data-new-interval hidden>
              <label>Focus <input name="every" type="number" inputmode="numeric" min="1" max="600" placeholder="min"></label>
              <label>Break <input name="rest" type="number" inputmode="numeric" min="1" max="240" placeholder="min"></label>
              <button type="button" class="btn sm" data-role="add-interval">Add</button>
            </div>
          </fieldset>
        </div>
        ${pickBook ? `<label class="field">
          <span class="field-label">Book</span>
          <select name="bookId">${bookOptions(book)}</select>
        </label>` : ''}
        <p class="start-plan" data-plan></p>
        <button type="submit" class="btn primary block">${icon('play')} Start</button>
      </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      wireMinuteChips(form, { dirty: false });
      const picked = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value ?? '';
      const downEl = form.querySelector('[data-down]');
      const planEl = form.querySelector('[data-plan]');
      const listEl = form.querySelector('[data-intervals]');
      const editor = form.querySelector('[data-new-interval]');

      const readPlan = () => {
        const iv = getInterval(picked('interval'));
        return { total: toInt(field(form, 'minutes').value || 0, 0, 600), every: iv ? iv.every : 0, rest: iv ? iv.rest : 0 };
      };
      // Count-down settings show only for a count-down, with a line saying how it will go.
      const sync = () => {
        const countdown = picked('mode') === 'down';
        downEl.hidden = !countdown;
        const plan = readPlan();
        let text = '';
        if (countdown && plan.total) {
          const rounds = planRounds(plan).length;
          const end = Date.now() + (plan.total + (rounds - 1) * plan.rest) * 60000;
          const parts = [];
          if (rounds > 1) parts.push(`${rounds} rounds with ${plural(rounds - 1, 'break')}`);
          else if (plan.every) parts.push('Too short for a break');
          parts.push(`done around ${fmtTimeAt(end)}`);
          text = capitalize(parts.join(' · '));
        }
        planEl.textContent = text;
        planEl.hidden = !text;
      };
      const showIntervals = (selected) => {
        listEl.innerHTML = intervalOptions(selected);
        sync();
      };
      const addOwn = () => {
        const every = toInt(field(form, 'every').value || 0, 0, 600);
        const rest = toInt(field(form, 'rest').value || 0, 0, 240);
        if (!every) return showError(form, 'every', 'How many minutes of focus before each break?');
        if (!rest) return showError(form, 'rest', 'How many minutes is the break?');
        const iv = addInterval({ every, rest });
        field(form, 'every').value = '';
        field(form, 'rest').value = '';
        editor.hidden = true;
        showIntervals(iv.id);
        return iv;
      };
      sync();
      form.addEventListener('input', sync);
      form.addEventListener('change', sync);
      form.addEventListener('click', (e) => {
        if (e.target.closest('[data-fill]')) sync();
        const remove = e.target.closest('[data-remove-interval]');
        if (remove) {
          const removed = getInterval(remove.dataset.removeInterval);
          if (!removed) return;
          const current = picked('interval');
          deleteInterval(removed.id);
          showIntervals(current === removed.id ? '' : current);
          toast(`Removed ${removed.every} / ${removed.rest}`, {
            actionText: 'Undo',
            onAction: () => {
              restoreInterval(removed);
              if (form.isConnected) showIntervals(current === removed.id ? removed.id : picked('interval'));
            },
          });
          return;
        }
        if (e.target.closest('[data-role="new-interval"]')) {
          editor.hidden = false;
          field(form, 'every').focus();
        }
        if (e.target.closest('[data-role="add-interval"]')) addOwn();
      });
      // Enter in the new-break boxes adds it (instead of starting the timer).
      editor.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        addOwn();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (data.timer) {
          sheet.close();
          toast('Finish the timer that’s already running first.');
          return;
        }
        const countdown = picked('mode') === 'down';
        const plan = countdown ? readPlan() : null;
        if (countdown && !plan.total) {
          showError(form, 'minutes', 'How many minutes?');
          return;
        }
        updateHabit(habit.id, {
          timer: countdown
            ? { mode: 'down', minutes: plan.total, intervalId: getInterval(picked('interval'))?.id || '' }
            : { ...habit.timer, mode: 'up' },
        });
        sheet.close();
        startTimer({ habitId: habit.id, scheduleId, bookId: pickBook ? field(form, 'bookId').value || null : null, plan });
        openFocus();
      });
    },
  });
}

// ---------- Books
/** Add a book, or change one. The first book turns on book tracking for a reading habit (see ensureReadingHabit). */
export function openBookForm(book = null) {
  let state;
  const sheet = openSheet({
    title: book ? 'Edit book' : 'Add book',
    isDirty: () => state.dirty,
    render: () => `
      <form class="form" novalidate>
        <label class="field">
          <span class="field-label">Title</span>
          <input name="title" maxlength="120" autocomplete="off" enterkeyhint="next" value="${esc(book?.title || '')}">
        </label>
        <label class="field">
          <span class="field-label">Author <em>optional</em></span>
          <input name="author" maxlength="80" autocomplete="off" enterkeyhint="done" value="${esc(book?.author || '')}">
        </label>
        <label class="field">
          <span class="field-label">Finished on <em>leave blank while you’re reading it</em></span>
          ${dateField('finishedOn', book?.finishedOn || '', { max: todayKey(), optional: 'Still reading' })}
        </label>
        <div class="form-actions">
          ${book ? '<button type="button" class="btn danger-ghost" data-role="delete">Delete</button>' : ''}
          <button type="submit" class="btn primary grow">${book ? 'Save' : 'Add book'}</button>
        </div>
      </form>`,
    onMount(body) {
      const form = body.querySelector('form');
      state = trackDirty(form);
      form.addEventListener('click', (e) => {
        if (!e.target.closest('[data-role="delete"]')) return;
        const removed = { ...book };
        const logIds = deleteBook(book.id);
        sheet.close();
        closeSheet('book');
        toast(`Deleted “${book.title}”. Its reading time stays on your habit.`, {
          actionText: 'Undo', onAction: () => restoreBook(removed, logIds),
        });
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const title = field(form, 'title').value.trim();
        if (!title) return showError(form, 'title', 'What’s the book called?');
        const finishedOn = field(form, 'finishedOn').value;
        if (finishedOn > todayKey()) return showError(form, 'finishedOn', 'That day hasn’t happened yet.');
        const next = { title, author: field(form, 'author').value.trim(), finishedOn: isDateKey(finishedOn) ? finishedOn : '' };
        if (book) {
          updateBook(book.id, next);
          sheet.close();
          toast('Book saved');
          return;
        }
        addBook(next);
        const { habit, added, turnedOn } = ensureReadingHabit();
        sheet.close();
        let message = `Added “${title}”`;
        if (added) message += `. Reading time goes to a new ${habit.name} habit.`;
        else if (turnedOn) message += `. Reading time goes to ${habit.name}.`;
        toast(message);
      });
    },
  });
}

/** One book: time read, its sessions, and buttons to read, log time, or mark it finished. */
export function openBookSheet(id) {
  if (!getBook(id) || isSheetOpen('book')) return;
  openSheet({
    id: 'book',
    title: 'Book',
    live: true,
    render: () => {
      const b = getBook(id);
      if (!b) return '<p class="muted small">This book was deleted.</p>';
      const total = bookTotals().get(id);
      const sessions = data.logs.filter((l) => l.bookId === id)
        .sort((x, y) => y.date.localeCompare(x.date) || y.createdAt - x.createdAt);
      const minutes = total?.minutes || 0;
      const timed = sessions.filter((l) => l.minutes).length;
      const color = readingHabitFor(id)?.color || ACCENT;
      const timing = data.timer?.bookId === id;
      let status = 'Not started yet';
      if (b.finishedOn) status = `Finished ${shortDate(b.finishedOn)}`;
      else if (total) status = `Reading since ${shortDate(total.first)}`;
      const ref = `data-id="${esc(id)}"`;
      let read = '';
      if (timing) read = `<button type="button" class="btn tint" data-action="timer:focus">${icon('timer')} Open timer</button>`;
      else if (!b.finishedOn) read = `<button type="button" class="btn tint" data-action="book:read" ${ref}>${icon('play')} Read</button>`;
      return `
        <div class="book-head" style="--c:${color}">
          <i class="book-spine" aria-hidden="true"></i>
          <div class="book-text">
            <b>${esc(b.title)}</b>
            ${b.author ? `<span>${esc(b.author)}</span>` : ''}
            <span class="book-status">${status}</span>
          </div>
          <button type="button" class="icon-btn ghost" data-action="book:edit" ${ref} aria-label="Edit book">${icon('edit')}</button>
        </div>
        <div class="stat-row">
          <div class="stat"><b>${fmtMin(minutes)}</b><span>time read</span></div>
          <div class="stat"><b>${sessions.length}</b><span>${sessions.length === 1 ? 'session' : 'sessions'}</span></div>
          <div class="stat"><b>${timed ? fmtMin(minutes / timed) : '—'}</b><span>per session</span></div>
        </div>
        <div class="btn-row book-sheet-acts" style="--c:${color}">
          ${read}
          <button type="button" class="btn" data-action="book:log" ${ref}>${icon('plus')} Log time</button>
          ${b.finishedOn
            ? `<button type="button" class="btn" data-action="book:reopen" ${ref}>Still reading</button>`
            : `<button type="button" class="btn" data-action="book:finish" ${ref}>${icon('check')} Finished</button>`}
        </div>
        <h3 class="section-label">Sessions</h3>
        ${sessions.length
          ? `<ul class="entries book-sessions">${sessions.map((l) => `
            <li><button type="button" class="entry" data-action="log:edit" data-id="${esc(l.id)}">
              <span class="entry-min">${l.minutes ? fmtMin(l.minutes) : '—'}</span>
              <span class="entry-note">${esc(relDay(l.date))}${l.note ? ` · ${esc(l.note)}` : ''}</span>
              ${icon('chevronRight', 'entry-chev')}
            </button></li>`).join('')}</ul>`
          : `<p class="muted small">${b.finishedOn
            ? 'No reading time logged for this book. Log time to add some.'
            : 'No sessions yet. Tap Read to time one, or Log time to add one you’ve done.'}</p>`}`;
    },
  });
}
