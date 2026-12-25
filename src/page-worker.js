import { readPixels } from './read-pixels.js';

self.onmessage = ({ data }) => {
  try {
    const result = readPixels(data);
    self.postMessage(result, result.rgba ? [result.rgba.buffer] : []);
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
