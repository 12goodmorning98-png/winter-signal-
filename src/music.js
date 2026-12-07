import { localMedia } from './media-storage.js';

const defaultName = 'We Wish You a Merry Christmas';

async function hasMp3Frame(file) {
  const header = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  const tagged = header[0] === 73 && header[1] === 68 && header[2] === 51 && header.length === 10;
  const offset = tagged ? 10 + ((header[6] & 127) << 21) + ((header[7] & 127) << 14) + ((header[8] & 127) << 7) + (header[9] & 127) : 0;
  const bytes = new Uint8Array(await file.slice(offset, offset + 65_536).arrayBuffer());
  for (let index = 0; index < bytes.length - 3; index++) {
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    if (bytes[index] === 255 && (second & 224) === 224 && (second & 24) !== 8 &&
        (second & 6) === 2 && (third >> 4) !== 15 && (third & 12) !== 12) return true;
  }
  return false;
}

function verifyPlayback(url) {
  return new Promise((resolve, reject) => {
    const probe = new Audio();
    const finish = valid => {
      clearTimeout(timeout);
      probe.onloadedmetadata = probe.onerror = null;
      probe.removeAttribute('src');
      probe.load();
      if (valid) resolve();
      else reject(new Error('这首 MP3 无法播放，请换一个文件。'));
    };
    const timeout = setTimeout(() => finish(false), 8000);
    probe.onloadedmetadata = () => finish(probe.duration > 0);
    probe.onerror = () => finish(false);
    probe.preload = 'metadata';
    probe.src = url;
  });
}

export function setupMusic(notify) {
  const get = id => document.getElementById(id);
  const audio = get('sound');
  const play = get('music');
  const dialog = get('music-dialog');
  const picker = get('music-file');
  const upload = get('music-upload');
  const restore = get('music-restore');
  const feedback = get('music-feedback');
  const bundledUrl = audio.getAttribute('src');
  let customUrl = null;
  let changed = false;
  let autoplayPending = true;
  audio.volume = 0.36;

  function playAudio() {
    return audio.play().catch(error => {
      if (error.name !== 'AbortError') {
        const message = error.name === 'NotAllowedError' ? '点「音乐」继续播放。' : '音乐播放失败，请重试。';
        if (dialog.open) feedback.textContent = message;
        else notify(message);
      }
    });
  }

  function setTrack(track, url = null) {
    const wasPlaying = !audio.paused;
    const previous = customUrl;
    customUrl = url;
    audio.src = url ?? bundledUrl;
    if (previous) URL.revokeObjectURL(previous);
    get('music-track').textContent = track ? `当前音乐：${track.name}` : `默认音乐：${defaultName}`;
    restore.disabled = !track;
    if (wasPlaying) playAudio();
  }

  function setBusy(busy) {
    upload.disabled = busy;
    restore.disabled = busy || !customUrl;
  }

  function stopAutoplay() {
    autoplayPending = false;
    document.removeEventListener('click', startOnInteraction);
    document.removeEventListener('keydown', startOnInteraction);
  }

  function tryAutoplay() {
    if (!autoplayPending) return;
    audio.play().catch(error => {
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') stopAutoplay();
    });
  }

  function startOnInteraction(event) {
    if (!event.isTrusted || play.contains(event.target)) return;
    tryAutoplay();
  }

  document.addEventListener('click', startOnInteraction);
  document.addEventListener('keydown', startOnInteraction);
  audio.addEventListener('playing', () => {
    stopAutoplay();
    play.setAttribute('aria-pressed', 'true');
  });
  audio.addEventListener('pause', () => play.setAttribute('aria-pressed', 'false'));
  play.addEventListener('click', () => {
    stopAutoplay();
    if (audio.paused) playAudio();
    else audio.pause();
  });
  get('music-options').addEventListener('click', () => dialog.showModal());
  upload.addEventListener('click', () => picker.click());
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    changed = true;
    setBusy(true);
    feedback.textContent = '正在检查 MP3 文件…';
    let unclaimed = null;
    try {
      if (!/\.mp3$/i.test(file.name) || !(await hasMp3Frame(file))) throw new Error('请选择 MP3 格式的音乐文件。');
      unclaimed = URL.createObjectURL(file);
      await verifyPlayback(unclaimed);
      const track = { name: file.name, blob: file };
      setTrack(track, unclaimed);
      unclaimed = null;
      try {
        await localMedia('audio', 'background', track);
        feedback.textContent = '已换成你的 MP3，这首歌会在当前浏览器保留。';
      } catch {
        feedback.textContent = '已更换音乐，浏览器空间不足时只能在本次页面使用。';
      }
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      if (unclaimed) URL.revokeObjectURL(unclaimed);
      setBusy(false);
    }
  });

  restore.addEventListener('click', async () => {
    changed = true;
    setTrack(null);
    setBusy(true);
    try {
      await localMedia('audio', 'background', null);
      feedback.textContent = '已恢复默认音乐。';
    } catch {
      feedback.textContent = '本页已恢复默认音乐，刷新后可能仍使用此前保存的 MP3。';
    } finally { setBusy(false); }
  });

  get('music-track').textContent = `默认音乐：${defaultName}`;
  localMedia('audio', 'background').then(track => {
    if (!changed && track?.blob instanceof Blob && typeof track.name === 'string') setTrack(track, URL.createObjectURL(track.blob));
  }).catch(() => {}).finally(tryAutoplay);
}
