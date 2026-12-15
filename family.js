import { sheetsEndpoint } from './sheets-config.js';
import { stops, visitTrail, resolveFamily, sha256 } from './family-route.js?v=4';

const el = Object.fromEntries([...document.querySelectorAll('[id]')].map(node => [node.id, node]));
const canvas = document.createElement('canvas');
const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });

let trail, result, qrHash, draftKey, requestId;
let stream, timer;
let session = 0;
let sending = false;
let lastTime = -1;
let completed = false;

function showStatus(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function readDraft() {
  try {
    return JSON.parse(localStorage.getItem(draftKey)) || {};
  } catch {
    return {};
  }
}

function persistDraft(sent = false) {
  try {
    localStorage.setItem(draftKey, JSON.stringify({
      id: requestId, familyId: result?.id, visitorName: el['visitor-name'].value,
      message: el.message.value, sent,
    }));
  } catch {
    // The message stays in the form for the current visit if storage is unavailable.
  }
}

function finish(saveReceipt = true) {
  completed = true;
  if (saveReceipt) persistDraft(true);
  el['visitor-name'].readOnly = true;
  el.message.readOnly = true;
  el['open-stage'].disabled = true;
  showStatus(el['page-status'], '已送出你的資料！');
}

function stopCamera() {
  session++;
  clearTimeout(timer);
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  el['qr-video'].srcObject = null;
  el['qr-video'].hidden = true;
  el['qr-idle'].hidden = false;
  el['qr-stage'].dataset.scanning = 'false';
  lastTime = -1;
}

function submission(stageCode) {
  return { stageCode, trail, requestId, familyId: result.id,
    visitorName: el['visitor-name'].value.trim(), message: el.message.value.trim() };
}

async function submit(stageCode) {
  sending = true;
  stopCamera();
  el['close-stage'].disabled = true;
  el['qr-actions'].hidden = true;
  showStatus(el['qr-status'], 'QR Code 已確認，正在送出…');
  persistDraft();
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 20_000);
  try {
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(sheetsEndpoint)) {
      showStatus(el['page-status'], '請設定 Apps Script 網址。你的留言和姓名保留在這台裝置。');
      return;
    }
    const response = await fetch(sheetsEndpoint, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(submission(stageCode)),
      signal: controller.signal,
    });
    const receipt = response.ok ? await response.json() : null;
    if (receipt?.ok !== true || receipt.requestId !== requestId || Number(receipt.familyId) !== result.id) {
      throw new Error('No confirmed receipt');
    }
    finish();
  } catch {
    showStatus(el['page-status'], '暫時無法確認是否送出。留言仍在，可重新掃描同一張 QR Code 重試。');
  } finally {
    clearTimeout(deadline);
    el['qr-dialog'].close();
    sending = false;
    el['close-stage'].disabled = false;
  }
}

function readQr(source, width, height, limit) {
  if (!width || !height) return undefined;
  const scale = Math.min(1, limit / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return globalThis.jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' })?.data;
}

async function isStageCode(code) {
  return /^PI-FAMILY-STAGE-V1:[A-Za-z0-9_-]{32}$/.test(code) && await sha256(code) === qrHash;
}

async function scan(token) {
  if (token !== session || !el['qr-dialog'].open) return;
  const video = el['qr-video'];
  el['qr-stage'].dataset.scanning = String(!document.hidden && video.readyState >= 2);
  if (!document.hidden && video.readyState >= 2 && video.currentTime !== lastTime) {
    lastTime = video.currentTime;
    const code = readQr(video, video.videoWidth, video.videoHeight, 800);
    if (code) {
      const matches = await isStageCode(code);
      if (token !== session) return;
      if (matches) {
        await submit(code);
        return;
      }
      showStatus(el['qr-status'], '這張 QR Code 不屬於主舞台。請掃描牆上的主舞台 QR Code。');
    }
  }
  timer = setTimeout(() => scan(token).catch(() => scanError(token)), 145);
}

function cameraProblem(message, canTakePhoto = true) {
  stopCamera();
  el['qr-actions'].hidden = !canTakePhoto;
  showStatus(el['qr-status'], message);
}

function scanError(token) {
  if (token !== session) return;
  cameraProblem('相機畫面暫時無法處理。你可以重試相機，或拍攝 QR Code 照片。');
}

async function startQrCamera() {
  stopCamera();
  const token = session;
  el['qr-actions'].hidden = true;
  showStatus(el['qr-status'], '正在開啟相機…');
  if (!window.isSecureContext || !crypto.subtle) {
    cameraProblem('掃描需要 HTTPS。請從手機的 Safari 或 Chrome 開啟原網站的 HTTPS 網址。', false);
    return;
  }
  if (typeof globalThis.jsQR !== 'function' || !context) {
    cameraProblem('QR Code 辨識程式未載入。請重新整理網頁後再試。', false);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraProblem('此瀏覽器無法直接開啟相機。你可以拍攝 QR Code 照片，或改用 Safari 或 Chrome。');
    return;
  }

  try {
    let incoming;
    try {
      incoming = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' } },
      });
    } catch (error) {
      if (token !== session) return;
      if (!['OverconstrainedError', 'NotFoundError', 'TypeError'].includes(error.name)) throw error;
      incoming = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
    if (token !== session || !el['qr-dialog'].open) {
      incoming.getTracks().forEach(track => track.stop());
      return;
    }
    stream = incoming;
    incoming.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (token === session) cameraProblem('相機已中斷。你可以重試相機，或拍攝 QR Code 照片。');
    }, { once: true });
    const video = el['qr-video'];
    video.muted = true;
    video.playsInline = true;
    video.srcObject = incoming;
    video.hidden = false;
    el['qr-idle'].hidden = true;
    await video.play();
    if (token !== session) return;
    el['qr-stage'].dataset.scanning = String(!document.hidden);
    showStatus(el['qr-status'], '將牆上的主舞台 QR Code 放入框內。');
    scan(token).catch(() => scanError(token));
  } catch (error) {
    if (token !== session) return;
    const messages = {
      NotAllowedError: '請在瀏覽器的網站設定允許相機，或用 Safari／Chrome 直接開啟網站。',
      SecurityError: '此頁面無法取得相機權限。請用 Safari 或 Chrome 直接開啟網站。',
      NotFoundError: '找不到可用的相機。你可以選擇已拍好的 QR Code 照片。',
      NotReadableError: '相機無法讀取。請關閉其他正在使用相機的程式，再按「重試相機」。',
    };
    cameraProblem(messages[error.name] ?? '相機未能啟動。你可以重試相機，或拍攝 QR Code 照片。');
  }
}

function newRequestId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function openScanner(event) {
  event.preventDefault();
  if (sending || completed || el['qr-dialog'].open) return;
  el['qr-dialog'].showModal();
  if (window.isSecureContext && globalThis.crypto?.getRandomValues) requestId ||= newRequestId();
  persistDraft();
  startQrCamera();
}

async function scanQrPhoto(file) {
  if (!file || sending || !el['qr-dialog'].open || !requestId) return;
  stopCamera();
  const token = session;
  showStatus(el['qr-status'], '正在辨識照片中的 QR Code…');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
    if (token !== session) return;
    const code = readQr(image, image.naturalWidth, image.naturalHeight, 1600);
    const matches = code && await isStageCode(code);
    if (token !== session) return;
    if (matches) await submit(code);
    else showStatus(el['qr-status'], code ? '這張 QR Code 不屬於主舞台。'
      : '照片中找不到 QR Code。請讓主舞台 QR Code 完整入鏡後重拍。');
  } catch {
    if (token === session) showStatus(el['qr-status'], '無法讀取照片。請重拍或選擇 JPG、PNG 照片。');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function renderResult(draft) {
  const image = el['family-image'];
  const placeholder = el['portrait-empty'];
  image.alt = 'PI Family ' + result.id + ' 的角色圖片';
  el['portrait-label'].textContent = 'PI Family ' + result.id + ' 號｜角色圖片待補';
  image.addEventListener('load', () => {
    image.hidden = false;
    placeholder.hidden = true;
  }, { once: true });
  image.src = result.image;
  for (const stop of trail) {
    const item = document.createElement('li');
    item.textContent = stops.get(stop);
    el.trail.append(item);
  }
  if (typeof draft.visitorName === 'string') el['visitor-name'].value = draft.visitorName.slice(0, 60);
  if (typeof draft.message === 'string') el.message.value = draft.message.slice(0, 280);
  if (typeof draft.id === 'string') requestId = draft.id;
  if (draft.sent === true) finish(false);
  else persistDraft();
  el.loading.hidden = true;
  el['result-content'].hidden = false;
}

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Unable to load configuration');
  return response.json();
}

async function initialize() {
  try {
    trail = visitTrail(localStorage);
    if (!trail.length) {
      showStatus(el.loading, '還沒有可用的掃描順序。回到集點卡，掃描並確認至少一站，就能查看你的 Family。');
      el['back-to-stamps'].hidden = false;
      return;
    }
    const [catalog, config] = await Promise.all([json('./families.json?v=4'), json('./stage-config.json')]);
    qrHash = config.qrHash;
    draftKey = 'pi-family:stage-draft:' + trail.join('-');
    const draft = readDraft();
    result = resolveFamily(trail, catalog, draft.familyId, draft.sent === true || typeof draft.id === 'string');
    if (!result) throw new Error('Missing Family list');
    renderResult(draft);
  } catch {
    showStatus(el.loading, '暫時無法讀取足跡。請使用完成集點時的瀏覽器，確認允許儲存網站資料後重試。');
    el['back-to-stamps'].hidden = false;
  }
}

el['message-form'].addEventListener('submit', openScanner);
el['retry-qr-camera'].addEventListener('click', startQrCamera);
el['take-qr-photo'].addEventListener('click', () => el['qr-photo'].click());
el['qr-photo'].addEventListener('change', event => {
  const [file] = event.target.files;
  event.target.value = '';
  scanQrPhoto(file);
});
el.message.addEventListener('input', () => persistDraft());
el['visitor-name'].addEventListener('input', () => persistDraft());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) el['qr-stage'].dataset.scanning = 'false';
});
el['close-stage'].addEventListener('click', () => el['qr-dialog'].close());
el['qr-dialog'].addEventListener('close', stopCamera);
el['qr-dialog'].addEventListener('cancel', event => {
  if (sending) event.preventDefault();
});
window.addEventListener('pagehide', stopCamera);
initialize();
