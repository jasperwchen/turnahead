import { MOMENT, NEED } from './engine/turns.js';
import { turnLabel } from './app-text.js';

const MOVE = 1500;
const TINT_STAYS = 1400;
const MAX_WIDTH = 420;
const EDGE = 70;
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function element(name, className, style = {}) {
  const node = document.createElement(name);
  node.className = className;
  Object.assign(node.style, style);
  return node;
}

const px = value => `${value}px`;

/**
 * Draws the pages of a score, shows which bars move, and lets people drag lines and page ends.
 * onMove(page, end) asks to end a page after turns[end]. onOpen(page) asks for a closer look.
 */
export function createStage(root, { onMove, onOpen }) {
  const papers = element('div', 'layer'), pieces = element('div', 'layer'), marks = element('div', 'layer');
  root.append(papers, pieces, marks);

  let score, state, view, spread, offset, editable;
  let stageWidth = 0, frames = [], placements = new Map(), firstTurn = [];
  let settle, fade, scrollFrame, drag, tinted = [], press, tapped = -1;
  const displayed = new Map(), moving = new Set(), seen = new Set();

  // Pages and what is on them

  function ends(page) {
    return [state.list[page - 1]?.end ?? -1, state.list[page].end];
  }

  // The part of a line that is on a page, as [from, to] of turns.
  function bars({ system, cue }, page) {
    if (cue) return null;
    const [from, to] = ends(page);
    return [Math.max(from, firstTurn[system] - 1), Math.min(to, firstTurn[system + 1] - 1)];
  }

  function arrange() {
    const { layouts } = state;
    const gap = stageWidth < 600 ? 22 : 34;
    const slots = layouts.length + offset;
    const groups = Math.ceil(slots / spread);
    const columns = Math.max(1, Math.min(groups, Math.floor((stageWidth + gap) / (280 * spread + gap))));
    const width = Math.min(spread === 1 ? MAX_WIDTH : 365, (stageWidth - gap * (columns - 1)) / (columns * spread));
    const scale = width / score.pageWidth, height = score.pageHeight * scale;
    const left = (stageWidth - width * columns * spread - gap * (columns - 1)) / 2;
    const rows = Math.ceil(groups / columns);
    root.style.height = px(rows * height + Math.max(0, rows - 1) * gap);
    frames = [];
    placements = new Map();
    layouts.forEach((layout, page) => {
      const slot = page + offset, group = Math.floor(slot / spread);
      const x = left + (group % columns) * (width * spread + gap) + (slot % spread) * width;
      const y = Math.floor(group / columns) * (height + gap);
      frames.push({ x, y, width, height, turn: layout.turn });
      for (const piece of layout.pieces) {
        placements.set(piece.key, {
          piece, page, bars: bars(piece, page), x: x + piece.dx * scale, y: y + piece.dy * scale, scale: scale * piece.scale,
        });
      }
    });
  }

  function drawPapers() {
    papers.replaceChildren(...frames.map(({ x, y, width, height }, page) => {
      const paper = element('div', 'paper', { left: px(x), top: px(y), width: px(width), height: px(height) });
      paper.tabIndex = 0;
      paper.role = 'button';
      paper.setAttribute('aria-label', `Page ${page + 1}, larger`);
      return paper;
    }));
    const folds = frames.flatMap(({ x, y, height }, page) => (page + offset) % spread && page ? element('div', 'fold', { left: px(x), top: px(y), height: px(height) }) : []);
    marks.replaceChildren(...folds, ...frames.flatMap(({ x, y, width, height, turn }, page) => {
      if (!turn) return [];
      const mark = element(editable ? 'button' : 'div', turn.rushed ? 'turn rushed' : 'turn', { right: px(stageWidth - x - width), top: px(y + height) });
      const label = turnLabel(turn, MOMENT);
      mark.append(Object.assign(element('span', 'turn-label'), { textContent: label }));
      if (editable) {
        mark.type = 'button';
        mark.dataset.page = page;
        mark.setAttribute('aria-label', `End of page ${page + 1}, ${label}. Use the arrow keys to move it.`);
      }
      return [mark];
    }));
  }

  // Pieces of music. Only those near the window are painted.

  function paint({ piece }, keepCrop) {
    let item = displayed.get(piece.key);
    if (!item) {
      const box = element('div', 'piece'), canvas = element('canvas', ''), tint = element('div', 'tint');
      box.append(canvas, tint);
      pieces.append(box);
      item = { box, canvas, tint };
      displayed.set(piece.key, item);
    }
    const crop = [piece.page, piece.sx, piece.sy, piece.sw, piece.sh];
    if (item.crop && (keepCrop || item.crop.every((value, i) => value === crop[i]))) return item;
    item.crop = crop;
    const source = score.previews[piece.page], reading = score.readings[piece.page];
    if (!source) return item;
    const xScale = source.width / reading.width, yScale = source.height / reading.height;
    const { canvas } = item;
    canvas.width = Math.ceil(piece.sw * xScale);
    canvas.height = Math.ceil(piece.sh * yScale);
    canvas.style.width = px(piece.sw);
    canvas.style.height = px(piece.sh);
    canvas.getContext('2d').drawImage(source, piece.sx * xScale, piece.sy * yScale, piece.sw * xScale, piece.sh * yScale,
      0, 0, canvas.width, canvas.height);
    return item;
  }

  function place({ box }, { piece, x, y, scale }, opacity = piece.cue ? 0.45 : 1) {
    box.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    box.style.opacity = opacity;
  }

  function remove(key) {
    const { box, canvas } = displayed.get(key);
    canvas.width = canvas.height = 0;
    box.remove();
    displayed.delete(key);
  }

  // Where bars [from, to] are within a piece, in its own pixels.
  function part({ piece, bars }, [from, to]) {
    if (!bars) return null;
    const a = Math.max(from, bars[0]), b = Math.min(to, bars[1]);
    if (a >= b) return null;
    if (piece.key.endsWith(':head')) return [0, piece.sw];
    const start = a === bars[0] ? 0 : score.turns[a].x - piece.sx;
    return [start, b === bars[1] ? piece.sw : score.turns[b].x - piece.sx];
  }

  function tint(ranges) {
    tinted = ranges;
    seen.clear();
    for (const [key, item] of displayed) paintTint(item, placements.get(key));
  }

  // On the new pages, the highlight goes once it has been in view for a moment.
  function fadeTint() {
    clearTimeout(fade);
    if (view !== 'after' || !tinted.length) return;
    fade = setTimeout(() => {
      if (drag) return;
      for (const [key, item] of displayed) {
        const placement = placements.get(key);
        if (!placement || !visible(placement)) continue;
        seen.add(key);
        paintTint(item, placement);
      }
    }, TINT_STAYS);
  }

  function paintTint({ tint }, placement) {
    const parts = placement && !seen.has(placement.piece.key) ? tinted.flatMap(range => [part(placement, range) ?? []].filter(p => p.length)) : [];
    tint.classList.toggle('on', parts.length > 0);
    if (!parts.length) return;
    const left = Math.min(...parts.map(p => p[0])), right = Math.max(...parts.map(p => p[1]));
    Object.assign(tint.style, { left: px(left), width: px(right - left), height: px(placement.piece.sh) });
  }

  // A line that was cut comes out of the line it was part of.
  function origin(placement, previous) {
    const { piece } = placement;
    const same = previous.get(piece.key);
    if (same) return same;
    for (const old of previous.values()) {
      const { system, cue, sx, sw } = old.piece;
      if (system !== piece.system || cue || piece.cue || old.piece.key.endsWith(':head') || piece.sx < sx || piece.sx >= sx + sw) continue;
      return { piece, x: old.x + (piece.sx - old.piece.sx) * old.scale, y: old.y, scale: old.scale };
    }
    return null;
  }

  function visible({ piece, x, y, scale }) {
    const { left, top } = root.getBoundingClientRect();
    return x + left < innerWidth && x + left + piece.sw * scale > 0 && y + top < innerHeight && y + top + piece.sh * scale > 0;
  }

  function refresh(previous, delays) {
    if (!score) return;
    // Both ends of a visible move stay painted until it is over.
    if (previous) for (const [key, placement] of previous) if (visible(placement)) moving.add(key);

    const shown = new Set(), entering = [];
    for (const [key, placement] of placements) {
      const from = previous && origin(placement, previous);
      if (!moving.has(key) && !visible(placement) && !(from && visible(from))) continue;
      shown.add(key);
      if (previous) moving.add(key);
      const fresh = !displayed.has(key);
      // A line that gets its bars back waits for them to arrive.
      const item = paint(placement, previous?.get(key)?.piece.sw < placement.piece.sw);
      paintTint(item, placement);
      const { delay = 0, front = false } = delays?.get(key) ?? {};
      item.box.style.transitionDelay = `${delay}ms`;
      item.box.classList.toggle('front', front);
      if (previous && fresh) {
        place(item, from ?? placement, from && !key.endsWith(':head') ? 1 : 0);
        entering.push([item, placement]);
      } else place(item, placement);
    }
    for (const [key, item] of displayed) {
      if (shown.has(key)) continue;
      if (!moving.has(key)) {
        remove(key);
        continue;
      }
      const old = previous?.get(key);
      const to = old && !key.endsWith(':head') && origin(old, placements);
      if (to) {
        paintTint(item, old);
        item.box.style.transitionDelay = '350ms';
        item.box.classList.add('front');
        place(item, to);
      } else if (previous) item.box.style.opacity = 0;
    }
    if (entering.length) {
      root.getBoundingClientRect();
      for (const [item, placement] of entering) place(item, placement);
    }
  }

  // First the pages that get bars make room, then the bars go over, then the pages they left close up.
  function choreograph(ranges) {
    const delays = new Map(), receiving = new Set();
    const moves = placement => ranges.some(range => part(placement, range));
    for (const placement of placements.values()) if (moves(placement)) receiving.add(placement.page);
    for (const [key, placement] of placements) {
      if (moves(placement)) delays.set(key, { delay: 350, front: true });
      else delays.set(key, { delay: receiving.has(placement.page) ? 0 : 800 });
    }
    return delays;
  }

  function finish() {
    clearTimeout(settle);
    clearTimeout(fade);
    moving.clear();
    root.classList.remove('animate');
  }

  function draw({ moved } = {}) {
    if (!score) return;
    stageWidth = root.clientWidth;
    if (!stageWidth) return;
    finish();
    const previous = placements;
    arrange();
    drawPapers();
    const animate = moved && !motion.matches;
    tint(moved ?? (view === 'before' ? tinted : []));
    root.classList.toggle('animate', !!animate);
    refresh(animate ? previous : undefined, animate ? choreograph(moved) : undefined);
    if (animate) {
      settle = setTimeout(() => {
        finish();
        refresh();
        fadeTint();
      }, MOVE + 60);
    } else fadeTint();
  }

  // Dragging

  function point(event) {
    const { left, top } = root.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  }

  const pageAt = ({ x, y }) => frames.findIndex(f => x >= f.x && x <= f.x + f.width && y >= f.y && y <= f.y + f.height);

  function lineAt(at) {
    for (const placement of placements.values()) {
      const { piece, x, y, scale, bars } = placement;
      if (bars && at.x >= x && at.x <= x + piece.sw * scale && at.y >= y && at.y <= y + piece.sh * scale) return placement;
    }
    return null;
  }

  // Where the page would end after turns[index], on the screen.
  function spot(index) {
    const { system, x, free } = score.turns[index];
    const { staves, right } = score.systems[system];
    if (!staves.length) return null;
    for (const placement of placements.values()) {
      const { piece, bars, scale } = placement;
      if (piece.system !== system || piece.key.endsWith(':head') || !bars || index <= bars[0] || index > bars[1]) continue;
      return {
        index, free, x: placement.x + ((x ?? right) - piece.sx) * scale,
        top: placement.y + (staves[0].top - piece.sy) * scale, bottom: placement.y + (staves.at(-1).bottom - piece.sy) * scale,
      };
    }
    return null;
  }

  function showFlag(at) {
    drag.flag?.remove();
    drag.flag = null;
    if (!at) return;
    const { index, free, x, top, bottom } = at;
    const rushed = free < NEED;
    const flag = element('div', rushed ? 'flag rushed' : 'flag', { left: px(x), top: px(top), height: px(bottom - top) });
    if (index < score.turns.length - 1) flag.append(Object.assign(element('span', 'turn-label'), { textContent: turnLabel({ free, rushed }, MOMENT) }));
    marks.append(drag.flag = flag);
  }

  function showFull(page) {
    drag.flag?.remove();
    const { x, y, width, height } = frames[page];
    const flag = element('div', 'full turn-label', { left: px(x + width / 2), top: px(y + height - 44) });
    flag.textContent = 'This page is full';
    marks.append(drag.flag = flag);
  }

  function nearest(at) {
    let best, least = Infinity;
    for (const place of drag.spots) {
      const away = Math.max(place.top - at.y, at.y - place.bottom, 0) * 4 + Math.abs(place.x - at.x);
      if (away < least) [best, least] = [place, away];
    }
    return best;
  }

  function startTurn(page, event) {
    const [from, end] = ends(page);
    const spots = [];
    for (let i = from + 1; i <= score.furthest(state, page); i++) spots.push(spot(i) ?? []);
    drag = { kind: 'turn', page, from: end, to: end, spots: spots.flat(), pointer: event };
    for (const { free, x, top, bottom } of drag.spots) {
      if (free >= NEED) marks.append(element('div', 'free', { left: px(x), top: px(top), height: px(bottom - top) }));
    }
    root.classList.add('moving-turn');
    follow();
  }

  function startLine(placement, event) {
    drag = { kind: 'line', page: placement.page, line: placement, start: point(event), pointer: event, to: null, full: false };
    root.classList.add('moving-line');
    for (const [key, { page }] of placements) if (page === placement.page) moving.add(key);
    follow();
  }

  // The lines that go along: those after it to the next page, those before it to the page before.
  function carried(target) {
    const { page, line } = drag;
    const [from, to] = ends(page);
    if (target === page + 1) return [line.bars[0], to];
    if (target === page - 1) return [from, line.bars[1]];
    return line.bars;
  }

  function follow() {
    const at = point(drag.pointer);
    if (drag.kind === 'turn') {
      const place = nearest(at);
      if (place.index === drag.to && drag.flag) return;
      drag.to = place.index;
      showFlag(place);
      tint([[Math.min(drag.from, drag.to), Math.max(drag.from, drag.to)]]);
      return;
    }
    const { page, start } = drag;
    const target = pageAt(at), range = carried(target);
    let move = null;
    if (target === page + 1) move = [page, range[0]];
    if (target === page - 1 && score.furthest(state, target) >= range[1]) move = [target, range[1]];
    [...papers.children].forEach((paper, i) => paper.classList.toggle('target', !!move && i === target));
    const full = !move && page > 0 && target === page - 1;
    if (String(move) !== String(drag.to) || full !== drag.full) {
      if (full) showFull(target);
      else showFlag(move && move[1] >= 0 ? spot(move[1]) : null);
    }
    Object.assign(drag, { to: move, full });
    tint([range]);
    for (const [key, item] of displayed) {
      const placement = placements.get(key);
      const lifted = placement?.page === page && part(placement, range);
      item.box.classList.toggle('lifted', !!lifted);
      place(item, lifted ? { ...placement, x: placement.x + at.x - start.x, y: placement.y + at.y - start.y } : placement);
    }
  }

  function autoscroll() {
    if (!drag) return;
    const { clientY } = drag.pointer;
    const speed = clientY < EDGE ? clientY - EDGE : clientY > innerHeight - EDGE ? clientY - innerHeight + EDGE : 0;
    if (speed) {
      scrollBy(0, speed / 4);
      follow();
    }
    requestAnimationFrame(autoscroll);
  }

  function endDrag(done) {
    const { kind, page, from, to } = drag;
    // The next draw animates from where the lines were dropped.
    for (const [key, { box }] of displayed) {
      box.classList.remove('lifted');
      const placement = placements.get(key);
      if (!placement || kind !== 'line' || !done || !to) continue;
      const { m41: x, m42: y } = new DOMMatrix(getComputedStyle(box).transform);
      placements.set(key, { ...placement, x, y });
    }
    drag.flag?.remove();
    marks.querySelectorAll('.free').forEach(node => node.remove());
    papers.querySelectorAll('.target').forEach(node => node.classList.remove('target'));
    root.classList.remove('moving-turn', 'moving-line');
    drag = null;
    if (done && kind === 'turn' && to !== from) return onMove(page, to);
    if (done && kind === 'line' && to) return onMove(...to);
    tint([]);
    for (const [key, placement] of placements) if (displayed.has(key)) place(displayed.get(key), placement);
  }

  function hover(line) {
    root.classList.toggle('over-line', !!line);
    for (const [key, { box }] of displayed) {
      const at = placements.get(key);
      box.classList.toggle('hover', !!line && at?.page === line.page && at.piece.system === line.piece.system);
    }
  }

  function begin(event) {
    hover(null);
    const { mark, line } = press;
    finish();
    press.started = true;
    root.setPointerCapture(press.id);
    if (mark) startTurn(Number(mark.dataset.page), event);
    else startLine(line, event);
    requestAnimationFrame(autoscroll);
  }

  function release() {
    clearTimeout(press?.timer);
    press = null;
  }

  root.addEventListener('pointerdown', event => {
    if (!score || event.button || press) return;
    const at = point(event), mark = event.target.closest('button.turn');
    press = { id: event.pointerId, at: event, mark, page: pageAt(at), line: editable && !mark ? lineAt(at) : null };
    // A finger scrolls the page, unless it rests on a line first.
    if (event.pointerType === 'touch' && press.line) press.timer = setTimeout(() => begin(event), 350);
  });
  root.addEventListener('pointermove', event => {
    if (!press) {
      hover(editable && event.pointerType !== 'touch' ? lineAt(point(event)) : null);
      return;
    }
    if (event.pointerId !== press.id) return;
    if (!press.started) {
      if (Math.hypot(event.clientX - press.at.clientX, event.clientY - press.at.clientY) < 6) return;
      if (press.mark || press.line && event.pointerType !== 'touch') begin(event);
      else release();
      if (!drag) return;
    }
    drag.pointer = event;
    follow();
  });
  root.addEventListener('pointerup', event => {
    if (event.pointerId !== press?.id) return;
    const { started, mark, page } = press;
    release();
    tapped = started || mark ? -1 : page;
    if (started) endDrag(true);
  });
  // Opened on the click, or the click that follows a touch would land on what was opened.
  root.addEventListener('click', () => {
    if (tapped >= 0) onOpen(tapped);
    tapped = -1;
  });
  root.addEventListener('pointerleave', () => { if (!press) hover(null); });
  root.addEventListener('pointercancel', () => {
    if (press?.started) endDrag(false);
    release();
  });
  root.addEventListener('touchmove', event => { if (drag) event.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', event => { if (press) event.preventDefault(); });

  addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) {
      endDrag(false);
      release();
      return;
    }
    if (event.key === 'Enter' && event.target.parentNode === papers) return onOpen([...papers.children].indexOf(event.target));
    const mark = event.target.closest?.('button.turn');
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!mark || !step || drag) return;
    event.preventDefault();
    const page = Number(mark.dataset.page), [from, end] = ends(page);
    if (end + step <= from || end + step > score.furthest(state, page)) return;
    onMove(page, end + step);
    marks.querySelector(`[data-page="${page}"]`)?.focus();
  });

  new ResizeObserver(() => {
    if (root.clientWidth !== stageWidth && !drag) draw();
  }).observe(root);
  function queue() {
    scrollFrame ??= requestAnimationFrame(() => {
      scrollFrame = null;
      refresh();
      if (drag) follow();
      else if (!moving.size) fadeTint();
    });
  }
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  motion.addEventListener('change', () => draw());

  return {
    /** Shows a state of the score. moved lists the bars that changed page since the last one. */
    show(next, options, moved) {
      if (next !== score) {
        finish();
        for (const key of [...displayed.keys()]) remove(key);
        placements.clear();
        score = next;
        tinted = [];
        firstTurn = [];
        score.turns.forEach(({ system }, i) => { firstTurn[system] ??= i; });
        firstTurn.push(score.turns.length);
      }
      ({ state, view, spread, offset, editable } = options);
      draw({ moved });
    },
    /** Marks bars that are about to move. */
    tint,
  };
}
