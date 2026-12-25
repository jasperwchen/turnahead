import { importModules } from '#platform';
import { ScoreError } from './errors.js';

// Loads and starts a library that only some files need. Without it, those files can't be opened.
export async function startModule(name, assets) {
  try {
    const [{ default: create }, rest] = await importModules(name, assets);
    return [await create(), rest];
  } catch (cause) {
    throw new ScoreError('unsupported', cause);
  }
}
