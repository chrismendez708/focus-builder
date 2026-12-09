# Focus Builder

A personal tracker for habits, focus time, reading and wrestling practice. It's a web app that
runs in any browser, installs like a normal app on your computer or phone, works offline, and
keeps your data on your device.

## What it does

- **Today**: check off habits with one tap, log time, or start a focus timer. Shows your progress
  for the day, streaks, what's scheduled today, and the "work on next practice" note from your
  last wrestling practice.
  - Wrestling counts as one of your habits: it's done for the day once you log a practice, here
    and on the calendar.
- **Logging time** (a habit entry or a practice): type the minutes, or pick **Start and end** and
  enter when you started and finished; it works out the time spent (an end before the start
  counts as the next day). Each form starts the way you used last.
  - Date fields read like "Tue, Dec 8th, 2026". Click or tap one to pick a date.
- **Schedule** (the button at the top of Today): plan wrestling practices or any habit, one time or
  every week on chosen days, with an optional time and planned length.
  - Scheduled items are never marked done on their own. **Begin** starts the timer for it (a
    habit lets you pick count up or down first; a practice asks for your notes when you finish).
    **Complete** logs it in one tap with its planned length, for when you did it without the app,
    then offers **Add notes** and **Undo**.
  - Checking a habit off or logging a practice the usual way also completes that day's item.
  - Tap a scheduled item to change or delete it; tap a done one to edit what was logged.
- **Focus timer** (the play button on a habit): choose **Count up**, or **Count down** from your
  daily goal (or what's left of it today) or any length you pick.
  - Add breaks to a count-down: 25m focus / 5m break, 50m / 10m, or **Your own**. Remove a
    pattern you don't use with its ×.
  - While the app is open it chimes when a break starts, when it ends, and when time's up.
    **Skip break** ends a break early.
  - When time's up it stops and asks you to save, or asks the next time you open the app. Only
    focus time is logged, not breaks.
  - Each habit remembers how you last started it. Set its default under **Timer** in the habit.
  - **Pop out** (Chrome or Edge on a computer): the button on the timer bar or on the focus screen
    opens a small window that stays on top of other apps, with the time, pause and **Skip break**.
- **Calendar**: a square for every day, colored in when you did your habits (brighter = more of
  them, with a practice counting as one).
  - **Month** shows the dates and the time spent each day. It goes up to a year ahead.
  - **Year** zooms out to a GitHub-style overview of whole years. Click a month name to zoom back in.
  - Tap any day to expand it and see which habits you did and for how long, plus wrestling.
    **Edit** opens that day to add, fix or delete entries.
  - Scheduled items don't show on the squares. Tap a day to see them: later days list what's
    planned, and past days list anything scheduled that wasn't done, with **Complete**.
  - Filter to one habit (shaded by time spent) or to wrestling.
- **Wrestling**: the next scheduled practice, practice count (all time, this week, this month,
  mat time) and a log of every practice with what you learned and what you need to change.
  Each practice gets a number (#1, #2…).
- **Books**: add the book you're reading. **Read** starts the timer for it, **Log time** adds
  reading you did without the timer, and **Finished** moves it to the books you've read.
  - Shows how many books you've read (all time and this year), your total time read, and what
    you're reading now. Finished books are listed by year.
  - Tap a book to see its time read and every session, or to edit or delete it.
  - Reading time counts toward your Read habit, so it also shows on Today and the calendar. Your
    first book turns on **Track books** for a habit named Read or Reading, or adds a Read habit.
    Deleting a book keeps its reading time on the habit.
- **Habits**: per-habit stats (streak, best streak, days done, total time), settings (daily goal,
  color, timer, track books), installing the app, and backups.

## Use it on your computer

Double-click **`Start Focus Builder.cmd`**. It starts the app and opens it in your browser
(http://localhost:5290). Keep that black window open while you use it; close it to stop.

Or from a terminal:

```powershell
py serve.py --open
```

**Install it as an app** (recommended): open it in Chrome or Edge and click **Install app** in the
sidebar (or the install button in the address bar). It then opens in its own window from the
Start menu or taskbar, and it keeps working even when the server isn't running. Start the server
again whenever the app has been updated, so it picks up the new version.

Always open the same address (http://localhost:5290): your data belongs to that exact address.

## Put it on your phone

It's hosted on GitHub Pages at **https://chrismendez708.github.io/focus-builder/**. Open that link
on your phone, then *Share → Add to Home Screen* (iPhone, in Safari) or *Install app* (Android, in
Chrome). It then opens full-screen and works offline.

The hosted copy changes only when this folder is pushed to GitHub
(github.com/chrismendez708/focus-builder), and the app picks up the new version the next time it
opens online. Each address keeps its own data, so the hosted app and the localhost one don't share
entries.

For a quick try-out on the same Wi-Fi instead, run `py serve.py --lan` and open the address it
prints on your phone. Windows may ask to allow Python through the firewall. It can't install or
work offline, so use it only for trying things out.

## Your data

Everything is saved in the browser's storage on the device you use; nothing is uploaded. Each
device (and each web address) keeps its own separate data — your phone and computer don't sync.
Use **Habits → Export** now and then to keep a backup.

**Import** adds a backup on top of what's on the device: anything new is added, and nothing already
there is changed or removed. A habit with the same name counts as the same habit (so its entries join
it), and the same goes for a book with the same title and author. To combine two devices, export on
one and import on the other. Deleting something on one device doesn't delete it on the other, so
delete it on both, or the next import brings it back.

## Files

| File | What's in it |
| --- | --- |
| `Start Focus Builder.cmd` | Double-click to start the app on this computer |
| `index.html` | Page shell (navigation, containers) |
| `css/styles.css` | All styling; the theme colors are at the top |
| `js/app.js` | Starts the app, tab switching, button actions, timer display and chimes, installing |
| `js/store.js` | The data: what's saved, how it changes, stats (streaks, counts, time per book), what's scheduled each day, timer rounds and breaks |
| `js/sheets.js` | Pop-up forms: habit, entry, practice, schedule, book, day view, timer start, focus timer |
| `js/views/*.js` | The five tabs, plus shared pieces (habit rows, scheduled items, day details, timer rounds) |
| `js/sound.js` | The timer's chimes |
| `js/pip.js` | The pop-out timer window |
| `js/ui.js` | Icons, pop-up sheets, confirm dialogs, toasts |
| `js/utils.js` | Dates, time formatting and small helpers |
| `sw.js` | Offline support (update its file list and version when adding files) |
| `serve.py` | Local server (port 5290) |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are |
