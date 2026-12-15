import { sheetsEndpoint } from './sheets-config.js';

const byId = id => document.getElementById(id);
const viewport = byId('chat-window');
const feed = byId('feed');
const waiting = byId('waiting');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const reactions = ['1f49c', '2728', '1f44f', '1f31f', '1f970', '1f499', '1f64c', '1f389', '1f4ab', '1faf6'];

let messages = [];
let incoming = [];
let nextIndex = 0;
let loaded = false;
const keyForm = byId('wall-key-form');
const keyInput = byId('wall-key');
let signingKey;
let polling = false;
let pollTimer;
let emojiTimer;

function showWallStatus(waitingMessage = '', alert = '') {
  if (waitingMessage) byId('waiting-message').textContent = waitingMessage;
  const notice = byId('chat-alert');
  notice.textContent = alert;
  notice.hidden = !alert;
}

function fitChat() {
  while (feed.children.length > 1 && feed.scrollHeight > viewport.clientHeight + 2) {
    feed.firstElementChild.remove();
  }
}

function showMessage(entry, animate) {
  const row = document.createElement('li');
  if (animate) row.className = 'enter';
  if (entry.text.length > 100) row.dataset.long = 'true';
  const content = document.createElement('span');
  content.textContent = entry.text;
  row.append(content);
  feed.append(row);
  while (feed.children.length > 7) feed.firstElementChild.remove();
  fitChat();
}

function rotate() {
  if (!messages.length || document.hidden) return;
  const fresh = incoming.shift();
  if (fresh) showMessage(fresh, true);
  else if (messages.length > 1) {
    showMessage(messages[nextIndex % messages.length], true);
    nextIndex = (nextIndex + 1) % messages.length;
  }
}

function accept(entries) {
  const normalized = entries.filter(row => row && Number.isInteger(row.row) &&
      typeof row.text === 'string' && row.text.trim());
  const initial = !loaded || messages.length === 0;
  const old = new Map(messages.map(entry => [entry.row, entry.text]));
  const current = new Map(normalized.map(entry => [entry.row, entry.text]));
  const count = byId('count');
  count.textContent = normalized.length + ' 則';
  count.hidden = false;
  loaded = true;
  messages = normalized;
  waiting.hidden = messages.length > 0;
  if (!messages.length) {
    incoming.length = 0;
    feed.replaceChildren();
    showWallStatus('目前還沒有留言，收到後會自動顯示。');
    return;
  }
  if (initial) {
    feed.replaceChildren();
    messages.slice(-6).forEach(entry => showMessage(entry, false));
    nextIndex = 0;
  } else {
    incoming = incoming.filter(entry => current.get(entry.row) === entry.text);
    incoming.push(...messages.filter(entry => old.get(entry.row) !== entry.text));
  }
  showWallStatus();
}

function keyMessage(text) {
  waiting.hidden = false;
  keyForm.hidden = false;
  showWallStatus(text);
}

async function unlock(value) {
  if (!value || !globalThis.crypto?.subtle) {
    keyMessage('請在 HTTPS 網頁輸入讀取金鑰。');
    return;
  }
  try {
    signingKey = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    keyInput.value = '';
    keyForm.hidden = true;
    showWallStatus('正在從 Google Sheets 讀取留言…');
    await poll();
  } catch {
    keyMessage('無法使用這組讀取金鑰，請重新輸入。');
  }
}

async function signedUrl() {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(sheetsEndpoint)) {
    throw new Error('setup');
  }
  const expires = Date.now() + 90000;
  const digest = await crypto.subtle.sign('HMAC', signingKey, new TextEncoder().encode('pi-family-wall:' + expires));
  const signature = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const url = new URL(sheetsEndpoint);
  url.searchParams.set('expires', expires);
  url.searchParams.set('signature', signature);
  return url;
}

async function poll() {
  if (!signingKey || polling) return;
  clearTimeout(pollTimer);
  polling = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 16000);
  try {
    if (document.hidden) return;
    const response = await fetch(await signedUrl(), {
      credentials: 'omit', mode: 'cors', referrerPolicy: 'no-referrer', signal: controller.signal,
    });
    if (!response.ok) throw new Error('network');
    if (!response.headers.get('Content-Type')?.includes('application/json')) throw new Error('script');
    const result = await response.json();
    if (result.ok === false && !result.code) {
      signingKey = undefined;
      keyMessage('金鑰未通過驗證。請核對 Apps Script 的讀取金鑰與裝置時間。');
      return;
    }
    if (!result.ok || !Array.isArray(result.messages)) throw new Error('script');
    accept(result.messages);
  } catch (error) {
    if (loaded) showWallStatus('暫時無法讀取留言，稍後會自動重試。', '暫停更新，稍後重試');
    else if (error.message === 'setup') showWallStatus('請先在 sheets-config.js 設定 Apps Script 網頁應用程式網址。');
    else if (error.message === 'script') showWallStatus('無法讀取留言，請確認已部署含 doGet 的 Apps Script。');
    else showWallStatus('暫時無法讀取留言，稍後會自動重試。');
  } finally {
    clearTimeout(timeout);
    polling = false;
    if (signingKey) pollTimer = setTimeout(poll, 12000);
  }
}

keyForm.addEventListener('submit', event => {
  event.preventDefault();
  unlock(keyInput.value.trim());
});

function reactionImage(code) {
  const image = document.createElement('img');
  image.className = 'emoji';
  image.alt = '';
  image.width = 72;
  image.height = 72;
  image.src = './media/reactions/' + code + '.png';
  return image;
}

function addEmoji() {
  if (document.hidden) return;
  const emojiStream = byId('emoji-stream');
  const glyph = reactionImage(reactions[Math.floor(Math.random() * reactions.length)]);
  glyph.style.setProperty('--lane', (28 + Math.random() * 44) + '%');
  glyph.style.setProperty('--duration', (4.2 + Math.random() * 1.9) + 's');
  glyph.addEventListener('animationend', () => glyph.remove(), { once: true });
  emojiStream.append(glyph);
  while (emojiStream.children.length > 12) emojiStream.firstElementChild.remove();
}

function activateReactions() {
  clearInterval(emojiTimer);
  const emojiStream = byId('emoji-stream');
  emojiStream.replaceChildren();
  emojiStream.dataset.reduced = motionPreference.matches;
  if (motionPreference.matches) {
    emojiStream.append(...reactions.slice(0, 4).map(reactionImage));
  } else {
    addEmoji();
    emojiTimer = setInterval(addEmoji, 760);
  }
}

if (typeof ResizeObserver === 'function') new ResizeObserver(fitChat).observe(viewport);
else window.addEventListener('resize', fitChat);
if (motionPreference.addEventListener) motionPreference.addEventListener('change', activateReactions);
else motionPreference.addListener(activateReactions);
activateReactions();
setInterval(rotate, 2700);
window.addEventListener('pagehide', () => clearTimeout(pollTimer));
window.addEventListener('pageshow', event => { if (event.persisted) poll(); });
keyMessage('輸入留言牆讀取金鑰即可連線。');

const promo = byId('stage-promo');
const closePromo = byId('stage-promo-close');
const wall = document.querySelector('.wall');
const promoInterval = 30_000;
const promoDuration = 10_000;
let promoTimer;
let returnFocus;

function hideStagePromo() {
  clearTimeout(promoTimer);
  if (!promo.hasAttribute('data-open')) return;
  wall.removeAttribute('inert');
  returnFocus?.focus({ preventScroll: true });
  if (promo.contains(document.activeElement)) closePromo.blur();
  returnFocus = undefined;
  promo.removeAttribute('data-open');
  promo.setAttribute('inert', '');
  promo.setAttribute('aria-hidden', 'true');
}

function showStagePromo() {
  if (document.hidden) return;
  returnFocus = wall.contains(document.activeElement) ? document.activeElement : undefined;
  promo.removeAttribute('inert');
  promo.setAttribute('aria-hidden', 'false');
  promo.setAttribute('data-open', '');
  if (returnFocus) closePromo.focus({ preventScroll: true });
  wall.setAttribute('inert', '');
  promoTimer = setTimeout(hideStagePromo, promoDuration);
}

closePromo.addEventListener('click', hideStagePromo);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') hideStagePromo();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hideStagePromo();
});
setInterval(showStagePromo, promoInterval);
