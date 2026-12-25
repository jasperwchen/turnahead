function turns(count) {
  return count ? `${count} rushed ${count === 1 ? 'turn' : 'turns'}` : 'No rushed turns';
}

function list(numbers) {
  return numbers.length === 1 ? String(numbers[0]) : `${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1)}`;
}

function unread(failed) {
  if (!failed.length) return '';
  if (failed.length === 1) return `. Page ${failed[0] + 1} couldn't be read and is kept as it was`;
  const pages = failed.length > 3 ? `${failed.length} pages` : `Pages ${list(failed.map(i => i + 1))}`;
  return `. ${pages} couldn't be read and are kept as they were`;
}

function change({ before, after, edited }, view) {
  if (!before.turns) return 'No page turns';
  if (view === 'before') return turns(before.rushed);
  if (after.rushed > before.rushed) return `${turns(after.rushed)}, up from ${before.rushed}`;
  if (!before.rushed) return 'No rushed turns to fix';
  if (after.rushed < before.rushed) return `${turns(after.rushed)}, down from ${before.rushed}`;
  if (edited) return turns(after.rushed);
  return `${turns(after.rushed)}, ${after === before ? 'and no better place to turn' : 'with more time to turn'}`;
}

export function summarize(plan, view, failed = []) {
  return change(plan, view) + unread(failed);
}

export function turnLabel({ free, rushed }, moment) {
  if (rushed) return free < moment ? 'no time' : 'a moment free';
  const halves = Math.round(free * 2);
  if (halves === 1) return 'half a bar free';
  if (halves === 2) return '1 bar free';
  return `${Math.floor(halves / 2)}${halves % 2 ? '½' : ''} bars free`;
}

// A name for the new file, without an extension, that every system accepts.
export function savedName(name) {
  const base = name.replace(/\.(pdf|musicxml|xml|mxl|mei|hei[cf]|jpe?g|png|webp|gif|bmp|avif)$/i, '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim();
  return `${[...base].slice(0, 108).join('').trim() || 'Score'} - fixed`;
}

// The web address in a link, or null if it is not one.
export function webAddress(text, base) {
  try {
    const url = new URL(text, base);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function nameFromUrl({ pathname }) {
  const last = pathname.split('/').at(-1);
  try {
    return decodeURIComponent(last) || 'Score';
  } catch {
    return last;
  }
}
