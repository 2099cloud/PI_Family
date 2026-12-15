import { recordVisit, visitTrail } from './family-route.js';

const el = Object.fromEntries([...document.querySelectorAll('[id]')].map(node => [node.id, node]));
const worker = new Worker('./worker.js', { type: 'module' });
const waiting = new Map();
const targets = new Map();
const sample = document.createElement('canvas');
const capture = sample.getContext('2d', { alpha: false, willReadFrequently: true });
const outline = el.overlay.getContext('2d');
const stampPrefix = 'pi-family:visited:';
const completed = new Set();
const available = new Set();
const fallbackTargets = new Set();
let stream, timer, current, candidate;
let promptTarget, dismissedTarget, missedFrames = 0;
const cameraStatus = '將整張展區圖片放入畫面，並稍微停留。';
let session = 0, key = 0, lastFrame = -1;
let ready = false, workerFailed = false;
let mode = 'idle';

worker.onmessage = ({ data }) => {
  const task = waiting.get(data.key);
  if (!task) return;
  waiting.delete(data.key);
  if (data.error) task.reject(new Error('Image processing failed'));
  else task.resolve(data.value);
};
worker.onerror = () => {
  workerFailed = true;
  for (const task of waiting.values()) task.reject(new Error('Worker unavailable'));
  waiting.clear();
  reset();
  updateButtons();
  status('辨識功能載入失敗，請重新整理網頁。');
};

function request(action, source, edge, id) {
  if (workerFailed) return Promise.reject(new Error('Worker unavailable'));
  const width = source.videoWidth || source.naturalWidth;
  const height = source.videoHeight || source.naturalHeight;
  const scale = Math.min(1, edge / Math.max(width, height));
  if (!width || !height || Math.min(width, height) * scale < 2) throw new Error('Image dimensions are too small');
  sample.width = Math.max(2, Math.round(width * scale));
  sample.height = Math.max(2, Math.round(height * scale));
  capture.fillStyle = '#fff';
  capture.fillRect(0, 0, sample.width, sample.height);
  capture.imageSmoothingQuality = 'high';
  capture.drawImage(source, 0, 0, sample.width, sample.height);
  const pixels = capture.getImageData(0, 0, sample.width, sample.height).data.buffer;
  const requestKey = ++key;
  return new Promise((resolve, reject) => {
    waiting.set(requestKey, { resolve, reject });
    try {
      worker.postMessage({ action, key: requestKey, id, width: sample.width, height: sample.height, pixels }, [pixels]);
    } catch (error) {
      waiting.delete(requestKey);
      reject(error);
    }
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timeout = setTimeout(() => finish(false), 6500);
    function finish(loaded) {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (loaded) resolve(image);
      else reject(new Error('Target image unavailable'));
    }
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = src;
  });
}

async function configuredTargets(bundled) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch('./targets.json', { cache: 'no-cache', signal: controller.signal });
    if (!response.ok) return bundled;
    const configured = await response.json();
    if (!Array.isArray(configured)) return bundled;
    return bundled.map(target => {
      const entry = configured.find(item => item?.id === target.id);
      return typeof entry?.src === 'string' && entry.src
        ? { ...target, src: entry.src, name: typeof entry.name === 'string' ? entry.name : target.name }
        : target;
    });
  } catch {
    return bundled;
  } finally {
    clearTimeout(timeout);
  }
}

async function registerTarget(target) {
  for (const src of [target.src, target.fallback]) {
    if (workerFailed) return;
    try {
      const image = await loadImage(src);
      if (await request('add', image, 820, target.id)) {
        available.add(target.id);
        if (src === target.fallback) fallbackTargets.add(target.name);
        return;
      }
    } catch {
      // The supplied reference stays available if the external file fails to load.
    }
  }
}

function status(text) {
  if (el.feedback.textContent !== text) el.feedback.textContent = text;
}

function updateButtons() {
  const active = ready && !workerFailed && available.size > 0;
  el.camera.disabled = !active && mode !== 'camera';
}

function drawOutline() {
  const rect = el.stage.getBoundingClientRect();
  const ratio = devicePixelRatio || 1;
  el.overlay.width = Math.round(rect.width * ratio);
  el.overlay.height = Math.round(rect.height * ratio);
  if (!current || !rect.width || !rect.height) return;
  const { videoWidth: w, videoHeight: h } = el.video;
  if (!w || !h) return;
  const scale = Math.min(rect.width / w, rect.height / h);
  const x = (rect.width - w * scale) / 2, y = (rect.height - h * scale) / 2;
  const unit = Math.max(w, h) * scale;
  outline.setTransform(ratio, 0, 0, ratio, 0, 0);
  outline.beginPath();
  current.points.forEach(point => outline.lineTo(x + unit * point.x, y + unit * point.y));
  outline.closePath();
  outline.lineWidth = 3;
  outline.lineJoin = 'round';
  outline.strokeStyle = '#8ce9bc';
  outline.fillStyle = '#4be99e20';
  outline.fill();
  outline.stroke();
}

function displayOutline(match) {
  current = match;
  el.stage.dataset.hit = Boolean(match);
  drawOutline();
}

function renderProgress() {
  let count = 0;
  for (const stamp of el.stamps.children) {
    const id = stamp.dataset.id;
    const done = completed.has(id);
    stamp.dataset.done = done;
    stamp.querySelector('.stamp-dot').textContent = done ? '✓' : stamp.dataset.number;
    stamp.setAttribute('aria-label', stamp.dataset.name + (done ? '，已集點' : '，尚未集點'));
    if (done) count++;
  }
  const total = el.stamps.children.length || 7;
  el.progress.textContent = count + ' / ' + total + ' 站';
}

function readProgress() {
  try {
    for (const target of targets.values()) {
      if (localStorage.getItem(stampPrefix + target.id) === '1') completed.add(target.id);
      else completed.delete(target.id);
    }
  } catch {
    el['storage-message'].hidden = false;
  }
  renderProgress();
}

function addStamp(target) {
  completed.add(target.id);
  try {
    recordVisit(localStorage, target.id.slice(-1));
    localStorage.setItem(stampPrefix + target.id, '1');
  } catch {
    el['storage-message'].hidden = false;
  }
  renderProgress();
  status(completed.size === 7 ? '七站都集點完成！' : '已完成「' + target.name + '」集點。');
}

function reset() {
  session++;
  clearTimeout(timer);
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  el.video.srcObject = null;
  el.video.hidden = true;
  candidate = undefined;
  dismissedTarget = undefined;
  missedFrames = 0;
  promptTarget = undefined;
  if (el.confirm.open) el.confirm.close('no');
  lastFrame = -1;
  mode = 'idle';
  el.stage.dataset.mode = mode;
  el.stage.dataset.portrait = 'false';
  el.stage.dataset.scanning = 'false';
  el.idle.hidden = false;
  el.camera.textContent = '開啟相機';
  displayOutline(null);
  updateButtons();
  return session;
}

function confirmMatch(match) {
  const target = targets.get(match.id);
  if (!target) return;
  displayOutline(match);
  let hasOrder = false;
  try {
    hasOrder = visitTrail(localStorage).includes(target.id.slice(-1));
  } catch {
    hasOrder = completed.has(target.id);
  }
  if (completed.has(target.id) && hasOrder) {
    status(target.name + '已集點，歡迎前往其他展區看看!');
    return;
  }
  if (dismissedTarget === target.id || el.confirm.open) return;
  promptTarget = target;
  el['confirm-title'].textContent = '您是否已參觀完' + target.name + '?';
  el.confirm.returnValue = 'no';
  el.confirm.showModal();
  el.stage.dataset.scanning = 'false';
}

el.confirm.addEventListener('close', () => {
  const target = promptTarget;
  promptTarget = undefined;
  if (!target) return;
  dismissedTarget = target.id;
  if (el.confirm.returnValue === 'yes') addStamp(target);
  else status('尚未集點。參觀完成後可重新掃描。');
});

async function scanCamera(token) {
  if (token !== session || mode !== 'camera') return;
  el.stage.dataset.scanning = String(!document.hidden && !el.confirm.open && el.video.readyState >= 2);
  const started = performance.now();
  try {
    if (!document.hidden && !el.confirm.open && el.video.readyState >= 2 && el.video.currentTime !== lastFrame) {
      lastFrame = el.video.currentTime;
      el.stage.dataset.portrait = el.video.videoHeight > el.video.videoWidth;
      const match = await request('scan', el.video, 720);
      if (token !== session) return;
      if (document.hidden || !match || !targets.has(match.id)) {
        candidate = undefined;
        displayOutline(null);
        if (++missedFrames >= 2) dismissedTarget = undefined;
      } else {
        missedFrames = 0;
        if (dismissedTarget && dismissedTarget !== match.id) dismissedTarget = undefined;
        const consistent = candidate?.id === match.id && candidate.points.every((point, i) =>
          Math.hypot(point.x - match.points[i].x, point.y - match.points[i].y) < 0.07);
        candidate = { ...match, frames: consistent ? candidate.frames + 1 : 1 };
        if (candidate.frames >= 3) confirmMatch(candidate);
      }
    }
  } catch {
    if (token !== session) return;
    reset();
    status('相機畫面暫時無法處理，請重新開啟相機。');
    return;
  }
  timer = setTimeout(() => scanCamera(token), Math.max(90, 320 - (performance.now() - started)));
}

async function camera() {
  if (mode === 'camera') {
    reset();
    status('相機已關閉。');
    return;
  }
  const token = reset();
  if (!navigator.mediaDevices?.getUserMedia) {
    status('請用支援相機的瀏覽器開啟 HTTPS 網址。');
    return;
  }
  mode = 'camera';
  el.stage.dataset.mode = mode;
  el.camera.textContent = '取消';
  status('等待相機權限…');
  try {
    const incoming = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
    });
    if (token !== session) {
      incoming.getTracks().forEach(track => track.stop());
      return;
    }
    stream = incoming;
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (token !== session) return;
      reset();
      status('相機已中斷，請重新開啟。');
    }, { once: true });
    el.video.srcObject = stream;
    await el.video.play();
    if (token !== session) return;
    el.video.hidden = false;
    el.idle.hidden = true;
    el.camera.textContent = '關閉相機';
    status(cameraStatus);
    scanCamera(token);
  } catch (error) {
    if (token !== session) return;
    reset();
    const messages = {
      NotAllowedError: '請在瀏覽器設定中允許相機權限，再開啟相機。',
      NotFoundError: '找不到相機，請確認裝置的相機已啟用。',
      NotReadableError: '相機目前無法使用，請確認是否有其他程式正在使用相機。',
    };
    status(messages[error.name] ?? '無法開啟相機，請確認相機權限後再試一次。');
  }
}

function renderTarget(target, index) {
  const number = String(index + 1);
  const stamp = document.createElement('li');
  stamp.dataset.id = target.id;
  stamp.dataset.name = target.name;
  stamp.dataset.number = number;
  stamp.title = target.name;
  const dot = document.createElement('span');
  dot.className = 'stamp-dot';
  dot.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'stamp-label';
  label.textContent = target.name;
  label.setAttribute('aria-hidden', 'true');
  stamp.append(dot, label);
  el.stamps.append(stamp);

}

async function initialize() {
  try {
    const bundled = JSON.parse(el['bundled-targets'].textContent);
    const images = await configuredTargets(bundled);
    if (!Array.isArray(images) || images.length !== 7) throw new Error('Invalid target list');
    images.forEach((target, index) => {
      targets.set(target.id, target);
      renderTarget(target, index);
    });
    readProgress();
    await Promise.all([...targets.values()].map(registerTarget));
    if (!available.size) throw new Error('No readable target image');
    ready = true;
    updateButtons();
    if (available.size !== targets.size) {
      const missing = [...targets.values()].filter(target => !available.has(target.id));
      const note = '部分展區圖片無法載入：' + missing.map(target => target.name).join('、') + '。';
      status(note);
    } else if (fallbackTargets.size) {
      status('開啟相機就能開始辨識。以下展區使用內建辨識圖：' + [...fallbackTargets].join('、') + '。');
    } else status('開啟相機就能開始辨識。');
  } catch {
    status(workerFailed
      ? '辨識程式無法載入，請確認網站已上傳 worker.js 與 matcher.js。'
      : '無法載入展區辨識圖片，請重新整理網頁。');
  }
}

el.camera.addEventListener('click', camera);
if (typeof ResizeObserver === 'function') new ResizeObserver(drawOutline).observe(el.stage);
else window.addEventListener('resize', drawOutline);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'camera') {
    el.stage.dataset.scanning = 'false';
    candidate = undefined;
    displayOutline(null);
  }
});
window.addEventListener('pagehide', () => {
  if (mode === 'camera') {
    reset();
    status('相機已關閉。');
  }
});
window.addEventListener('storage', ({ key }) => {
  if (key?.startsWith(stampPrefix)) readProgress();
});
initialize();
