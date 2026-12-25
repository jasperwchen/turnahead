# Turn Ahead

**Sheet music with page turns you can actually make.**

![Three pages of a piano piece. Before, two of the three page turns come while both hands are playing. One highlighted line moves back a page, and the first turn now lands on a full bar of rest.](docs/before-after.gif)

Both of your hands are playing, and the page ends. Something has to give.

Pianists know the workarounds. Tape photocopies together. Learn the bars around every corner by heart. [Hire someone to sit next to you and turn](https://www.npr.org/2009/01/19/99499124/turning-a-page-better-consult-a-professional). A tablet and a foot pedal make the turn faster, but it still comes in the middle of a run.

The real fix is to end the page somewhere else. Good publishers do this by hand. [Henle's editors](https://blog.henle.de/en/2015/06/08/does-it-work-or-doesn%e2%80%99t-it-about-page-turns-in-the-music/) call it "sometimes even a most time-consuming task". Most of the PDFs we play from never got that care.

Turn Ahead does it for you. Give it a score, and it rearranges the pages so you can turn during rests. You get a PDF back, for paper or a tablet.

## Try it

```bash
npm install
npm run dev
```

Drop in a score, or press **Try a sample**. The lines that move are highlighted, so you can follow them to their new page:

- **Blue corner:** a hand is free, and for how long.
- **Red corner:** a rushed turn, because both hands are busy.

Then tell it how you read: one page at a time, two pages next to each other, or as a booklet printed on both sides. Each one turns at different places, so each one gets its own arrangement.

### Move things yourself

You know where you breathe and which bars you know by heart. Drag a line of music to the page before or after, or pull the corner of a page to the bar where you want to turn. Blue lines show where a hand is free.

![The corner of a page is being pulled up into the music. Blue lines mark the bars where a hand is free, and the music after the new page end is highlighted.](docs/drag.png)

On a phone or tablet, rest your finger on a line before you drag it. With a keyboard, use the arrow keys on a corner. You can undo every step.

Save the result as a PDF or as images, or print it straight away.

Everything happens in your browser. Your music is never uploaded.

## What it can read

- Piano music, songs, violin with piano, chamber scores and solo parts. In a song, only the pianist's hands count, because the singer isn't the one turning.
- Clean PDFs and old scans. Scans are straightened and whitened.
- Photos of pages: iPhone photos (HEIC), JPEG, PNG and WebP. You can also paste a screenshot.
- MusicXML and MEI files from notation programs such as MuseScore, Sibelius, Finale and Dorico.

Clean scores stay perfectly sharp, because the original print is moved, not redrawn. A page it can't read is kept exactly as it was, so no music gets lost.

## Add it to your app

```bash
npm install turnahead
```

```js
import { fixPageTurns } from 'turnahead';

const { pdf, before, after } = await fixPageTurns(file);

console.log(`${before.rushed} rushed turns, now ${after.rushed}`);
```

This works in the browser and in Node 22.13 or later. `file` can be a `File`, a `Blob`, an `ArrayBuffer` or a `Uint8Array`, or a list of page images. `pdf` is a `Uint8Array`.

All options are optional:

```js
await fixPageTurns(file, {
  layout: 'two-pages',                       // or 'one-page' (the default) or 'booklet'
  onProgress: (page, count) => {},           // before each page
  signal: controller.signal,                 // stop early
  assets: '/vendor/',                        // your own copies of the libraries, instead of jsDelivr
});
```

`assets` is a folder with `pdfjs-dist`, and with `verovio` and `libheif-js` if you want MusicXML and HEIC. In the browser those two are only fetched when such a file is opened. In Node, install them if you need them: `npm install verovio libheif-js`.

If something is wrong with the file, you get a `ScoreError`. Its `message` is written for your users, and its `code` is for you: `unsupported`, `unreadable`, `password`, `damaged` or `no-music`.

### On a server, in any language

The command line reads and writes files or streams, so anything that can start a program can use it.

```bash
npx turnahead score.pdf
npx -p turnahead -p verovio turnahead score.musicxml
```

```python
fixed = subprocess.run(['npx', 'turnahead', '-'], input=pdf, capture_output=True, check=True).stdout
```

### With a link

Host the app and point it at any score. This also works in an `<iframe>`.

```html
<a href="https://your-site.example/?score=https://your-site.example/sonata.pdf">Fix the page turns</a>
```

Add `&layout=two-pages` or `&layout=booklet` to choose how it is read. If the score is on another site, that site has to allow it (CORS).

## Host it yourself

```bash
npm run build
```

Put the `dist` folder on any web host: GitHub Pages, Netlify, Cloudflare Pages, S3 or your own server. It is plain files, so there is no server to run and no account or key to set up. It works in a subfolder too.

## What it can't do

- It can only use rests that are there. If the music never lets a hand go, the turn stays rushed, and it tells you so.
- That is common. Of 15 free scores from Wikimedia Commons that I tried, 8 got better turns in at least one of the three ways to read, and 7 had no better place to turn.
- It doesn't follow repeats, so a turn back to an earlier page isn't planned for.
- Handwritten scores and guitar tablature aren't supported.
- On badly worn scans it may miss a rest. It would rather call a hand busy than promise you a turn you can't make.

## How it works

It finds the staves, bar lines, notes and rests on each page. For every bar line it works out how long a hand is free, before and after. Then it compares every way to break the piece into pages and picks the one with the fewest rushed turns, using as few pages as it can. When the best rest is in the middle of a line, the page ends there, and the clef and key are repeated on the next page.

The reader and planner have no dependencies and can be used on their own from `turnahead/engine`. The data they use is described in [`src/types.js`](src/types.js).

`npm test` runs the tests. Scores that come out wrong are the most useful bug reports.

## License

MIT. The libraries for MusicXML ([Verovio](https://www.verovio.org)) and HEIC ([libheif](https://github.com/strukturag/libheif)) are LGPL and are loaded as separate files. The music in the pictures and the sample is Alberto Nepomuceno's *1ª Mazurca*, edited by [Musica Brasilis](https://commons.wikimedia.org/wiki/File:1%C2%AA_Mazurca_opus_1,_n%C2%BA_2,_Alberto_Nepomuceno,_Musica_Brasilis.pdf), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
