export const stops = new Map([
  ['1', '聽～共鳴'],
  ['2', '訊號差'],
  ['3', '觀景窗'],
  ['4', '低頻率'],
  ['5', '小語奏'],
  ['6', '潮'],
  ['7', '小人類使用說明'],
]);

const visitPrefix = 'pi-family:visit-time:';

export function normalizeTrail(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > stops.size ||
      input.some(stop => !stops.has(stop)) || new Set(input).size !== input.length) return null;
  return input;
}

export function visitTrail(storage) {
  return [...stops.keys()]
    .map(stop => ({ stop, time: Number(storage.getItem(visitPrefix + stop)) }))
    .filter(({ time }) => Number.isSafeInteger(time) && time > 0)
    .sort((a, b) => a.time - b.time)
    .map(({ stop }) => stop);
}

export function recordVisit(storage, stop) {
  if (!stops.has(stop) || Number(storage.getItem(visitPrefix + stop)) > 0) return;
  const lastTime = Math.max(0, ...visitTrail(storage).map(id => Number(storage.getItem(visitPrefix + id))));
  storage.setItem(visitPrefix + stop, String(Math.max(Date.now(), lastTime + 1)));
}

function familyRange(trail, catalog) {
  if (!normalizeTrail(trail)) return null;
  const range = catalog?.ranges?.[trail.length];
  if (!Array.isArray(range) || range.length !== 2) return null;
  const [min, max] = range;
  return Number.isSafeInteger(min) && Number.isSafeInteger(max) && min > 0 && max >= min ? range : null;
}

export function isFamilyAllowed(trail, catalog, id) {
  const range = familyRange(trail, catalog);
  return Boolean(range && Number.isSafeInteger(id) && id >= range[0] && id <= range[1]);
}

export function resolveFamily(trail, catalog, savedId) {
  const range = familyRange(trail, catalog);
  if (!range) return null;
  const [min, max] = range;
  const id = isFamilyAllowed(trail, catalog, savedId)
    ? savedId : min + Math.floor(Math.random() * (max - min + 1));
  return { id, image: catalog.images?.[id] ?? null };
}

export async function sha256(value) {
  const binary = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(binary), byte => byte.toString(16).padStart(2, '0')).join('');
}
