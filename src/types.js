/**
 * All positions are pixels in the straightened page image.
 *
 * @typedef {{data: Uint8ClampedArray, width: number, height: number}} GrayImage
 *
 * @typedef {Object} System one line of music
 * @property {number} page index of the source page
 * @property {number} top crop bounds, including slurs, text and ledger notes that belong to the line
 * @property {number} bottom
 * @property {number} left where the staff lines start
 * @property {number} right where the staff lines end
 * @property {number} space distance between two staff lines
 * @property {number} headerEnd where the clef, key and time signature end
 * @property {{top: number, bottom: number}[]} staves
 * @property {{x0: number, x1: number}[]} bars
 * @property {{x: number, held: boolean}[][]} notes per staff, sorted by x; held means an open notehead
 * @property {boolean[][]} blank per staff, per bar: nothing is drawn there, not even a rest, so that hand is playing on another staff
 * @property {number[]} hands indexes of the staves played by the person who turns the page
 * @property {boolean} ending the line ends with a final barline
 * @property {true} [whole] not a line: a page kept exactly as it is
 * @property {boolean} [music] a whole page with music that could not be read
 *
 * @typedef {{kind: 'clean'|'scan', tilt: number, width: number, height: number, systems: System[], partial?: true}} PageReading
 * partial means that the page has music that was not understood, so systems is empty.
 * tilt is in degrees, clockwise positive. Rotating the input by -tilt about its center gives the straightened image.
 *
 * @typedef {{system: number, bar: number, x: number|null, free: number}} Turn
 * A place to turn, right after a bar. x is null at the end of a line. free is in bars.
 *
 * @typedef {{system: number, fromX: number|null, toX: number|null, cue: boolean}} Line
 * fromX and toX are null when the line is not cut. A cue line repeats the next page's first line.
 *
 * @typedef {{lines: Line[], end: number, free: number, turn: null|{free: number, rushed: boolean}}} Page
 * The page ends after turns[end], where a hand is free for that many bars. turn is null when no page is turned there.
 *
 * @typedef {{key: string, system: number, page: number, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, scale: number, cue: boolean}} Piece
 * Copies the source rectangle to dx, dy on the output page at the given scale.
 *
 * @typedef {{turn: Page['turn'], pieces: Piece[]}} PageLayout
 */
export {};
