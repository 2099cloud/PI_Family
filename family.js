import { sheetsEndpoint } from './sheets-config.js';
import { stops, visitTrail, resolveFamily, sha256 } from './family-route.js';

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
  showStatus(el['qr-status'], 'QR Code 已確認，正在送出…');
  persistDraft();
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
      signal: AbortSignal.timeout(20000),
    });
    const receipt = response.ok ? await response.json() : null;
    if (receipt?.ok !== true || receipt.requestId !== requestId || Number(receipt.familyId) !== result.id) {
      throw new Error('No confirmed receipt');
    }
    finish();
  } catch {
    showStatus(el['page-status'], '暫時無法確認是否送出。留言仍在，可重新掃描同一張 QR Code 重試。');
  } finally {
    el['qr-dialog'].close();
    sending = false;
    el['close-stage'].disabled = false;
  }
}

async function scan(token) {
  if (token !== session || !el['qr-dialog'].open) return;
  const video = el['qr-video'];
  el['qr-stage'].dataset.scanning = String(!document.hidden && video.readyState >= 2);
  if (!document.hidden && video.readyState >= 2 && video.currentTime !== lastTime) {
    lastTime = video.currentTime;
    const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const code = globalThis.jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' });
    if (code) {
      const stageCode = code.data;
      const matches = /^PI-FAMILY-STAGE-V1:[A-Za-z0-9_-]{32}$/.test(stageCode) && await sha256(stageCode) === qrHash;
      if (token !== session) return;
      if (matches) {
        await submit(stageCode);
        return;
      }
      showStatus(el['qr-status'], '這張 QR Code 不屬於主舞台。請掃描牆上的主舞台 QR Code。');
    }
  }
  timer = setTimeout(() => scan(token).catch(scanError), 145);
}

function scanError() {
  stopCamera();
  showStatus(el['qr-status'], '相機畫面暫時無法處理。請關閉後再試一次。');
}

async function openScanner(event) {
  event.preventDefault();
  if (sending || completed || el['qr-dialog'].open) return;
  requestId ||= crypto.randomUUID();
  persistDraft();
  showStatus(el['qr-status'], '正在開啟相機…');
  el['qr-dialog'].showModal();
  const token = ++session;
  if (typeof globalThis.jsQR !== 'function' || !navigator.mediaDevices?.getUserMedia || !context) {
    showStatus(el['qr-status'], '目前無法使用相機掃描。請用手機瀏覽器開啟此頁面。');
    return;
  }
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
    const video = el['qr-video'];
    video.srcObject = stream;
    await video.play();
    if (token !== session) return;
    video.hidden = false;
    el['qr-idle'].hidden = true;
    el['qr-stage'].dataset.scanning = String(!document.hidden);
    showStatus(el['qr-status'], '將牆上的主舞台 QR Code 放入框內。');
    scan(token).catch(scanError);
  } catch (error) {
    if (token !== session) return;
    stopCamera();
    showStatus(el['qr-status'], error.name === 'NotAllowedError'
      ? '請在瀏覽器設定允許相機，再關閉此視窗重新開啟掃描。'
      : '無法開啟相機。請確認相機可用，再關閉此視窗重新掃描。');
  }
}

function renderResult(draft) {
  if (result.image) {
    const image = el['family-image'];
    image.alt = 'Family ' + result.id + ' 的角色圖片';
    image.src = result.image;
    image.hidden = false;
    el['portrait-empty'].hidden = true;
    image.addEventListener('error', () => {
      image.hidden = true;
      el['portrait-empty'].hidden = false;
    }, { once: true });
  }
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
    const [catalog, config] = await Promise.all([json('./families.json'), json('./stage-config.json')]);
    qrHash = config.qrHash;
    draftKey = 'pi-family:stage-draft:' + trail.join('-');
    const draft = readDraft();
    result = resolveFamily(trail, catalog, draft.familyId);
    if (!result) throw new Error('Missing Family range');
    if (draft.sent && Number.isSafeInteger(draft.familyId)) {
      result = { id: draft.familyId, image: catalog.images?.[draft.familyId] ?? null };
    }
    renderResult(draft);
  } catch {
    showStatus(el.loading, '暫時無法讀取足跡。請使用完成集點時的瀏覽器，確認允許儲存網站資料後重試。');
    el['back-to-stamps'].hidden = false;
  }
}

el['message-form'].addEventListener('submit', openScanner);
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
