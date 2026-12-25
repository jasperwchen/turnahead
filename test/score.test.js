import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { strToU8, zipSync } from 'fflate';
import { readFile } from 'node:fs/promises';
import { PDFDocument, degrees } from 'pdf-lib';
import { fixPageTurns, ScoreError } from '../src/index.js';
import { openScore } from '../src/score.js';
import { musicXml } from './support/musicxml.js';
import { drawMusic, scorePdf } from './support/score-pdf.js';

const good = await scorePdf(3);
const fails = (source, code) => assert.rejects(fixPageTurns(source), error => error instanceof ScoreError && error.code === code);

async function build(draw) {
  const pdf = await PDFDocument.create();
  await draw(pdf);
  return pdf.save();
}

test('one call moves the turns to a rest', async () => {
  const copy = good.slice(), pages = [];
  const { pdf, before, after } = await fixPageTurns(good, { onProgress: (...args) => pages.push(args) });
  assert.ok(Buffer.from(good).equals(copy), 'the input is not touched');
  assert.deepEqual(pages, [[1, 3], [2, 3], [3, 3]]);
  assert.deepEqual([before.pages, before.turns, before.rushed], [3, 2, 2]);
  assert.equal(after.rushed, 0);
  const output = await PDFDocument.load(pdf);
  assert.equal(output.getPageCount(), after.pages);
  assert.equal(output.getTitle(), 'Study');
  assert.deepEqual(output.getPage(0).getSize(), { width: 612, height: 792 });
  assert.equal((await fixPageTurns(pdf)).before.rushed, 0, 'the result reads as fixed');
});

test('a score that cannot get better comes back unchanged', async () => {
  const busy = await scorePdf(2, { lines: 5, rest: () => false });
  const { pdf, before, after } = await fixPageTurns(busy);
  assert.ok(Buffer.from(pdf).equals(busy));
  assert.deepEqual(before, after);
});

test('every kind of input', async () => {
  const buffer = good.buffer.slice(good.byteOffset, good.byteOffset + good.byteLength);
  for (const source of [buffer, new Blob([good]), Buffer.from(good), [good]]) {
    assert.equal((await fixPageTurns(source)).after.rushed, 0);
  }
  assert.equal((await fixPageTurns([good, good])).before.pages, 6);
});

test('page images become a PDF', async () => {
  const score = await openScore(good, { preview: 900 });
  const images = await Promise.all(score.previews.map(canvas => canvas.encode('png')));
  await score.close();
  const { pdf, before, after } = await fixPageTurns(images);
  assert.deepEqual([before.pages, before.rushed, after.rushed], [3, 2, 0]);
  const { width, height } = (await PDFDocument.load(pdf)).getPage(0).getSize();
  assert.ok(Math.abs(height - 842) < 1 && Math.abs(width - 651) < 2);
});

test('covers, odd sizes and rotated pages are kept', async () => {
  const pdf = await build(pdf => {
    pdf.addPage([400, 400]).drawText('Cover');
    drawMusic(pdf.addPage([612, 792]));
    pdf.addPage([20, 14000]);
    const turned = pdf.addPage([792, 612]);
    turned.setRotation(degrees(90));
    drawMusic(pdf.addPage([900, 700]), { lines: 2 });
  });
  const { before, after, pdf: output } = await fixPageTurns(pdf);
  assert.equal(before.pages, 5);
  assert.equal((await PDFDocument.load(output)).getPageCount(), after.pages);
});

test('one broken page does not sink the score', async () => {
  const pdf = await PDFDocument.load(good);
  const [, second] = pdf.getPages();
  second.node.set(pdf.context.obj('Contents') && second.node.keys().find(key => String(key) === '/Contents'), pdf.context.obj(7));
  second.node.set(second.node.keys().find(key => String(key) === '/MediaBox'), pdf.context.obj([0, 0, 0, 0]));
  const { pdf: output, after } = await fixPageTurns(await pdf.save());
  assert.equal((await PDFDocument.load(output)).getPageCount(), after.pages);
});

test('bad files give a clear reason', async () => {
  const text = await build(pdf => pdf.addPage().drawText('Dear reader'));
  const png = createCanvas(300, 400).toBuffer('image/png');
  await fails(new Uint8Array(), 'unsupported');
  await fails(Buffer.from('hello'), 'unsupported');
  await fails('score.pdf', 'unsupported');
  await fails([], 'damaged');
  await fails(Buffer.from('%PDF-1.7\n'), 'damaged');
  await fails(good.slice(0, good.length / 2), 'damaged');
  await fails(png.subarray(0, 60), 'damaged');
  await fails(png, 'no-music');
  await fails(text, 'no-music');
});

test('a locked PDF asks for a copy without a password', async () => {
  const zeros = `<${'00'.repeat(32)}>`;
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 99 99]>>',
    `<</Filter/Standard/V 1/R 2/O ${zeros}/U ${zeros}/P -4>>`];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj${body}endobj\n`;
    return `${String(at).padStart(10, '0')} 00000 n \n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 5\n0000000000 65535 f \n${offsets.join('')}trailer<</Size 5/Root 1 0 R/Encrypt 4 0 R/ID[<00><00>]>>\nstartxref\n${xref}\n%%EOF`;
  await fails(Buffer.from(pdf), 'password');
});

test('stopping, and errors in the caller, clean up', async () => {
  const reason = new Error('stop');
  await assert.rejects(fixPageTurns(good, { signal: AbortSignal.abort(reason) }), reason);
  const controller = new AbortController();
  let pages = 0;
  await assert.rejects(fixPageTurns(good, {
    signal: controller.signal,
    onProgress() { if (++pages === 2) controller.abort(reason); },
  }), reason);
  assert.equal(pages, 2);
  await assert.rejects(fixPageTurns(good, { onProgress() { throw reason; } }), reason);
  const results = await Promise.all([fixPageTurns(good), fixPageTurns(good, { layout: 'two-pages' })]);
  assert.deepEqual(results.map(r => r.before.turns), [2, 1]);
  const score = await openScore(good);
  await Promise.all([score.close(), score.close()]);
});

test('MusicXML is engraved and read, plain or compressed', async () => {
  const xml = musicXml(60, [22, 23, 40]);
  const zip = zipSync({
    'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="music.xml"/></rootfiles></container>'),
    'music.xml': strToU8(xml),
  });
  const [plain, compressed] = await Promise.all([strToU8(xml), zip].map(file => fixPageTurns(file)));
  assert.ok(plain.before.turns > 0);
  assert.ok(plain.after.rushed < plain.before.rushed);
  assert.deepEqual(compressed.after, plain.after);
  const other = zipSync({ 'META-INF/container.xml': strToU8('<container/>'), 'score.mscx': strToU8('<museScore/>') });
  await assert.rejects(fixPageTurns(other), { code: 'unsupported' });
});

test('a short last line is read', async () => {
  const score = await openScore(strToU8(musicXml(73, [])));
  assert.equal(score.turns.length, 73);
  await score.close();
});

test('an unknown layout is refused', async () => {
  await assert.rejects(fixPageTurns(good, { layout: 'three' }), TypeError);
});

test('the browser fetches the library versions that are tested', async () => {
  const [browser, { devDependencies }] = await Promise.all([
    readFile(new URL('../src/platform/browser.js', import.meta.url), 'utf8'),
    readFile(new URL('../package.json', import.meta.url), 'utf8').then(JSON.parse),
  ]);
  for (const name of ['verovio', 'libheif-js']) {
    assert.match(browser, new RegExp(`'?${name}'?: '${devDependencies[name].slice(1)}'`), `Update the ${name} version in browser.js`);
  }
});
