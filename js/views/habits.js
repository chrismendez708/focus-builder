// Habits: stats for each habit, plus settings, installing the app, and backups.
import {
  data, habitDays, habitStreaks, setSetting, backupJSON, markBackup, parseBackup, previewMerge, mergeBackup, eraseAll,
} from '../store.js';
import { esc, todayKey, addDays, parseKey, fmtMin, fmtMinShort, weekdayName, plural } from '../utils.js';
import { icon, confirmDialog, toast } from '../ui.js';
import { habitSuggestions, appState } from './shared.js';
import { showHabit } from './calendar.js';

export const actions = {
  'habit:calendar': (el) => {
    showHabit(el.dataset.id);
    location.hash = '#calendar';
  },
  'data:export': () => exportBackup(),
  'data:erase': () => eraseFlow(),
};

export const changes = {
  'setting:weekStart': (el) => setSetting('weekStart', Number(el.value) === 1 ? 1 : 0),
  'data:import': (el) => importFlow(el),
};

export function render() {
  const habits = data.habits;
  return `
    <header class="view-head">
      <div><p class="eyebrow">${plural(habits.length, 'habit')}</p><h1>Habits</h1></div>
      ${habits.length ? `<button type="button" class="btn primary sm" data-action="habit:new">${icon('plus')} New</button>` : ''}
    </header>

    ${habits.length
      ? `<ul class="habit-cards">${habits.map(habitCard).join('')}</ul>`
      : `<section class="card">${habitSuggestions()}</section>`}

    <div class="more-grid">
      ${settingsCard()}
      ${appCard()}
      ${backupCard()}
    </div>
    <p class="app-foot">Focus Builder · your data stays on this device</p>`;
}

function habitCard(h) {
  const days = habitDays(h.id);
  const { current, best } = habitStreaks(h.id, days);
  let total = 0;
  days.forEach((d) => { total += d.minutes; });
  const today = todayKey();

  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((key) => {
    const day = days.get(key);
    const fill = day ? (day.minutes ? fmtMinShort(day.minutes) : icon('check')) : '';
    return `<span class="wk${day ? ' on' : ''}${key === today ? ' is-today' : ''}">
      <i>${fill}</i><em>${weekdayName(parseKey(key).getDay(), 'narrow')}</em>
    </span>`;
  }).join('');

  return `<li class="habit-card" style="--c:${h.color}">
    <div class="hc-head">
      <i class="hc-sq"></i>
      <div class="hc-title">
        <b>${esc(h.name)}</b>
        <span class="muted small">${[
          h.goal ? `Goal: ${fmtMin(h.goal)} a day` : 'No daily goal',
          h.timer.mode === 'down' ? 'counts down' : '',
          h.books ? 'tracks books' : '',
        ].filter(Boolean).join(' · ')}</span>
      </div>
      <button type="button" class="icon-btn" data-action="habit:edit" data-id="${esc(h.id)}" aria-label="Edit ${esc(h.name)}">${icon('edit')}</button>
    </div>
    <div class="hc-week" aria-label="Last 7 days">${week}</div>
    <div class="hc-stats">
      <div><b>${current}</b><span>day streak</span></div>
      <div><b>${best}</b><span>best streak</span></div>
      <div><b>${days.size}</b><span>days done</span></div>
      <div><b>${fmtMinShort(total)}</b><span>total time</span></div>
    </div>
    <button type="button" class="text-btn hc-link" data-action="habit:calendar" data-id="${esc(h.id)}">See it on the calendar ${icon('chevronRight')}</button>
  </li>`;
}

function settingsCard() {
  const ws = data.settings.weekStart;
  return `<section class="card">
    <h2 class="card-title">Settings</h2>
    <label class="setting">
      <span>Week starts on</span>
      <select data-change="setting:weekStart">
        <option value="0"${ws === 0 ? ' selected' : ''}>Sunday</option>
        <option value="1"${ws === 1 ? ' selected' : ''}>Monday</option>
      </select>
    </label>
  </section>`;
}

function appCard() {
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let body = `<p class="muted small">To install it, use the install button in the address bar of Chrome or Edge
    (or their menu → Install). On an iPhone, open it in Safari and tap Share → Add to Home Screen.</p>`;
  if (installed) body = '<p class="muted small">You’re using the installed app. It opens in its own window and works offline.</p>';
  else if (appState.installPrompt) {
    body = `<p class="muted small">Install Focus Builder to open it in its own window like a normal app, from your Start menu, taskbar or home screen. It works offline too.</p>
      <button type="button" class="btn primary block" data-action="app:install">${icon('download')} Install app</button>`;
  }
  return `<section class="card app-card">
    <h2 class="card-title">App</h2>
    ${body}
  </section>`;
}

function backupCard() {
  const last = data.settings.lastBackup;
  const lastText = last
    ? new Date(last).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : 'never';
  return `<section class="card">
    <h2 class="card-title">Your data</h2>
    <p class="muted small">Everything is saved on this device only — nothing is uploaded. Each device keeps its own data. To bring another device’s data here, export it there and import it here: Import adds what’s new and never changes or removes anything already here.</p>
    <p class="small backup-last">Last backup: <b>${lastText}</b></p>
    <div class="btn-row">
      <button type="button" class="btn" data-action="data:export">${icon('download')} Export</button>
      <label class="btn file-btn">${icon('upload')} Import
        <input type="file" accept=".json,application/json" class="sr-only" data-change="data:import">
      </label>
    </div>
    <button type="button" class="btn danger-ghost block" data-action="data:erase">Erase all data</button>
  </section>`;
}

async function exportBackup() {
  const name = `focus-builder-backup-${todayKey()}.json`;
  const file = new File([backupJSON()], name, { type: 'application/json' });
  try {
    // On phones, the share sheet is the easiest way to save it (Files, Drive, email…).
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Focus Builder backup' });
    } else {
      const url = URL.createObjectURL(file);
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    markBackup();
    toast('Backup exported');
  } catch (err) {
    if (err?.name !== 'AbortError') toast('Export didn’t work — try again.');
  }
}

async function importFlow(input) {
  const file = input.files?.[0];
  input.value = ''; // so picking the same file again still triggers a change
  if (!file) return;
  let next;
  try {
    next = parseBackup(await file.text());
  } catch (err) {
    toast(err.message || 'Couldn’t read that file.');
    return;
  }
  // Import adds on top: what this device already has stays exactly as it is.
  const { added, kept } = previewMerge(next);
  const parts = [];
  if (added.habits) parts.push(plural(added.habits, 'habit'));
  if (added.logs) parts.push(plural(added.logs, 'habit entry', 'habit entries'));
  if (added.practices) parts.push(plural(added.practices, 'practice'));
  if (added.books) parts.push(plural(added.books, 'book'));
  if (added.schedules) parts.push(plural(added.schedules, 'scheduled item'));
  if (!parts.length) {
    toast('Nothing new in that backup. This device already has all of it.');
    return;
  }
  const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  const ok = await confirmDialog({
    title: 'Add this backup?',
    message: `It adds ${what}.${kept ? ` ${plural(kept, 'thing')} in it ${kept === 1 ? 'is' : 'are'} already here and ${kept === 1 ? 'is' : 'are'} skipped.` : ''} Nothing on this device is changed or removed.`,
    confirmText: 'Add',
  });
  if (!ok) return;
  const { undo } = mergeBackup(next);
  toast(`Added ${what}`, { actionText: 'Undo', onAction: undo });
}

async function eraseFlow() {
  const ok = await confirmDialog({
    title: 'Erase all data?',
    message: 'This permanently deletes every habit, entry, practice note, book and scheduled item on this device. Export a backup first if you might want them back.',
    confirmText: 'Erase everything',
    danger: true,
  });
  if (!ok) return;
  eraseAll();
  toast('All data erased');
}
