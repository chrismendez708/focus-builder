// Reusable UI pieces: icons, bottom sheets, confirm dialogs and toasts.
import { esc } from './utils.js';

// ---------- Icons (24x24 line icons)
const ICONS = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  medal: '<path d="M8.5 3l2.6 6.2M15.5 3l-2.6 6.2"/><circle cx="12" cy="15" r="5.5"/><path d="M12 12.6v4.8"/>',
  habits: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><circle cx="5" cy="6.5" r="1.4"/><circle cx="5" cy="12" r="1.4"/><circle cx="5" cy="17.5" r="1.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  chevronLeft: '<path d="M15 5l-7 7 7 7"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  edit: '<path d="M4 20h4.5L19 9.5 14.5 5 4 15.5z"/><path d="M12.5 7l4.5 4.5"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 9.5l5-5 5 5M5 20h14"/>',
  timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 2M9.5 2.5h5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  book: '<path d="M5 19.5V5a2.5 2.5 0 0 1 2.5-2.5H19v15H7.5A2.5 2.5 0 0 0 5 20a2.5 2.5 0 0 0 2.5 2.5H19"/>',
  skip: '<path d="M6 5.5l9 6.5-9 6.5z"/><path d="M18 5.5v13"/>',
  pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="6" height="5" rx="1" fill="currentColor"/>',
};

export const icon = (name, className = '') =>
  `<svg class="ic ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// ---------- Bottom sheets (they stack: a form can open on top of the day view)
const stack = [];
const layer = () => document.getElementById('layer');

/**
 * Open a sheet.
 *   title       heading text
 *   render()    returns the body HTML
 *   live        re-render whenever data changes (for read-only views, never forms)
 *   onMount(body, sheet)  wire up events once
 *   isDirty()   return true to confirm before throwing away typed input
 *   onClose()   runs after the sheet closes
 *   id          name used by closeSheet(id) / isSheetOpen(id)
 *   className, closeIcon   styling
 */
export function openSheet(opts) {
  const host = layer();
  if (!stack.length) {
    host.innerHTML = '<div class="backdrop" data-dismiss></div>';
    document.body.classList.add('has-sheet');
  }
  const below = stack[stack.length - 1];
  if (below) below.el.hidden = true;

  const titleId = `sheet-${Math.random().toString(36).slice(2, 8)}`;
  const el = document.createElement('section');
  el.className = `sheet ${opts.className || ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', titleId);
  el.tabIndex = -1;
  el.innerHTML = `
    <header class="sheet-head">
      <h2 id="${titleId}">${esc(opts.title)}</h2>
      <button type="button" class="icon-btn ghost" data-dismiss aria-label="Close">${icon(opts.closeIcon || 'x')}</button>
    </header>
    <div class="sheet-body"></div>`;
  host.appendChild(el);

  const sheet = {
    el,
    body: el.querySelector('.sheet-body'),
    opts,
    returnFocus: document.activeElement,
    refresh() { sheet.body.innerHTML = opts.render(); },
    close() { closeEntry(sheet); },
  };
  stack.push(sheet);
  sheet.refresh();
  opts.onMount?.(sheet.body, sheet);
  el.focus({ preventScroll: true });
  return sheet;
}

function closeEntry(sheet) {
  const index = stack.indexOf(sheet);
  if (index === -1) return;
  const wasTop = index === stack.length - 1;
  stack.splice(index, 1);
  sheet.el.classList.add('closing');
  setTimeout(() => sheet.el.remove(), 180);

  const top = stack[stack.length - 1];
  if (top && wasTop) top.el.hidden = false;
  if (!top) {
    document.body.classList.remove('has-sheet');
    layer().querySelector('.backdrop')?.classList.add('closing');
    setTimeout(() => { if (!stack.length) layer().innerHTML = ''; }, 180);
  }
  sheet.opts.onClose?.();
  if (wasTop && sheet.returnFocus?.isConnected) sheet.returnFocus.focus({ preventScroll: true });
}

/** Close the top sheet the way a user would (asks first if a form has unsaved input). */
export async function dismissTop() {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (top.opts.isDirty?.()) {
    const discard = await confirmDialog({
      title: 'Discard changes?',
      message: 'What you typed here hasn’t been saved yet.',
      confirmText: 'Discard',
      cancelText: 'Keep editing',
      danger: true,
    });
    if (!discard) return;
  }
  top.close();
}

export function refreshLiveSheets() {
  stack.forEach((s) => { if (s.opts.live) s.refresh(); });
}

export function closeSheet(id) {
  stack.filter((s) => s.opts.id === id).forEach((s) => s.close());
}

export const isSheetOpen = (id) => stack.some((s) => s.opts.id === id);

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-dismiss]')) dismissTop();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) {
    e.preventDefault();
    dismissTop();
  }
});

// ---------- Confirm dialog -> Promise<boolean>
export function confirmDialog({ title, message = '', confirmText = 'OK', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    openSheet({
      title,
      className: 'sheet-confirm',
      render: () => `
        ${message ? `<p class="confirm-msg">${esc(message)}</p>` : ''}
        <div class="form-actions">
          <button type="button" class="btn grow" data-answer="no">${esc(cancelText)}</button>
          <button type="button" class="btn grow ${danger ? 'danger' : 'primary'}" data-answer="yes">${esc(confirmText)}</button>
        </div>`,
      onMount(body, sheet) {
        body.addEventListener('click', (e) => {
          const button = e.target.closest('[data-answer]');
          if (!button) return;
          answered = true;
          resolve(button.dataset.answer === 'yes');
          sheet.close();
        });
      },
      onClose() {
        if (!answered) resolve(false);
      },
    });
  });
}

// ---------- Toasts
/**
 * A short message at the bottom. Buttons: `actions` [{ text, run }], or `actionText` + `onAction` for one.
 */
export function toast(message, {
  actionText, onAction,
  actions = actionText ? [{ text: actionText, run: onAction }] : [],
  ms = actions.length ? 6500 : 3600,
} = {}) {
  const host = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(message)}</span>${actions.map((a, i) => `<button type="button" data-i="${i}">${esc(a.text)}</button>`).join('')}`;
  host.appendChild(el);
  const hide = () => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 200);
  };
  const timer = setTimeout(hide, ms);
  el.addEventListener('click', (e) => {
    const button = e.target.closest('button[data-i]');
    if (!button) return;
    clearTimeout(timer);
    hide();
    actions[Number(button.dataset.i)].run?.();
  });
}
