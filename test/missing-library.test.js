import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { musicXml } from './support/musicxml.js';

registerHooks({
  resolve(name, context, next) {
    if (name.startsWith('verovio')) throw Object.assign(new Error('Not found'), { code: 'ERR_MODULE_NOT_FOUND' });
    return next(name, context);
  },
});

test('a missing library does not make a file damaged', async () => {
  const { fixPageTurns } = await import('../src/index.js');
  await assert.rejects(fixPageTurns(new TextEncoder().encode(musicXml(8, []))), error => {
    assert.equal(error.code, 'unsupported');
    assert.match(error.cause.message, /npm install verovio/);
    return true;
  });
});
