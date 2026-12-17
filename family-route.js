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

export function resolveFamily(trail, catalog, savedId, keepSubmittedId = false) {
  if (!normalizeTrail(trail)) return null;
  const ids = catalog?.byVisitCount?.[trail.length];
  const validIds = Array.isArray(ids)
    ? [...new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0))]
    : [];
  const hasSubmittedId = keepSubmittedId && Number.isSafeInteger(savedId) && savedId > 0;
  if (!hasSubmittedId && !validIds.length) return null;

  const id = hasSubmittedId || validIds.includes(savedId)
    ? savedId
    : validIds[Math.floor(Math.random() * validIds.length)];
  return { id, image: familyImagePath(catalog, id) };
}

export function familyImagePath(catalog, id) {
  const extension = /^(webp|png|jpe?g)$/i.test(catalog?.imageExtension)
    ? catalog.imageExtension.toLowerCase()
    : 'webp';
  return './media/families/' + id + '.' + extension;
}

export async function sha256(value) {
  const binary = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(binary), byte => byte.toString(16).padStart(2, '0')).join('');
}
