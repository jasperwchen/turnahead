import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scorePdf } from './support/score-pdf.js';

const bin = new URL('../bin/turnahead.js', import.meta.url).pathname;

function run(args, { cwd, input } = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [bin, ...args], { cwd });
    const out = [], err = [];
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => err.push(chunk));
    child.on('close', code => resolve({ code, out: Buffer.concat(out), err: String(Buffer.concat(err)) }));
    child.stdin.end(input);
  });
}

test('the command line', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'turnahead-'));
  t.after(() => rm(cwd, { recursive: true }));
  const good = await scorePdf(2);
  await writeFile(join(cwd, 'good.pdf'), good);
  await writeFile(join(cwd, 'bad.pdf'), 'nothing');

  const [one, piped, many, missing, folder, same, help, none, unknown] = await Promise.all([
    run(['good.pdf', '-o', 'one.pdf'], { cwd }),
    run(['-'], { cwd, input: good }),
    run(['bad.pdf', 'good.pdf'], { cwd }),
    run(['missing.pdf'], { cwd }),
    run(['.'], { cwd }),
    run(['good.pdf', '-o', './good.pdf'], { cwd }),
    run(['--help']),
    run([]),
    run(['--wrong']),
  ]);
  assert.deepEqual([one.code, String(one.out)], [0, 'one.pdf: no rushed turns, down from 1\n']);
  assert.equal(String((await readFile(join(cwd, 'one.pdf'))).subarray(0, 5)), '%PDF-');
  assert.deepEqual([piped.code, String(piped.out.subarray(0, 5)), piped.err], [0, '%PDF-', 'score: no rushed turns, down from 1\n']);
  assert.deepEqual([many.code, many.err], [1, "bad.pdf: This kind of file can't be opened. Save the score as a PDF and open that.\n"]);
  assert.ok((await readdir(cwd)).includes('good - fixed.pdf'));
  assert.deepEqual([missing.code, missing.err], [1, 'missing.pdf: No such file.\n']);
  assert.deepEqual([folder.code, folder.err], [1, '.: This is a folder.\n']);
  assert.equal(same.code, 1);
  assert.ok((await readFile(join(cwd, 'good.pdf'))).equals(good), 'the input is never replaced');
  assert.deepEqual([help.code, none.code, unknown.code], [0, 1, 1]);
});
