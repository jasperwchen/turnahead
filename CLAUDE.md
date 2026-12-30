# Turn Ahead
Rearranges sheet music so you can turn pages during rests. A web app of plain files, with no server. It is not an npm package.

- `src/engine/`: pure JavaScript, no dependencies. Reads a page image, finds turns, plans and lays out pages. Data shapes are in `src/types.js`.
- `src/score.js`: `openScore`, the shared core: opens files, reads every page, compares before and after for each layout, moves page ends by hand, saves. The app and the tests go through it.
- `src/notation.js`: engraves MusicXML and MEI with Verovio into pages, which are then read like any other page.
- `src/platform/`: what differs between the browser and Node, imported as `#platform`. Node only runs the tests. The browser reads pages in `src/page-worker.js` and falls back to the main thread.
- `src/pdf-out.js`: writes the new PDF. Clean pages stay vector and are stored once, scans become one image per source page.
- `src/errors.js`: `ScoreError`. Its messages are shown to people as they are.
- `src/app.js`, `src/app-text.js`: the screen and its texts. `src/stage.js` draws the pages, the moving lines and the dragging, `src/viewer.js` shows pages large, `src/export.js` saves, prints and shares.
- `vite.config.js` copies pdf.js, Verovio and libheif to `vendor/`. They are only fetched when a score needs them.
- `.github/workflows/pages.yml`: every push to `main` runs the tests, builds, and puts the app on https://jasperwchen.github.io/turnahead/.
- `test/real.html`: compares the reader with hand-counted real scores. In the console of `/test/real.html` on the dev server, `check()` compares line and bar counts, `mark(name, page)` shows what was found, and `spots(name, pages)` cuts out every turn called free. After every engine change run `check()` and look at `spots` for the changed scores, because drawn test scores miss real print problems.

Rules
- A missed note must never read as free time. A false "busy" is fine, a false "free" is a bug.
- Only the hands of the person who turns count (`System.hands`): the piano in a song, not the singer.
- No page is ever lost. A page that can't be read, or has no music, is kept whole.
- Plans rank by rushed turns, then turns with no time at all, then pages. If nothing gets better, the source comes back unchanged.
- What moved must be visible: only lines that change page are highlighted, and pages that stay the same don't move.
- Moves by hand go through `movePageEnd`. It may never lose or repeat a bar.
- `docs/before-after.gif` and `docs/drag.png` show the app on the sample. Make them again if the screen changes.
