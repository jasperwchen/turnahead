import test from 'node:test';
import assert from 'node:assert/strict';
import { nameFromUrl, savedName, summarize, turnLabel, webAddress } from '../src/app-text.js';

const plan = (was, now, turns = 4) => {
  const before = { turns, rushed: was };
  return { before, after: now === undefined ? before : { turns, rushed: now } };
};

test('the summary says what changed', () => {
  const cases = [
    [plan(3, 0), 'after', 'No rushed turns, down from 3'],
    [plan(3, 1), 'after', '1 rushed turn, down from 3'],
    [plan(3, 1), 'before', '3 rushed turns'],
    [plan(2), 'after', '2 rushed turns, and no better place to turn'],
    [plan(2, 2), 'after', '2 rushed turns, with more time to turn'],
    [plan(0), 'after', 'No rushed turns to fix'],
    [plan(0), 'before', 'No rushed turns'],
    [plan(0, 1), 'after', '1 rushed turn, up from 0'],
    [{ ...plan(2, 2), edited: true }, 'after', '2 rushed turns'],
    [plan(0, undefined, 0), 'after', 'No page turns'],
  ];
  for (const [input, view, text] of cases) assert.equal(summarize(input, view), text);
  assert.match(summarize(plan(1), 'after', [6]), /\. Page 7 couldn't be read and is kept as it was$/);
  assert.match(summarize(plan(1), 'after', [6, 8]), /\. Pages 7 and 9 couldn't be read and are kept as they were$/);
  assert.match(summarize(plan(1), 'after', [1, 2, 3, 4, 5]), /\. 5 pages couldn't be read/);
});

test('turn labels', () => {
  const label = (free, rushed = false) => turnLabel({ free, rushed }, 0.25);
  assert.deepEqual([label(0, true), label(0.3, true), label(0.5), label(1.1), label(2.6)],
    ['no time', 'a moment free', 'half a bar free', '1 bar free', '2½ bars free']);
});

test('file names', () => {
  assert.equal(savedName('Mazurca, op. 1, no. 2.pdf'), 'Mazurca, op. 1, no. 2 - fixed');
  assert.equal(savedName('a/b\\c:d*?"<>|\n.PDF'), 'a b c d - fixed');
  assert.equal(savedName('.pdf'), 'Score - fixed');
  assert.equal(savedName('Waltz no. 2.musicxml'), 'Waltz no. 2 - fixed');
  assert.ok(savedName('🎹'.repeat(400)).length < 255);
  assert.equal(nameFromUrl(new URL('https://a.test/x/My%20score.pdf?y=1')), 'My score.pdf');
  assert.equal(nameFromUrl(new URL('https://a.test/%E0%A4%A')), '%E0%A4%A');
  assert.equal(nameFromUrl(new URL('https://a.test/')), 'Score');
});

test('only web addresses are opened from a link', () => {
  const open = text => webAddress(text, 'https://a.test/app/')?.href;
  assert.equal(open('x/my score.pdf'), 'https://a.test/app/x/my%20score.pdf');
  assert.equal(open('http://b.test/y.pdf'), 'http://b.test/y.pdf');
  for (const text of ['http://', 'javascript:alert(1)', 'data:text/plain,x', 'file:///etc/hosts']) assert.equal(open(text), undefined);
});
