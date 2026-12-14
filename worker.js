import { luminance, prepareReference, recognize } from './matcher.js';

const targets = new Map();
self.onmessage = ({ data }) => {
  const { action, key, id, width, height, pixels } = data;
  try {
    if (action === 'remove') {
      targets.delete(id);
      return;
    }
    const image = luminance(new Uint8ClampedArray(pixels), width, height);
    if (action === 'add') {
      const target = prepareReference(image);
      if (target) targets.set(id, { ...target, id });
      self.postMessage({ key, value: Boolean(target) });
    } else self.postMessage({ key, value: recognize(image, [...targets.values()]) });
  } catch {
    self.postMessage({ key, error: true });
  }
};
