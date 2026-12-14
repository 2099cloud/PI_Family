const BORDER = 18;
const STEP = 1.26;
const WORDS = 8;

function random(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

const pattern = (() => {
  const next = random(19607);
  const values = [];
  while (values.length < WORDS * 64) {
    const x = (next() + next() - 1) * 13;
    const y = (next() + next() - 1) * 13;
    if (x * x + y * y < 196) values.push(x, y);
  }
  return values;
})();

export function luminance(rgba, width, height) {
  const pixels = new Float32Array(width * height);
  for (let i = 0, j = 0; i < pixels.length; i++, j += 4) {
    pixels[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) / 256;
  }
  return { pixels, width, height, unit: Math.max(width, height) };
}

function at({ pixels, width, height }, x, y) {
  x = Math.max(0, Math.min(width - 1.001, x));
  y = Math.max(0, Math.min(height - 1.001, y));
  const col = x | 0, row = y | 0;
  const i = row * width + col;
  const dx = x - col, dy = y - row;
  return (pixels[i] * (1 - dx) + pixels[i + 1] * dx) * (1 - dy) +
    (pixels[i + width] * (1 - dx) + pixels[i + width + 1] * dx) * dy;
}

function blur(image, repetitions = 1) {
  const { width, height } = image;
  let pixels = image.pixels;
  for (let pass = 0; pass < repetitions; pass++) {
    const horizontal = pixels.slice();
    const result = pixels.slice();
    for (let y = 0; y < height; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        horizontal[i] = (pixels[i - 1] + 2 * pixels[i] + pixels[i + 1]) / 4;
      }
    }
    for (let i = width; i < pixels.length - width; i++) {
      result[i] = (horizontal[i - width] + 2 * horizontal[i] + horizontal[i + width]) / 4;
    }
    pixels = result;
  }
  return { ...image, pixels };
}

function resize(image, scale) {
  const width = Math.round(image.width / scale), height = Math.round(image.height / scale);
  const pixels = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels[y * width + x] = at(image, x * scale, y * scale);
  }
  return { width, height, pixels };
}

function corners({ pixels, width, height }, budget) {
  const scores = new Float32Array(pixels.length);
  for (let y = BORDER; y < height - BORDER; y++) {
    for (let x = BORDER; x < width - BORDER; x++) {
      const i = y * width + x;
      let xx = 0, yy = 0, xy = 0;
      for (let dy = -2; dy <= 2; dy += 2) {
        for (let dx = -2; dx <= 2; dx += 2) {
          const j = i + dy * width + dx;
          const gx = pixels[j + 1] - pixels[j - 1];
          const gy = pixels[j + width] - pixels[j - width];
          xx += gx * gx;
          yy += gy * gy;
          xy += gx * gy;
        }
      }
      scores[i] = (xx * yy - xy * xy) / (xx + yy + 1);
    }
  }
  const cols = Math.min(9, Math.max(3, Math.ceil(width / 64)));
  const rows = Math.min(9, Math.max(3, Math.ceil(height / 64)));
  const cells = Array.from({ length: cols * rows }, () => []);
  for (let y = BORDER + 2; y < height - BORDER - 2; y++) {
    for (let x = BORDER + 2; x < width - BORDER - 2; x++) {
      const i = y * width + x, score = scores[i];
      if (score < 230) continue;
      let maximum = true;
      for (let dy = -2; dy <= 2 && maximum; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const offset = dy * width + dx;
          if (scores[i + offset] > score || (scores[i + offset] === score && offset < 0)) {
            maximum = false;
            break;
          }
        }
      }
      if (maximum) cells[Math.floor(y * rows / height) * cols + Math.floor(x * cols / width)].push({ x, y, score });
    }
  }
  const quota = Math.max(4, Math.ceil(budget / cells.length));
  return cells.flatMap(points => points.sort((a, b) => b.score - a.score).slice(0, quota));
}

function descriptor(image, x, y) {
  let mx = 0, my = 0;
  for (let dy = -12; dy <= 12; dy += 2) {
    for (let dx = -12; dx <= 12; dx += 2) {
      if (dx * dx + dy * dy > 144) continue;
      const value = image.pixels[(y + dy) * image.width + x + dx];
      mx += dx * value;
      my += dy * value;
    }
  }
  const angle = Math.atan2(my, mx), c = Math.cos(angle), s = Math.sin(angle);
  const bits = new Uint32Array(WORDS);
  for (let bit = 0; bit < WORDS * 32; bit++) {
    const offset = bit * 4;
    const ax = pattern[offset], ay = pattern[offset + 1];
    const bx = pattern[offset + 2], by = pattern[offset + 3];
    if (at(image, x + ax * c - ay * s, y + ax * s + ay * c) <
        at(image, x + bx * c - by * s, y + bx * s + by * c)) bits[bit >> 5] |= 1 << (bit & 31);
  }
  return bits;
}

function features(image, reference) {
  const result = [], base = blur(image);
  for (let level = 0; level < (reference ? 7 : 5); level++) {
    const scale = STEP ** level;
    if (Math.min(base.width, base.height) / scale < 72) break;
    const scaled = level ? blur(resize(base, scale)) : base;
    for (const { x, y } of corners(scaled, reference ? 215 : 275)) {
      result.push({ x: x * scale / image.unit, y: y * scale / image.unit, bits: descriptor(scaled, x, y) });
    }
  }
  return result;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function hamming(a, b) {
  let sum = 0;
  for (let i = 0; i < WORDS; i++) {
    let v = a[i] ^ b[i];
    v -= (v >>> 1) & 0x55555555;
    v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
    sum += Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }
  return sum;
}

function correspondences(reference, scene) {
  const candidates = [], distances = new Uint16Array(reference.length);
  for (const b of scene) {
    let best = 95, nearest = -1;
    for (let i = 0; i < reference.length; i++) {
      const d = hamming(reference[i].bits, b.bits);
      distances[i] = d;
      if (d < best) {
        nearest = i;
        best = d;
      }
    }
    if (nearest < 0) continue;
    const a = reference[nearest];
    let second = 256;
    for (let i = 0; i < reference.length; i++) {
      if (distances[i] < second && distance(a, reference[i]) > 0.024) second = distances[i];
    }
    if (best < 0.8 * second) candidates.push({ a, b, best });
  }
  const matches = [];
  for (const match of candidates.sort((a, b) => a.best - b.best)) {
    if (matches.some(other => distance(match.a, other.a) < 0.012 || distance(match.b, other.b) < 0.009)) continue;
    matches.push(match);
    if (matches.length === 160) break;
  }
  return matches;
}

// Solve the eight homography parameters using normalized image coordinates.
function solve(matches) {
  const matrix = Array.from({ length: 8 }, () => new Float64Array(9));
  for (const { a, b } of matches) {
    const { x, y } = a, { x: u, y: v } = b;
    for (const row of [[x, y, 1, 0, 0, 0, -x*u, -y*u, u], [0, 0, 0, x, y, 1, -x*v, -y*v, v]]) {
      for (let i = 0; i < 8; i++) {
        for (let j = i; j < 9; j++) matrix[i][j] += row[i] * row[j];
      }
    }
  }
  for (let i = 1; i < 8; i++) {
    for (let j = 0; j < i; j++) matrix[i][j] = matrix[j][i];
  }
  for (let i = 0; i < 8; i++) {
    let pivot = i;
    for (let j = i + 1; j < 8; j++) {
      if (Math.abs(matrix[j][i]) > Math.abs(matrix[pivot][i])) pivot = j;
    }
    if (Math.abs(matrix[pivot][i]) < 1e-10) return null;
    [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
    const divisor = matrix[i][i];
    for (let j = i; j < 9; j++) matrix[i][j] /= divisor;
    for (let row = 0; row < 8; row++) {
      if (row === i) continue;
      const weight = matrix[row][i];
      for (let col = i; col < 9; col++) matrix[row][col] -= weight * matrix[i][col];
    }
  }
  return matrix.map(row => row[8]);
}

function project(h, x, y) {
  const w = 1 + h[6]*x + h[7]*y;
  return { x: (h[0]*x + h[1]*y + h[2]) / w, y: (h[3]*x + h[4]*y + h[5]) / w };
}

function consensus(matches, frame) {
  const next = random(8309);
  const tolerance = Math.max(4 / frame.unit, 0.006);
  let best = [];
  const inliers = model => matches.filter(({ a, b }) => distance(project(model, a.x, a.y), b) < tolerance);
  for (let attempt = 0; attempt < 560; attempt++) {
    const pool = Math.min(matches.length, 15 + Math.floor(attempt / 3));
    const indices = new Set();
    while (indices.size < 4) indices.add(Math.floor(next() * pool));
    const candidate = solve([...indices].map(index => matches[index]));
    if (!candidate) continue;
    const support = inliers(candidate);
    if (support.length > best.length) best = support;
    if (attempt > 85 && best.length > matches.length * 0.62) break;
  }
  if (best.length < 11 || best.length < matches.length * 0.22) return null;
  const initial = solve(best);
  if (!initial) return null;
  best = inliers(initial);
  const model = best.length >= 11 ? solve(best) : null;
  return model ? { model, best } : null;
}

function sourceCorners(image) {
  const w = image.width / image.unit, h = image.height / image.unit;
  return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
}

function outline(model, image, frame, support) {
  const originals = sourceCorners(image);
  if (originals.some(({ x, y }) => 1 + model[6]*x + model[7]*y < 0.2)) return null;
  const points = originals.map(({ x, y }) => project(model, x, y));
  const w = frame.width / frame.unit, h = frame.height / frame.unit;
  if (points.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y) ||
      x < -0.035 || x > w + 0.035 || y < -0.035 || y > h + 0.035)) return null;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i], b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    if (distance(a, b) < 0.125 || (b.x-a.x)*(c.y-b.y) - (b.y-a.y)*(c.x-b.x) <= 0.009) return null;
    area += a.x*b.y - b.x*a.y;
  }
  if (area / 2 < 0.035 * w * h) return null;
  const xs = support.map(({ a }) => a.x / originals[2].x);
  const ys = support.map(({ a }) => a.y / originals[2].y);
  if (Math.max(...xs) - Math.min(...xs) < 0.37 || Math.max(...ys) - Math.min(...ys) < 0.37) return null;
  const bins = new Set(xs.map((x, i) => Math.floor(x * 4) + 4 * Math.floor(ys[i] * 4)));
  return bins.size >= 5 ? points : null;
}

function correlation(samples) {
  const n = samples.length;
  let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
  for (const [x, y] of samples) {
    a += x; b += y; aa += x*x; bb += y*y; ab += x*y;
  }
  const da = Math.max(0, aa - a*a/n), db = Math.max(0, bb - b*b/n);
  return { texture: Math.sqrt(da/n), frameTexture: Math.sqrt(db/n), score: (ab-a*b/n)/Math.sqrt(da*db+1) };
}

function refine(image, frame, model, points) {
  const originals = sourceCorners(image);
  const samples = [];
  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 32; col++) {
      const x = image.width * (0.045 + (col + 0.5) * 0.91 / 32);
      const y = image.height * (0.045 + (row + 0.5) * 0.91 / 32);
      samples.push([x / image.unit, y / image.unit, at(image, x, y)]);
    }
  }
  function score(projection) {
    return correlation(samples.map(([x, y, intensity]) => {
      const p = project(projection, x, y);
      return [intensity, at(frame, p.x * frame.unit, p.y * frame.unit)];
    })).score;
  }
  let best = model, agreement = score(model);
  if (agreement > 0.986 || agreement < 0.62) return best;
  const positions = points.map(point => ({ ...point }));
  for (const step of [0.015, 0.010, 0.006, 0.003, 0.0015, 0.0015]) {
    for (const point of positions) {
      for (const axis of ['x', 'y']) {
        const initial = point[axis];
        let coordinate = initial;
        for (const delta of [-step, step]) {
          point[axis] = initial + delta;
          const candidate = solve(originals.map((a, i) => ({ a, b: positions[i] })));
          if (!candidate) continue;
          const current = score(candidate);
          if (current > agreement) {
            best = candidate;
            agreement = current;
            coordinate = point[axis];
          }
        }
        point[axis] = coordinate;
      }
    }
  }
  return best;
}

// Compare aligned content across the image after feature geometry agrees.
function verify(image, frame, model) {
  const size = 72;
  const tiles = Array.from({ length: 64 }, () => []);
  let visible = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const x = image.width * (0.018 + 0.964 * (col + 0.5) / size);
      const y = image.height * (0.018 + 0.964 * (row + 0.5) / size);
      const p = project(model, x / image.unit, y / image.unit);
      const u = p.x * frame.unit, v = p.y * frame.unit;
      if (u < 1 || u >= frame.width - 1 || v < 1 || v >= frame.height - 1) continue;
      tiles[Math.floor(row / 9) * 8 + Math.floor(col / 9)].push([at(image, x, y), at(frame, u, v)]);
      visible++;
    }
  }
  if (visible < size * size * 0.96) return null;
  const global = correlation(tiles.flat()).score;
  const local = tiles.filter(tile => tile.length > 60).map(correlation);
  const scores = local.filter(tile => tile.texture >= 10).map(tile => tile.score).sort((a, b) => a - b);
  const newTexture = local.filter(tile => tile.texture < 10 && tile.frameTexture > 28).length;
  const conflicts = scores.filter(score => score < 0.44).length;
  if (scores.length < 10 || global < 0.83 || scores[Math.floor(scores.length * 0.12)] < 0.58 ||
      conflicts > Math.max(1, Math.floor(scores.length * 0.05)) || newTexture > 2) return null;
  return 0.55 * global + 0.45 * scores[Math.floor(scores.length / 2)];
}

export function prepareReference(image) {
  const points = features(image, true);
  if (points.length < 24) return null;
  const detail = blur(image, 2);
  return { image: detail, soft: blur(detail, 4), points };
}

export function recognize(frame, references) {
  if (!references.length) return null;
  const scene = features(frame, false);
  if (scene.length < 11) return null;
  const softened = blur(frame);
  const results = [];
  for (const ref of references) {
    const pairs = correspondences(ref.points, scene);
    if (pairs.length < 11) continue;
    const fit = consensus(pairs, frame);
    if (!fit) continue;
    const points = outline(fit.model, ref.image, frame, fit.best);
    if (!points) continue;
    const scale = frame.unit * (distance(points[0], points[1]) + distance(points[3], points[2])) / (2 * ref.image.width);
    const comparison = scale < 0.52 ? ref.soft : ref.image;
    const model = refine(comparison, softened, fit.model, points);
    const polygon = outline(model, ref.image, frame, fit.best);
    if (!polygon) continue;
    const score = verify(comparison, softened, model);
    if (score !== null) results.push({ id: ref.id, points: polygon, score });
  }
  results.sort((a, b) => b.score - a.score);
  if (results.length > 1 && results[0].score - results[1].score < 0.045) return null;
  return results[0] ?? null;
}
