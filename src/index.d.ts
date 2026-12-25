export type ScoreFile = Uint8Array | ArrayBuffer | Blob;

export interface Options {
  /**
   * How the score is read. Default: 'one-page'.
   * 'two-pages' shows pages 1 and 2 together. 'booklet' is printed on both sides, with page 1 on the right.
   */
  layout?: 'one-page' | 'two-pages' | 'booklet';
  /** Called before each page is read. */
  onProgress?: (page: number, pageCount: number) => void;
  /** Stops after the current page and rejects with the signal's reason. */
  signal?: AbortSignal;
  /** Browser only: address of a folder on your own server that holds pdfjs-dist, and verovio and libheif-js if you need them. Default: jsDelivr. */
  assets?: string | URL;
}

export interface Summary {
  pages: number;
  turns: number;
  /** Turns where neither hand is free for half a bar. */
  rushed: number;
}

export interface Result {
  /** The new PDF. If no turn can be improved, a copy of the PDF you passed in. */
  pdf: Uint8Array;
  before: Summary;
  after: Summary;
}

/** Rearranges a score so that pages turn during rests. Takes a PDF, a MusicXML file, or page images in order. */
export function fixPageTurns(source: ScoreFile | ScoreFile[], options?: Options): Promise<Result>;

/** Its message can be shown to people as it is. */
export class ScoreError extends Error {
  code: 'unsupported' | 'unreadable' | 'password' | 'damaged' | 'no-music';
}
