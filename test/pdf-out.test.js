import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, degrees, rgb } from 'pdf-lib';
import { writePdf } from '../src/pdf-out.js';

const portrait = {
  bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAAECAAAAABuRtrbAAAAD0lEQVR4nGP4//8/AxIGAF+wC/UTx1NCAAAAAElFTkSuQmCC', 'base64'),
  type: 'png', width: 3, height: 4,
};
const landscape = {
  bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAAAAACRn/EaAAAADklEQVR4nGP4DwQMcAIAWbUL9bVeYTAAAAAASUVORK5CYII=', 'base64'),
  type: 'png', width: 4, height: 3,
};

function reading(kind = 'clean', width = 600, height = 800) {
  return { kind, width, height, tilt: 0, systems: [{}] };
}

function piece(page, overrides) {
  return { key: String(page), page, sx: 20, sy: 40, sw: 200, sh: 100, dx: 60, dy: 80, scale: 0.5, cue: false, ...overrides };
}

const layout = (...pieces) => ({ turn: null, pieces });

function addPage(pdf, size = [300, 400]) {
  const page = pdf.addPage(size);
  page.drawRectangle({ x: 20, y: 35, width: 155, height: 260, color: rgb(0, 0, 0) });
  return page;
}

function xObjects(pdf, subtype) {
  return pdf.context.enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter(object => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of(subtype));
}

function contents(page) {
  return page.node.Contents().asArray().map(ref => {
    const stream = page.doc.context.lookup(ref, PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString();
  }).join('');
}

test('clean pages stay vector, are stored once, and the first music page sets the output size', async () => {
  const pdf = await PDFDocument.create();
  addPage(pdf, [500, 600]);
  const music = addPage(pdf);
  music.setMediaBox(10, 20, 300, 400);
  music.setRotation(degrees(0));
  const bytes = await writePdf({
    documents: [{ bytes: await pdf.save(), first: 0 }],
    readings: [null, reading()],
    layouts: [layout(piece(1)), layout(piece(1, { sx: 60, cue: true }))],
    pageWidth: 600,
    pageHeight: 800,
    raster: () => assert.fail('Clean pages should stay vector'),
  });
  const output = await PDFDocument.load(bytes);
  assert.equal(output.getPageCount(), 2);
  for (const page of output.getPages()) assert.deepEqual(page.getSize(), { width: 300, height: 400 });

  const forms = xObjects(output, 'Form');
  assert.deepEqual(forms.map(form => form.dict.lookup(PDFName.of('BBox')).toString()), ['[ 10 20 310 420 ]']);
  assert.equal(xObjects(output, 'Image').length, 0);
  assert.match(contents(output.getPage(0)), /30 335 50 25 re\nW\nn/);
  assert.match(contents(output.getPage(1)), /\/GS-\d+ gs/);
  const states = output.getPage(1).node.Resources().lookup(PDFName.of('ExtGState'));
  assert.equal(states.entries()[0][1].lookup(PDFName.of('ca')).asNumber(), 0.55);
});

test('rotated, scan and cropped pages rasterize once each, with clipping on every draw', async () => {
  const pdf = await PDFDocument.create();
  addPage(pdf).setRotation(degrees(90));
  addPage(pdf);
  addPage(pdf).setCropBox(10, 15, 270, 360);
  const calls = [];

  const output = await PDFDocument.load(await writePdf({
    documents: [{ bytes: await pdf.save(), first: 0 }],
    readings: [reading('clean', 800, 600), reading('scan'), reading()],
    layouts: [
      layout(piece(0), piece(1), piece(2)),
      layout(piece(0, { dx: 40 }), piece(1, { dy: 165, cue: true })),
    ],
    pageWidth: 800,
    pageHeight: 600,
    raster: async index => {
      calls.push(index);
      return index === 0 ? landscape : portrait;
    },
  }));

  assert.deepEqual(calls, [0, 1, 2]);
  assert.deepEqual(output.getPage(0).getSize(), { width: 400, height: 300 });
  assert.equal(xObjects(output, 'Form').length, 0);
  const images = xObjects(output, 'Image');
  assert.equal(images.length, 3);
  const [first, second] = output.getPages().map(page => page.node.Resources().lookup(PDFName.of('XObject')));
  assert.equal(new Set(first.values()).size, 3);
  assert.ok(second.values().every(ref => first.values().includes(ref)));
  assert.match(contents(output.getPage(0)), /30 235 50 25 re\nW\nn/);
  assert.equal(contents(output.getPage(0)).match(/^W$/gm).length, 3);
  assert.equal(contents(output.getPage(1)).match(/^W$/gm).length, 2);
});

test('an unreadable source uses the browser page size and raster', async () => {
  const output = await PDFDocument.load(await writePdf({
    documents: [{ bytes: new Uint8Array([0, 1, 2, 3]), first: 0 }],
    readings: [reading()],
    layouts: [layout(piece(0))],
    pageWidth: 600,
    pageHeight: 800,
    sizeInPoints: { width: 612, height: 792 },
    raster: async index => {
      assert.equal(index, 0);
      return portrait;
    },
  }));
  assert.deepEqual(output.getPage(0).getSize(), { width: 612, height: 792 });
  assert.equal(xObjects(output, 'Form').length, 0);
  assert.match(contents(output.getPage(0)), /^W$/m);
});
