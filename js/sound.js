// Chimes for the count-down timer, made with Web Audio (no sound files).
// Browsers play sound only after the page has been tapped, so app.js calls unlockSound() on taps
// while a count-down is in play. Each chime is queued on the audio clock ahead of time, so it
// still plays on time while the app is in the background.

const CHIMES = {
  break: [[784, 0], [587, 0.2]], // two notes down: take a break
  focus: [[587, 0], [784, 0.2]], // two notes up: back to it
  done: [[587, 0], [740, 0.18], [880, 0.36]], // three steps up: finished
};

let ctx = null;
let queued = []; // { kind, at, oscs }: chimes waiting or playing
let version = 0; // changes on every cancel, so a late resume() can't queue an old chime
let sleepTimer = 0;
let onReady = null;

/** Run `fn` when sound becomes available, to queue the next chime. */
export function onSoundReady(fn) {
  onReady = fn;
}

/** Call from a tap: creates or wakes the audio output. */
export function unlockSound() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const fresh = !ctx;
  try {
    if (fresh) ctx = new Ctx();
  } catch {
    return;
  }
  if (ctx.state === 'running') {
    if (fresh) onReady?.();
    return;
  }
  ctx.resume().then(() => onReady?.()).catch(() => {});
}

function tone(at, freq) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.25, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.65);
  return osc;
}

/** Play the `kind` chime ('break', 'focus' or 'done') in `inMs` ms, replacing any chime still waiting. */
export function scheduleChime(kind, inMs) {
  cancelChime();
  if (!ctx || !CHIMES[kind]) return;
  clearTimeout(sleepTimer);
  const token = version;
  const due = Date.now() + Math.max(0, inMs);
  const queue = () => {
    if (token !== version || ctx.state !== 'running') return;
    const at = ctx.currentTime + Math.max(0, due - Date.now()) / 1000;
    if (queued.some((c) => c.kind === kind && Math.abs(c.at - at) < 0.5)) return; // that one is already playing
    queued.push({ kind, at, oscs: CHIMES[kind].map(([freq, offset]) => tone(at + offset, freq)) });
  };
  if (ctx.state === 'running') queue();
  else ctx.resume().then(queue).catch(() => {});
}

/** Drop chimes that haven't started. One due within a second, or already playing, still plays. */
export function cancelChime() {
  version += 1;
  if (!ctx) return;
  const now = ctx.currentTime;
  queued = queued.filter((c) => {
    if (c.at <= now + 1) return c.at + 1.2 > now;
    c.oscs.forEach((osc) => {
      try { osc.stop(); } catch { /* already stopped */ }
    });
    return false;
  });
}

/** No count-down is running: drop waiting chimes and let the audio output sleep. */
export function quietSound() {
  cancelChime();
  if (!ctx || ctx.state !== 'running') return;
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => {
    if (ctx.state === 'running' && !queued.some((c) => c.at + 1.2 > ctx.currentTime)) ctx.suspend().catch(() => {});
  }, 2500);
}
