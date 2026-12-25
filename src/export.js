import { zipSync } from 'fflate';

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const pdfBlob = async (score, layouts) => new Blob([await score.write(layouts)], { type: 'application/pdf' });

export async function savePdf(score, layouts, name) {
  download(await pdfBlob(score, layouts), `${name}.pdf`);
}

// One PNG, or a ZIP file with one for each page.
export async function saveImages(score, layouts, name, onProgress) {
  const files = {}, digits = String(layouts.length).length;
  for await (const canvas of score.pictures(layouts, 2400)) {
    const page = Object.keys(files).length + 1;
    onProgress(page, layouts.length);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('The page could not be saved as an image');
    if (layouts.length === 1) return download(blob, `${name}.png`);
    files[`${name} ${String(page).padStart(digits, '0')}.png`] = new Uint8Array(await blob.arrayBuffer());
  }
  download(new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' }), `${name}.zip`);
}

let frame;
export async function print(score, layouts) {
  const url = URL.createObjectURL(await pdfBlob(score, layouts));
  if (frame) {
    URL.revokeObjectURL(frame.src);
    frame.remove();
  }
  frame = Object.assign(document.createElement('iframe'), { className: 'print', src: url, title: 'Print' });
  await new Promise(resolve => {
    frame.onload = resolve;
    document.body.append(frame);
  });
  frame.contentWindow.focus();
  frame.contentWindow.print();
}

const asFile = (blob, name) => new File([blob], `${name}.pdf`, { type: 'application/pdf' });

// Phones and tablets send files to other apps, and print, from their share menu.
export const canShare = matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [asFile(new Blob(), 'score')] });
export const canPrint = !canShare && navigator.pdfViewerEnabled !== false;

export async function share(score, layouts, name) {
  try {
    await navigator.share({ files: [asFile(await pdfBlob(score, layouts), name)] });
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  }
}
