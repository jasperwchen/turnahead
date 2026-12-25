import { openScore } from './score.js';

export { ScoreError } from './errors.js';

function summary({ pages, turns, rushed }) {
  return { pages, turns, rushed };
}

export async function fixPageTurns(source, { layout, onProgress, signal, assets } = {}) {
  const score = await openScore(source, { onProgress, signal, assets });
  try {
    const { before, after } = score.plan(layout);
    return { pdf: await score.write(after.layouts), before: summary(before), after: summary(after) };
  } finally {
    await score.close();
  }
}
