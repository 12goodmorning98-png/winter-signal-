import './style.css';
import { palettes, WinterScene } from './scene.js';
import { GestureCamera } from './gestures.js';
import { albumStorage, demoPhotos, MAX_PHOTOS, photoPreviews, preparePhoto, validateAlbum } from './photos.js';
import { setupMusic } from './music.js';

const $ = id => document.getElementById(id);
const defaults = { to: '圣诞快乐', title: '把星光\n寄给你', note: '愿你走过漫长的冬夜，\n总有一束光留在窗边。', theme: 'rose' };
const settingsKey = 'winter-signal-settings';
const canvas = $('scene');
const gallery = $('gallery');
const experience = document.querySelector('.experience');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let state = { ...defaults };
let photos = [];
let photoHeld = false;
let uploadPending = false;
let scene;
let toastTimer;
const fireworkCues = [
  { at: 0, positions: [[0.19, 0.23], [0.81, 0.32]] },
  { at: 0.42, positions: [[0.43, 0.46], [0.67, 0.19]] },
  { at: 0.93, positions: [[0.12, 0.64], [0.88, 0.61]] },
  { at: 1.42, positions: [[0.49, 0.24]] },
];
const fireworkCycle = 3.1;
let fireworksEnabled = !reducedMotion.matches;
let fireworkClock = 0;
let nextFirework = 0;
let orbitClock = 0;
let shareVersion = 0;

function notify(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4300);
}

function settings(value) {
  if (!value || typeof value !== 'object') return { ...defaults };
  const text = (key, length) => typeof value[key] === 'string' ? value[key].slice(0, length) : defaults[key];
  return { to: text('to', 24) || defaults.to, title: text('title', 42) || defaults.title, note: text('note', 160), theme: Object.hasOwn(palettes, value.theme) ? value.theme : defaults.theme };
}

function renderSettings(save = false) {
  $('dedication').textContent = state.to;
  const period = document.createElement('span');
  period.textContent = '.';
  $('greeting').replaceChildren(document.createTextNode(state.title), period);
  $('note').textContent = state.note;
  $('note').hidden = !state.note;
  document.documentElement.style.setProperty('--accent', palettes[state.theme].accent);
  experience.dataset.theme = state.theme;
  scene?.applyTheme(state.theme);
  for (const button of document.querySelectorAll('button[data-theme]')) button.setAttribute('aria-pressed', String(button.dataset.theme === state.theme));
  if (save) {
    try { localStorage.setItem(settingsKey, JSON.stringify({ ...state, appearance: 2 })); }
    catch { notify('浏览器无法保存设置，仍可导出作品'); }
  }
}

function imageFor(photo) {
  const img = document.createElement('img');
  img.alt = photo.name;
  img.src = photo.data;
  return img;
}

function renderAlbum() {
  gallery.hidden = !scene?.scattered || !photos.length;
  gallery.replaceChildren();
  $('photo-list').replaceChildren();
  $('photo-link').disabled = !photos.length;
  photos.forEach((photo, index) => {
    const star = document.createElement('button');
    star.type = 'button';
    star.dataset.photo = String(index);
    const preview = imageFor(photo);
    preview.alt = `查看照片 ${index + 1}`;
    star.append(preview);
    star.addEventListener('click', () => focusPhoto(index));
    gallery.append(star);

    const card = document.createElement('figure');
    const caption = document.createElement('figcaption');
    caption.textContent = photo.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '移除';
    remove.setAttribute('aria-label', `移除${photo.name}`);
    remove.addEventListener('click', () => changeAlbum(photos.filter((_, position) => position !== index)));
    card.append(imageFor(photo), caption, remove);
    $('photo-list').append(card);
  });
  positionPhotos();
}

function positionPhotos() {
  if (gallery.hidden || !scene) return;
  for (const [index, button] of Array.from(gallery.children).entries()) {
    const { x, y, depth } = scene.projectOrbit(index, photos.length, orbitClock);
    button.style.left = `${x}%`;
    button.style.top = `${y}%`;
    button.style.zIndex = String(Math.round((depth + 1) * 10));
    button.style.setProperty('--orbit-scale', (0.95 + depth * 0.24).toFixed(3));
    button.style.opacity = `${0.88 + depth * 0.12}`;
  }
}

async function changeAlbum(next) {
  photos = next;
  renderAlbum();
  try { await albumStorage(next); }
  catch { notify('照片仅在本次会话可用，请导出作品保存'); }
}

function setMode(scattered) {
  if (!scene) return;
  if (scattered && !scene.openingComplete) scene.skipOpening();
  scene.scattered = scattered;
  $('mode').setAttribute('aria-pressed', String(scattered));
  $('mode-label').textContent = scattered ? '聚成圣诞树' : '散成星云';
  gallery.hidden = !scattered || !photos.length;
  positionPhotos();
}

function focusPhoto(index, held = false) {
  if (!photos[index] || $('photo-focus').open) return;
  $('focus-image').src = photos[index].data;
  $('focus-image').alt = `照片 ${index + 1}`;
  photoHeld = held;
  $('photo-focus').showModal();
}

function nearestPhoto(x = window.innerWidth * 0.65, y = window.innerHeight * 0.5) {
  let nearest = -1;
  let distance = Infinity;
  for (const button of gallery.children) {
    const box = button.getBoundingClientRect();
    const next = Math.hypot(x - box.x - box.width / 2, y - box.y - box.height / 2);
    if (box.width && next < distance) {
      distance = next;
      nearest = Number(button.dataset.photo);
    }
  }
  return nearest;
}

function restartFireworks() {
  fireworkClock = 0;
  nextFirework = 0;
}

function animateScene(dt) {
  const opening = !scene.openingComplete;
  if (experience.hasAttribute('data-opening') !== opening) experience.toggleAttribute('data-opening', opening);
  if (!gallery.hidden) {
    if (!reducedMotion.matches && !gallery.matches(':has(:focus-visible)') && !$('photo-focus').open) orbitClock += dt;
    positionPhotos();
  }
  if (!fireworksEnabled || document.hidden) return;
  fireworkClock += dt;
  if (fireworkClock >= fireworkCycle) {
    fireworkClock -= fireworkCycle;
    nextFirework = 0;
  }
  while (nextFirework < fireworkCues.length && fireworkCues[nextFirework].at <= fireworkClock) {
    for (const [x, y] of fireworkCues[nextFirework].positions) scene.spark(x, y, true);
    nextFirework++;
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function snapshot() {
  if (!scene) return;
  const poster = document.createElement('canvas');
  const scale = Math.max(1, 1920 / Math.max(canvas.clientWidth, canvas.clientHeight));
  poster.width = Math.round(canvas.clientWidth * scale);
  poster.height = Math.round(canvas.clientHeight * scale);
  const ctx = poster.getContext('2d');
  ctx.scale(scale, scale);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const backdrop = ctx.createRadialGradient(width * 0.68, height * 0.37, 0, width * 0.68, height * 0.37, width * 0.64);
  backdrop.addColorStop(0, '#19172b');
  backdrop.addColorStop(1, '#070910');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(canvas, 0, 0, width, height);
  for (const image of $('gallery').querySelectorAll('img')) {
    const box = image.getBoundingClientRect();
    if (!box.width || !image.complete || !image.naturalWidth) continue;
    ctx.save();
    ctx.beginPath();
    ctx.arc(box.x + box.width / 2, box.y + box.height / 2, box.width / 2, 0, Math.PI * 2);
    ctx.clip();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, box.x, box.y, box.width, box.height);
    ctx.restore();
  }
  for (const id of ['dedication', 'greeting', 'note']) {
    const element = $(id);
    if (!element.getClientRects().length) continue;
    const style = getComputedStyle(element), box = element.getBoundingClientRect();
    const fontSize = parseFloat(style.fontSize), leading = parseFloat(style.lineHeight) || fontSize * 1.2;
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.fillStyle = style.color;
    ctx.textBaseline = 'top';
    const lines = element.textContent.split('\n');
    lines.forEach((line, index) => ctx.fillText(line, box.left, box.top + leading * index, Math.max(box.width, fontSize)));
  }
  poster.toBlob(blob => { if (blob) download(blob, 'winter-signal.png'); }, 'image/png');
}

function readSharedState() {
  const value = new URLSearchParams(location.hash.slice(1)).get('card');
  if (!value) return false;
  try {
    const record = JSON.parse(value);
    const included = record.photos ? validateAlbum(record.photos) : [];
    state = settings(record.settings ?? record);
    photos = included;
    return true;
  }
  catch { notify('这条祝福链接无法读取'); return false; }
}

function shareUrl(previews) {
  const url = new URL(location.href);
  url.hash = new URLSearchParams({ card: JSON.stringify({ settings: state, photos: previews }) }).toString();
  return url;
}

async function updateShare(previews) {
  const version = ++shareVersion;
  const url = shareUrl(previews);
  $('share-link').value = url.href;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const note = previews ? '链接已包含照片预览。保存作品可保留较高分辨率。' : '链接和二维码包含祝福与配色。';
  $('share-note').textContent = (local ? '当前链接只在本机可用。' : '') + note;
  $('qr').hidden = true;
  if (url.href.length > 2150) {
    $('share-note').textContent += '这条链接较长，可以复制或导出作品。';
    return;
  }
  try {
    const { default: QRCode } = await import('qrcode');
    const image = await QRCode.toDataURL(url.href, { width: 310, errorCorrectionLevel: 'L' });
    if (version !== shareVersion) return;
    $('qr').src = image;
    $('qr').hidden = false;
  } catch { notify('二维码生成失败，仍可复制链接'); }
}

function initCanvasControls() {
  const pointers = new Map();
  let start;
  const separation = () => {
    const [a, b] = pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    start = pointers.size === 1 ? { x: event.clientX, y: event.clientY } : null;
  });
  canvas.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const distance = pointers.size === 2 ? separation() : 0;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (distance > 1) scene?.magnify(separation() / distance);
    else if (pointers.size === 1) scene?.rotate((event.clientX - previous.x) * 0.008, (event.clientY - previous.y) * 0.006);
  });
  canvas.addEventListener('pointerup', event => {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 7) {
      scene?.spark(event.offsetX / canvas.clientWidth, event.offsetY / canvas.clientHeight);
    }
    pointers.delete(event.pointerId);
    start = null;
  });
  canvas.addEventListener('lostpointercapture', event => pointers.delete(event.pointerId));
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    scene?.magnify(Math.exp(-event.deltaY * 0.0012));
  }, { passive: false });
}

const bind = (id, fn) => $(id).addEventListener('click', fn);
const pressing = (id, active) => $(id).setAttribute('aria-pressed', String(active));

try { scene = new WinterScene(canvas); scene.setQuality('medium'); scene.onFrame = animateScene; }
catch { experience.removeAttribute('data-opening'); notify('无法加载 3D。请用支持 WebGL2 的 Edge 或 Chrome 打开。'); }

const shared = readSharedState();
if (!shared) {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey));
    state = settings(saved);
    if (saved && saved.appearance !== 2) state.theme = 'rose';
  }
  catch { state = { ...defaults }; }
}
renderSettings();
const initialAlbum = photos;
renderAlbum();
if (shared && photos.length) setMode(true);
if (!shared) albumStorage().then(saved => {
  if (photos === initialAlbum) { photos = saved; renderAlbum(); }
}).catch(() => notify('本地照片相册暂不可用'));
initCanvasControls();
pressing('rotate', Boolean(scene?.auto));

bind('edit', () => {
  $('edit-to').value = state.to;
  $('edit-title').value = state.title;
  $('edit-note').value = state.note;
  $('editor').showModal();
});
bind('restore', () => {
  $('edit-to').value = defaults.to;
  $('edit-title').value = defaults.title;
  $('edit-note').value = defaults.note;
});
$('blessing-form').addEventListener('submit', event => {
  event.preventDefault();
  state = settings({ to: $('edit-to').value.trim(), title: $('edit-title').value.trim(), note: $('edit-note').value.trim(), theme: state.theme });
  renderSettings(true);
  $('editor').close();
});
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
$('photo-focus').addEventListener('close', () => { photoHeld = false; });
for (const button of document.querySelectorAll('button[data-theme]')) button.addEventListener('click', () => {
  state.theme = button.dataset.theme;
  renderSettings(true);
});

bind('photos', () => $('album').showModal());
bind('add-photos', () => $('photo-files').click());
bind('demo-photos', () => {
  if (uploadPending) return;
  const additions = demoPhotos().filter(photo => !photos.some(existing => existing.name === photo.name));
  changeAlbum([...photos, ...additions].slice(0, MAX_PHOTOS));
});
$('photo-files').addEventListener('change', async event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (!files.length || uploadPending) return;
  const slots = MAX_PHOTOS - photos.length;
  if (!slots) return notify('相册已满，可先移除一张照片');
  uploadPending = true;
  $('add-photos').disabled = true;
  try {
    const result = await Promise.allSettled(files.slice(0, slots).map(preparePhoto));
    const additions = result.filter(item => item.status === 'fulfilled').map(item => item.value);
    await changeAlbum([...photos, ...additions].slice(0, MAX_PHOTOS));
    if (additions.length < files.length) notify(`已添加 ${additions.length} 张，部分图片无法读取或超过相册容量`);
  } finally { uploadPending = false; $('add-photos').disabled = false; }
});

bind('share', () => { $('sharing').showModal(); updateShare(); });
bind('photo-link', async () => {
  $('photo-link').disabled = true;
  try { await updateShare(await photoPreviews(photos, 210, 0.53)); }
  catch { notify('照片预览生成失败，仍可保存完整作品'); }
  finally { $('photo-link').disabled = !photos.length; }
});
bind('copy', async () => {
  try { await navigator.clipboard.writeText($('share-link').value); notify('已复制祝福链接'); }
  catch { $('share-link').select(); notify('请复制已选中的链接'); }
});
bind('export', () => download(new Blob([JSON.stringify({ version: 1, settings: state, photos })], { type: 'application/json' }), 'winter-signal.json'));
bind('import', () => $('import-file').click());
$('import-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 14_000_000) throw new Error('作品文件过大');
    const record = JSON.parse(await file.text());
    if (record?.version !== 1 || !record.settings) throw new Error('请选择本应用保存的作品文件');
    const imported = validateAlbum(record.photos);
    state = settings(record.settings);
    renderSettings(true);
    await changeAlbum(imported);
    $('sharing').close();
    if (photos.length) setMode(true);
    notify('已导入作品');
  } catch (error) { notify(error instanceof SyntaxError ? '这个文件无法作为作品导入' : error.message); }
});

setupMusic(notify);

const camera = new GestureCamera($('video'), {
  label: value => { if ($('gesture-label').textContent !== value) $('gesture-label').textContent = value; },
  mode: scattered => { if (!document.querySelector('dialog[open]')) setMode(scattered); },
  fireworks: () => { fireworksEnabled = true; restartFireworks(); },
  release: () => { if (photoHeld && $('photo-focus').open) $('photo-focus').close(); },
  pinch: pose => {
    if (document.querySelector('dialog[open]')) return;
    const index = nearestPhoto((1 - pose.x) * canvas.clientWidth, pose.y * canvas.clientHeight);
    if (index >= 0) focusPhoto(index, true);
    else scene?.spark(1 - pose.x, pose.y);
  },
  move: (x, y, zoom) => {
    if (document.querySelector('dialog[open]')) return;
    scene?.rotate(Math.max(-0.2, Math.min(0.2, x * 3.1)), y * 1.8);
    if (Math.abs(zoom - 1) > 0.028) scene?.magnify(Math.max(0.96, Math.min(1.04, Math.pow(zoom, 0.51))));
  },
  track: pose => {
    $('reticle').hidden = !pose;
    if (!pose) return;
    $('reticle').style.left = `${(1 - pose.x) * 100}%`;
    $('reticle').style.top = `${pose.y * 100}%`;
  },
  closed: () => {
    pressing('camera', false);
    $('camera-panel').hidden = $('reticle').hidden = true;
  },
  error: (error, stage) => {
    $('camera-panel').hidden = false;
    $('video').hidden = true;
    $('camera-preview').hidden = true;
    const errors = {
      NotAllowedError: '摄像头访问未获允许。请在浏览器的站点权限里允许摄像头，再点「手势」。',
      SecurityError: '当前浏览器限制了摄像头，请在 Safari 或 Chrome 打开。',
      NotFoundError: '没有找到可用的摄像头。',
      NotReadableError: '摄像头无法读取，请关闭占用摄像头的应用后重试。',
    };
    $('gesture-label').textContent = stage === 'model' ? (/^手势/.test(error.message) ? error.message : '手势模型没能运行。请刷新重试，或用 Safari 或 Chrome 打开。')
      : errors[error.name] || error.message;
    console.warn('Gesture camera:', stage, error);
  },
});
bind('camera', () => {
  if (camera.running) { camera.stop(); return; }
  pressing('camera', true);
  $('camera-panel').hidden = false;
  $('video').hidden = false;
  $('video').classList.remove('preview-collapsed');
  $('camera-preview').hidden = false;
  $('camera-preview').setAttribute('aria-expanded', 'true');
  $('camera-preview').textContent = '收起预览';
  camera.start();
});
bind('camera-off', () => camera.stop());
bind('camera-preview', () => {
  const hidden = $('video').classList.toggle('preview-collapsed');
  $('camera-preview').setAttribute('aria-expanded', String(!hidden));
  $('camera-preview').textContent = hidden ? '展开预览' : '收起预览';
});
window.addEventListener('pagehide', () => camera.stop());

bind('mode', () => setMode(!scene?.scattered));
bind('replay', () => { setMode(false); restartFireworks(); scene?.replay(); });
bind('rotate', () => { if (scene) { scene.auto = !scene.auto; pressing('rotate', scene.auto); } });
bind('reset', () => scene?.reset());
bind('save', snapshot);
function showDock(visible) {
  document.querySelector('.dock').hidden = !visible;
  document.querySelector('.themes').hidden = !visible;
  document.querySelector('.tools').open = false;
  $('show-dock').hidden = visible;
  if (visible) $('mode').focus();
  else $('show-dock').focus();
}
bind('hide-dock', () => showDock(false));
bind('show-dock', () => showDock(true));
bind('fullscreen', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
      if (matchMedia('(pointer: coarse) and (orientation: portrait)').matches) {
        await screen.orientation?.lock?.('landscape').catch(() => {});
      }
    }
    else notify('当前浏览器未提供全屏模式');
  } catch { notify('当前浏览器未允许全屏'); }
});
$('quality').addEventListener('change', event => scene?.setQuality(event.target.value));
const shortcuts = { x: 'mode', i: 'replay', r: 'reset', f: 'fullscreen', s: 'save', ' ': 'rotate' };
window.addEventListener('keydown', event => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
  const key = event.key.toLowerCase();
  if (key === 'h') {
    showDock(!$('show-dock').hidden);
  } else if (key === 'g') {
    if (photos.length) { setMode(true); focusPhoto(nearestPhoto()); }
    else $('photos').click();
  } else if (shortcuts[key]) {
    if (key === ' ' && /^(BUTTON|SUMMARY)$/.test(event.target.tagName)) return;
    event.preventDefault();
    $(shortcuts[key]).click();
  }
});
