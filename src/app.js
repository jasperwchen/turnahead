import '@fontsource/besley/latin-500.css';
import '@fontsource/besley/latin-700.css';
import '@fontsource/besley/latin-800.css';
import './style.css';
import { nameFromUrl, savedName, summarize, webAddress } from './app-text.js';
import { ScoreError } from './errors.js';
import { canPrint, canShare, print, saveImages, savePdf, share } from './export.js';
import { createStage } from './stage.js';
import { createViewer } from './viewer.js';

const sampleUrl = 'https://upload.wikimedia.org/wikipedia/commons/6/65/1%C2%AA_Mazurca_opus_1%2C_n%C2%BA_2%2C_Alberto_Nepomuceno%2C_Musica_Brasilis.pdf';
const spreads = {
  'one-page': { spread: 1, offset: 0 },
  'two-pages': { spread: 2, offset: 0 },
  booklet: { spread: 2, offset: 1 },
};
const byId = id => document.getElementById(id);
const start = byId('start');
const result = byId('result');
const file = byId('file');
const actions = byId('actions');
const reading = byId('reading');
const readingText = byId('reading-text');
const progress = byId('progress');
const tools = byId('tools');
const summary = byId('summary');
const undo = byId('undo');
const exports = document.querySelectorAll('[data-export]');
const stage = createStage(byId('stage'), { onMove: movePage, onOpen: openPage });
const viewer = createViewer(byId('viewer'));

let score;
let layout = 'one-page';
let view = 'before';
let edits = {};
let opening;
let exporting;
let introTimer;

function say(message) {
  byId(result.hidden ? 'status' : 'result-status').textContent = message;
}

// The progress takes the place of the buttons, or of the tools when a score is open.
function showReading(on) {
  const replaced = result.hidden ? actions : tools;
  if (on) replaced.before(reading);
  actions.hidden = on && replaced === actions;
  tools.hidden = on && replaced === tools;
  reading.hidden = !on;
}

// The planned pages, or the last ones made by hand.
function current() {
  const { before, after } = score.plan(layout);
  const mine = edits[layout]?.at(-1);
  return { before, after: mine?.state ?? after, edited: !!mine };
}

function setView(value) {
  view = value;
  document.querySelector(`input[name="view"][value="${value}"]`).checked = true;
}

function draw(moved) {
  const plan = current();
  const message = summarize(plan, view, score.failed);
  if (summary.textContent !== message) summary.textContent = message;
  undo.hidden = !plan.edited;
  stage.show(score, { state: plan[view], view, editable: view === 'after', ...spreads[layout] }, moved);
}

function compare(value) {
  clearTimeout(introTimer);
  setView(value);
  const { before, after } = current();
  draw(score.moved(before, after));
}

function change(next, page) {
  const { after } = current();
  next();
  say('');
  draw(score.moved(after, current().after, page + 1));
}

function movePage(page, end) {
  const state = score.move(current().after, page, end, layout);
  if (state) change(() => (edits[layout] ??= []).push({ state, page }), page);
  else draw();
}

function undoMove() {
  const last = edits[layout]?.at(-1);
  if (view === 'after' && last) change(() => edits[layout].pop(), last.page);
}

function openPage(page) {
  clearTimeout(introTimer);
  viewer.open(score, current()[view], page, spreads[layout]);
}

function show(next, name) {
  const previous = score;
  clearTimeout(introTimer);
  score = next;
  if (previous) Promise.resolve(exporting).catch(() => {}).then(() => previous.close());

  score.name = name;
  edits = {};
  byId('viewer').close();
  byId('file-name').textContent = name;
  start.hidden = true;
  result.hidden = false;
  const { before, after } = current();
  if (before === after) {
    setView('after');
    draw();
  } else {
    setView('before');
    draw();
    stage.tint(score.moved(before, after));
    introTimer = setTimeout(() => compare('after'), 1300);
  }
  byId('result-title').focus({ preventScroll: true });
}

// The newest request wins. The open score stays until the next one has been read.
async function load(name, getSource, sourceError) {
  opening?.abort();
  const controller = opening = new AbortController();
  const { signal } = controller;
  say('');
  readingText.textContent = 'Opening';
  progress.removeAttribute('value');
  showReading(true);
  const finish = () => {
    if (opening !== controller) return false;
    opening = null;
    showReading(false);
    return true;
  };

  try {
    let source;
    try {
      source = await getSource(signal);
    } catch (error) {
      if (finish()) say(sourceError);
      console.warn(error);
      return;
    }
    const { openScore } = await import('./score.js');
    const next = await openScore(source, {
      signal,
      assets: './vendor/',
      preview: Math.min(900, Math.ceil(420 * devicePixelRatio)),
      onProgress(page, count) {
        if (signal.aborted) return;
        readingText.textContent = `Reading page ${page} of ${count}`;
        progress.max = count;
        progress.value = page - 1;
      },
    });
    if (finish()) show(next, name);
    else await next.close();
  } catch (error) {
    if (!finish()) return;
    console.error(error);
    say(error instanceof ScoreError ? error.message : 'Something went wrong. Try again.');
  }
}

function openFiles(list) {
  const files = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (files.length) load(files[0].name, () => files);
}

function openAddress(url, name, message) {
  load(name, async signal => {
    // The limit is for reaching the server. A slow download can be cancelled.
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timer = setTimeout(stop, 20_000);
    signal.addEventListener('abort', stop);
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    clearTimeout(timer);
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    return response.arrayBuffer();
  }, message);
}

for (const id of ['choose', 'open']) byId(id).addEventListener('click', () => file.click());
file.addEventListener('change', () => {
  openFiles(file.files);
  file.value = '';
});
byId('sample').addEventListener('click', () => {
  openAddress(sampleUrl, 'Mazurca, op. 1, no. 2.pdf', "The sample couldn't be loaded. Choose a score instead.");
});
byId('cancel').addEventListener('click', () => {
  opening?.abort();
  opening = null;
  showReading(false);
  (result.hidden ? byId('choose') : byId('open')).focus();
});

const dragging = on => document.documentElement.classList.toggle('dragging', on);
window.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  dragging(true);
});
window.addEventListener('dragleave', event => {
  if (!event.relatedTarget) dragging(false);
});
window.addEventListener('drop', event => {
  dragging(false);
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  openFiles(event.dataTransfer.files);
});

window.addEventListener('paste', event => {
  if (event.clipboardData.files.length) openFiles(event.clipboardData.files);
});

for (const input of document.querySelectorAll('input[name="view"]')) {
  input.addEventListener('change', () => compare(input.value));
}
for (const input of document.querySelectorAll('input[name="layout"]')) {
  input.addEventListener('change', () => {
    clearTimeout(introTimer);
    layout = input.value;
    setView('after');
    draw();
  });
}
undo.addEventListener('click', undoMove);
window.addEventListener('keydown', event => {
  if (event.key !== 'z' || !(event.metaKey || event.ctrlKey) || event.shiftKey || result.hidden || byId('viewer').open) return;
  event.preventDefault();
  undoMove();
});

// One export at a time, always of the new pages.
function onExport(id, busyLabel, run) {
  const button = byId(id), label = button.textContent;
  button.addEventListener('click', async () => {
    if (!score || exporting) return;
    say('');
    for (const other of exports) other.disabled = true;
    button.textContent = busyLabel;
    try {
      exporting = run(current().after.layouts, savedName(score.name), button);
      await exporting;
    } catch (error) {
      console.error(error);
      say("This score couldn't be saved. Try again.");
    } finally {
      exporting = null;
      for (const other of exports) other.disabled = false;
      button.textContent = label;
    }
  });
}

onExport('save', 'Saving', (layouts, name) => savePdf(score, layouts, name));
onExport('save-images', 'Saving', (layouts, name, button) => saveImages(score, layouts, name, (page, count) => {
  if (count > 1) button.textContent = `Saving ${page} of ${count}`;
}));
onExport('print', 'Preparing', layouts => print(score, layouts));
onExport('share', 'Preparing', (layouts, name) => share(score, layouts, name));
byId('print').hidden = !canPrint;
byId('share').hidden = !canShare;

window.addEventListener('error', ({ error, filename }) => {
  if (error && filename.startsWith(location.origin)) say('Something went wrong. Try again.');
});

const query = new URLSearchParams(location.search);
if (Object.hasOwn(spreads, query.get('layout'))) {
  layout = query.get('layout');
  document.querySelector(`input[name="layout"][value="${layout}"]`).checked = true;
}
if (query.has('score')) {
  const url = webAddress(query.get('score'), location.href);
  const message = "That score couldn't be loaded. Choose a file instead.";
  if (url) openAddress(url, nameFromUrl(url), message);
  else say(message);
}
