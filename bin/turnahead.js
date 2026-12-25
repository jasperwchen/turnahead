#!/usr/bin/env node
import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fixPageTurns } from '../src/index.js';

const help = `Rearranges sheet music so you can turn pages during rests.

  turnahead score.pdf              writes "score - fixed.pdf"
  turnahead score.pdf -o new.pdf   writes new.pdf
  turnahead *.pdf                  fixes each file
  turnahead page1.jpg page2.jpg    joins page images into one PDF
  turnahead - < in.pdf > out.pdf   reads and writes streams

  -o, --output <file>   where to write, or - for standard output
  -l, --layout <name>   one-page, two-pages or booklet (page 1 on the right)
  -h, --help
  -v, --version
`;

function outcome({ before, after }) {
  const turns = n => n ? `${n} rushed turn${n === 1 ? '' : 's'}` : 'no rushed turns';
  if (!before.rushed) return turns(0);
  if (after.rushed < before.rushed) return `${turns(after.rushed)}, down from ${before.rushed}`;
  return `${turns(after.rushed)}, no better place found`;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return new Uint8Array(Buffer.concat(chunks));
}

function reason(error) {
  if (error.code === 'ENOENT') return 'No such file.';
  if (error.code === 'EISDIR') return 'This is a folder.';
  // In Node, the libraries for some kinds of files are installed separately.
  if (error.cause?.cause?.code === 'ERR_MODULE_NOT_FOUND') return error.cause.message;
  return error.message;
}

async function sameFile(a, b) {
  if (a === '-' || b === '-') return false;
  if (resolve(a) === resolve(b)) return true;
  const [x, y] = await Promise.all([a, b].map(path => stat(path).catch(() => null)));
  return !!x && !!y && x.ino === y.ino && x.dev === y.dev;
}

async function run(inputs, output, layout) {
  const name = inputs[0] === '-' ? 'score' : basename(inputs[0], extname(inputs[0]));
  const target = output ?? (inputs[0] === '-' ? '-' : join(dirname(inputs[0]), `${name} - fixed.pdf`));
  const say = target === '-' ? console.error : console.log;
  let current = inputs[0];
  try {
    const files = [];
    for (current of inputs) {
      if (await sameFile(current, target)) throw new Error('The output would replace this file. Choose another name.');
      files.push(current === '-' ? await readStdin() : await readFile(current));
    }
    current = inputs[0];
    const result = await fixPageTurns(files, { layout });
    if (target === '-') await new Promise((done, fail) => process.stdout.write(result.pdf, error => error ? fail(error) : done()));
    else await writeFile(target, result.pdf);
    say(`${target === '-' ? name : target}: ${outcome(result)}`);
    return true;
  } catch (error) {
    console.error(`${current}: ${reason(error)}`);
    return false;
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      layout: { type: 'string', short: 'l' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.version) {
    const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
    console.log(version);
    return true;
  }
  if (values.help || !positionals.length) {
    (values.help ? console.log : console.error)(help);
    return !!values.help;
  }
  const images = positionals.every(path => /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(path));
  const jobs = images ? [positionals] : positionals.map(path => [path]);
  if (values.output && jobs.length > 1) throw new Error('--output works with one score at a time.');
  let ok = true;
  for (const inputs of jobs) ok = await run(inputs, values.output, values.layout) && ok;
  return ok;
}

// The reader of a pipe may leave early.
process.stdout.on('error', () => process.exit(1));

try {
  process.exitCode = await main() ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
