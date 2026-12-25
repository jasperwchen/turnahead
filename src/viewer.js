// Shows finished pages large enough to read, one or two at a time.
export function createViewer(dialog) {
  const pages = dialog.querySelector('.viewer-pages');
  const [previous, next] = dialog.querySelectorAll('[data-step]');
  const drawn = new Map();
  let score, layouts, spread, offset, group;

  const inGroup = n => Array.from({ length: spread }, (_, i) => n * spread + i - offset).filter(i => layouts[i]);

  async function picture(page) {
    for await (const canvas of score.pictures([layouts[page]], Math.min(2400, Math.ceil(innerWidth / spread * devicePixelRatio)))) return canvas;
  }

  function drawing(page) {
    if (!drawn.has(page)) drawn.set(page, picture(page));
    return drawn.get(page);
  }

  function show(n) {
    group = n;
    const shown = inGroup(n), after = inGroup(n + 1);
    for (const page of drawn.keys()) if (![...shown, ...after].includes(page)) drawn.delete(page);
    previous.disabled = !inGroup(n - 1).length;
    next.disabled = !after.length;
    dialog.setAttribute('aria-label', `Page${shown.length > 1 ? 's' : ''} ${shown.map(i => i + 1).join(' and ')} of ${layouts.length}`);
    pages.style.setProperty('--ratio', score.pageWidth / score.pageHeight);
    pages.style.setProperty('--count', spread);
    pages.replaceChildren(...shown.map(page => {
      const paper = Object.assign(document.createElement('div'), { className: 'viewer-page' });
      drawing(page).then(canvas => paper.append(canvas), error => {
        console.error(error);
        paper.textContent = "This page couldn't be shown.";
      });
      return paper;
    }));
    // The next page is ready when it is turned.
    Promise.allSettled(shown.map(drawing)).then(() => { if (dialog.open && group === n) after.forEach(drawing); });
  }

  const step = by => { if (inGroup(group + by).length) show(group + by); };
  for (const button of [previous, next]) button.addEventListener('click', () => step(Number(button.dataset.step)));
  pages.addEventListener('click', event => step(event.clientX > innerWidth / 2 ? 1 : -1));
  dialog.addEventListener('keydown', event => {
    const by = { ArrowLeft: -1, PageUp: -1, ArrowRight: 1, PageDown: 1, ' ': 1 }[event.key];
    if (!by || event.key === ' ' && event.target.closest('button')) return;
    event.preventDefault();
    step(by);
  });
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    pages.replaceChildren();
    drawn.clear();
  });

  return {
    open(nextScore, state, page, options) {
      score = nextScore;
      layouts = state.layouts;
      ({ spread, offset } = options);
      dialog.showModal();
      show(Math.floor((page + offset) / spread));
    },
  };
}
