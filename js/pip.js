// Pop-out timer: a small window that stays on top of other apps and shows the running timer, like the
// Windows Clock's mini timer. Uses Document Picture-in-Picture, which Chrome and Edge have on computers.
import { data, timerPhase, pauseTimer, resumeTimer, skipBreak } from './store.js';
import { esc } from './utils.js';
import { icon } from './ui.js';
import { unlockSound } from './sound.js';
import { timerSubject, timerClock, timerRounds } from './views/shared.js';

let win = null;
let hooks = { tick() {}, change() {} };

/** True where the browser can open the pop-out (Chrome and Edge on computers). */
export const canPopOut = () => 'documentPictureInPicture' in window;
export const isPoppedOut = () => Boolean(win);
/** The pop-out's document while it's open, so its clock ticks with the others. */
export const popOutDoc = () => win?.document || null;

/** `tick` runs every second while the pop-out is open; `change` runs when it opens or closes. */
export function setPopOutHooks(next) {
  hooks = { ...hooks, ...next };
}

/** Open the pop-out, or close it if it's open. Has to run from a click. */
export async function togglePopOut() {
  if (win) {
    win.close();
    return;
  }
  if (!canPopOut() || !data.timer) return;
  let pip;
  try {
    pip = await window.documentPictureInPicture.requestWindow({ width: 280, height: 200 });
  } catch {
    return;
  }
  win = pip;
  const doc = pip.document;
  document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
    doc.head.append(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: link.href }));
  });
  // Colors right away, before the stylesheet arrives.
  const page = getComputedStyle(document.body);
  Object.assign(doc.body.style, { background: page.backgroundColor, color: page.color });
  doc.title = 'Focus Builder';
  doc.body.classList.add('pip');
  doc.addEventListener('click', (e) => {
    const el = e.target.closest('[data-pip]');
    if (el?.dataset.pip === 'toggle') toggleTimer();
    if (el?.dataset.pip === 'skip') skipBreak();
  });
  doc.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || e.repeat) return;
    e.preventDefault();
    toggleTimer();
  });
  // The pop-out stays on screen, so its timer isn't slowed down the way a hidden tab's is.
  pip.setInterval(() => hooks.tick(), 1000);
  pip.addEventListener('pagehide', () => {
    if (win !== pip) return;
    win = null;
    hooks.change();
  });
  renderPopOut();
  hooks.change();
}

function toggleTimer() {
  const t = data.timer;
  if (!t || t.ended) return;
  if (t.runningSince) {
    pauseTimer();
    return;
  }
  if (t.plan) unlockSound();
  resumeTimer();
}

/** Redraw the pop-out after a change. It closes itself once there's no timer. */
export function renderPopOut() {
  if (!win) return;
  const t = data.timer;
  const subject = timerSubject(t);
  if (!subject) {
    win.close();
    return;
  }
  const phase = timerPhase(t);
  const running = Boolean(t.runningSince);
  const onBreak = phase.kind === 'break';
  let state = 'Paused';
  if (t.ended) state = 'Time’s up';
  else if (onBreak) state = running ? 'Break' : 'Break · paused';
  else if (running) state = subject.habit ? 'Focusing' : 'In progress';
  if (phase.countdown && phase.rounds > 1 && !t.ended) state += ` · ${phase.round} of ${phase.rounds}`;
  const label = running ? 'Pause' : 'Resume';
  win.document.body.innerHTML = `
    <div class="pip-timer${onBreak ? ' on-break' : ''}" style="--c:${subject.color}">
      <p class="pip-name"><i class="sq"></i><span>${esc(subject.book ? subject.book.title : subject.name)}</span></p>
      <p class="pip-clock" data-timer-clock>${timerClock(phase)}</p>
      ${phase.countdown ? timerRounds(t, phase) : ''}
      <p class="pip-state">${state}</p>
      ${t.ended ? '<p class="pip-note">Save it in Focus Builder</p>' : `<div class="pip-actions">
        <button type="button" class="pip-btn" data-pip="toggle" aria-label="${label}" title="${label} (Space)">${icon(running ? 'pause' : 'play')}</button>
        ${onBreak ? `<button type="button" class="pip-btn quiet" data-pip="skip" aria-label="Skip break" title="Skip break">${icon('skip')}</button>` : ''}
      </div>`}
    </div>`;
}
