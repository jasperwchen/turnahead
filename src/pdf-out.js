import {
  PDFDocument, PDFName, PDFNumber, clip, endPath, popGraphicsState,
  pushGraphicsState, rectangle, rgb,
} from 'pdf-lib';

// Pages of each source PDF by their index in the score. Images and unreadable files have none.
async function sourcePages(documents) {
  const pages = [];
  for (const { bytes, first } of documents) {
    try {
      const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
      pdf.getPages().forEach((page, index) => { pages[first + index] = { pdf, page, index }; });
    } catch {
      // Locked and slightly broken files still have the browser's rendering.
    }
  }
  return pages;
}

function pageSize(page) {
  if (!page) return null;

  try {
    const media = page.getMediaBox();
    const crop = page.getCropBox();
    const width = Math.min(media.x + media.width, crop.x + crop.width) - Math.max(media.x, crop.x);
    const height = Math.min(media.y + media.height, crop.y + crop.height) - Math.max(media.y, crop.y);
    const box = width > 0 && height > 0 ? { width, height } : media;
    const unit = page.node.lookupMaybe(PDFName.of('UserUnit'), PDFNumber)?.asNumber() || 1;
    return page.getRotation().angle % 180
      ? { width: box.height * unit, height: box.width * unit }
      : { width: box.width * unit, height: box.height * unit };
  } catch {
    return null;
  }
}

function vectorBox(page, reading) {
  if (!page || reading.kind !== 'clean' && !reading.whole || page.getRotation().angle % 360) return null;
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  return ['x', 'y', 'width', 'height'].every(key => media[key] === crop[key]) ? media : null;
}

// Copy a document's pages together so they keep sharing fonts and images.
async function copyPages(output, pdf, indexes) {
  try {
    return await output.copyPages(pdf, indexes);
  } catch {
    return Promise.all(indexes.map(index => output.copyPages(pdf, [index]).then(([page]) => page, () => null)));
  }
}

// One form for each source page. Its lines are clipped out of it, so the file stays small.
async function embedVectors(output, pages, readings, used) {
  const forms = new Map(), byDocument = new Map();
  for (const index of used) {
    const source = pages[index];
    try {
      const box = vectorBox(source?.page, readings[index]);
      if (!box) continue;
      if (!byDocument.has(source.pdf)) byDocument.set(source.pdf, []);
      byDocument.get(source.pdf).push({ index, box, page: source.index });
    } catch {
      // A page without a usable size is drawn as an image.
    }
  }
  for (const [pdf, list] of byDocument) {
    const copies = await copyPages(output, pdf, list.map(({ page }) => page));
    for (const [i, { index, box: { x, y, width, height } }] of list.entries()) {
      try {
        const form = await output.embedPage(copies[i], { left: x, bottom: y, right: x + width, top: y + height });
        await form.embed();
        forms.set(index, form);
      } catch {
        // pdf.js can draw content that pdf-lib cannot embed.
      }
    }
  }
  return forms;
}

export async function writePdf({ documents, readings, layouts, pageWidth, pageHeight, raster, sizeInPoints }) {
  const pages = await sourcePages(documents);
  const first = pages[readings.findIndex(r => r && !r.whole)]?.page;
  const { width, height } = sizeInPoints ?? pageSize(first) ?? { width: pageWidth, height: pageHeight };
  const xScale = width / pageWidth;
  const yScale = height / pageHeight;
  const used = new Set(layouts.flatMap(({ pieces }) => pieces.map(piece => piece.page)));

  const output = await PDFDocument.create();
  try {
    output.setTitle(pages.find(Boolean).pdf.getTitle());
  } catch {
    // Many files have no title.
  }
  const forms = await embedVectors(output, pages, readings, used);
  const images = new Map();
  for (const index of used) {
    if (forms.has(index)) continue;
    const image = await raster(index);
    if (!image) continue;
    const embedded = await (image.type === 'jpg' ? output.embedJpg(image.bytes) : output.embedPng(image.bytes));
    await embedded.embed();
    images.set(index, embedded);
  }

  for (const { pieces } of layouts) {
    const page = output.addPage([width, height]);
    for (const piece of pieces) {
      const reading = readings[piece.page];
      const unitX = piece.scale * xScale;
      const unitY = piece.scale * yScale;
      const rect = {
        x: piece.dx * xScale,
        y: height - piece.dy * yScale - piece.sh * unitY,
        width: piece.sw * unitX,
        height: piece.sh * unitY,
      };
      const whole = {
        x: rect.x - piece.sx * unitX,
        y: rect.y + rect.height + (piece.sy - reading.height) * unitY,
        width: reading.width * unitX,
        height: reading.height * unitY,
      };
      page.pushOperators(pushGraphicsState(), rectangle(rect.x, rect.y, rect.width, rect.height), clip(), endPath());
      if (forms.has(piece.page)) page.drawPage(forms.get(piece.page), whole);
      else if (images.has(piece.page)) page.drawImage(images.get(piece.page), whole);
      page.pushOperators(popGraphicsState());

      if (piece.cue) page.drawRectangle({ ...rect, color: rgb(1, 1, 1), opacity: 0.55, borderWidth: 0 });
    }
  }
  return output.save();
}
