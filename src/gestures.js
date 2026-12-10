const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

function bounded(promise, signal, ms, message, dispose) {
  return new Promise((resolve, reject) => {
    let expired = false;
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', cancel); };
    const cancel = () => {
      expired = true;
      finish();
      reject(new DOMException('Camera session closed', 'AbortError'));
    };
    const timer = setTimeout(() => {
      expired = true;
      finish();
      reject(new Error(message));
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    promise.then(value => {
      if (expired) { dispose?.(value); return; }
      finish();
      resolve(value);
    }, error => { finish(); reject(error); });
  });
}

async function fetchGestureAsset(url, signal, timeoutMs, name, cache = 'default') {
  const transfer = new AbortController();
  const stop = () => transfer.abort();
  const timer = setTimeout(stop, timeoutMs);
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  try {
    const response = await fetch(url, { signal: transfer.signal, cache });
    if (!response.ok) throw new Error(`${name}下载失败（HTTP ${response.status}）。`);
    return await response.arrayBuffer();
  } catch (error) {
    if (transfer.signal.aborted && !signal.aborted) throw new Error(`${name}下载停滞。请切换网络后重试。`);
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}

const downloadedParts = new Map();

async function downloadGestureAsset(binary, directory, name, signal, label) {
  label(`正在下载${name}…`);
  if (typeof DecompressionStream !== 'function') {
    return fetchGestureAsset(binary, signal, 120_000, name);
  }
  const index = await fetchGestureAsset(new URL('index.json', directory), signal, 30_000, name);
  const sizes = JSON.parse(new TextDecoder().decode(index));
  if (!downloadedParts.has(directory.href)) downloadedParts.set(directory.href, []);
  const completed = downloadedParts.get(directory.href);
  for (let part = 0; part < sizes.length; part++) {
    if (completed[part]?.byteLength === sizes[part]) continue;
    const progress = Math.floor(part * 100 / sizes.length);
    label(`正在下载${name} · ${progress}%`);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const bytes = await fetchGestureAsset(new URL(`${part}.bin`, directory), signal, 30_000, name, attempt ? 'reload' : 'default');
        if (bytes.byteLength !== sizes[part]) throw new Error(`${name}分片不完整。`);
        completed[part] = bytes;
        break;
      } catch (error) {
        if (signal.aborted) throw error;
        if (attempt === 2) throw new Error(`${name}有部分没下完。再点「手势」可从已下载的位置继续。`);
        label(`${name}已下载 ${progress}%，正在重试当前分片…`);
      }
    }
  }
  const packed = new Blob(completed.slice(0, sizes.length));
  return new Response(packed.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export function readPose(points, wasPinched, aspect = 1) {
  const hand = points.map(({ x, y, z = 0 }) => ({ x: x * aspect, y, z: z * aspect }));
  const palm = Math.max(gap(hand[0], hand[9]), 0.015);
  const extended = fingers.map(([base, middle, tip]) => {
    const a = hand[base], b = hand[middle], c = hand[tip];
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) + (b.z - a.z) * (c.z - b.z);
    return dot > gap(a, b) * gap(b, c) * 0.52 && gap(c, hand[0]) > palm * 1.13;
  });
  const count = extended.filter(Boolean).length;
  const thumbGap = gap(hand[4], hand[8]) / palm;
  const reaching = gap(hand[8], hand[0]) >= palm * 0.95 && gap(hand[8], hand[5]) >= palm * 0.42;
  const pinched = thumbGap < (wasPinched ? 0.43 : 0.33) && (wasPinched || reaching || count > 0);
  const sign = count === 4 ? 'open' : count === 0 && !pinched ? 'fist'
    : extended[0] && extended.slice(0, count).every(Boolean) ? String(count) : '';
  return { sign, pinched: pinched && sign !== 'fist', x: (points[4].x + points[8].x) / 2, y: (points[4].y + points[8].y) / 2, center: points[9], palm };
}

export class GestureCamera {
  constructor(video, events) {
    this.video = video;
    this.events = events;
    this.session = 0;
    this.running = false;
    this.scanInterval = matchMedia('(pointer: coarse)').matches ? 88 : 55;
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.stream && video.paused) video.play().catch(() => {});
    });
  }

  async start() {
    const session = ++this.session;
    this.running = true;
    let stage = 'capture';
    try {
      if (!window.isSecureContext) throw new Error('请用 HTTPS 网页打开，手机才能访问摄像头。');
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前浏览器没有提供摄像头访问。请在 Safari 或 Chrome 打开。');
      this.events.label('请允许浏览器使用前置摄像头…');
      const mobile = this.scanInterval > 55;
      const constraints = { facingMode: { ideal: 'user' }, width: { ideal: mobile ? 480 : 640 }, height: { ideal: mobile ? 360 : 480 } };
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false }); }
      catch (error) {
        if (error.name !== 'OverconstrainedError' || session !== this.session) throw error;
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      if (session !== this.session) return stream.getTracks().forEach(track => track.stop());
      this.stream = stream;
      this.video.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (this.session === session) this.fail(new Error('摄像头已断开'));
      });
      stage = 'preview';
      await this.video.play();
      if (session !== this.session) return;
      stage = 'model';
      const controller = new AbortController();
      this.modelLoad = controller;
      const { signal } = controller;
      const root = new URL('./vision/', document.baseURI);
      const wasmRoot = new URL('wasm/', root);
      const label = value => this.events.label(value);
      const [model, { FilesetResolver, HandLandmarker }] = await Promise.all([
        downloadGestureAsset(new URL('hand_landmarker.task', root), new URL('parts-v1/', root), '手势模型', signal, label),
        bounded(import('@mediapipe/tasks-vision'), signal, 30_000, '手势运行库下载超时。请切换网络后重试。'),
      ]);
      const options = {
        baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate: 'CPU' },
        runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.45, minHandPresenceConfidence: 0.45,
      };
      const simd = await bounded(FilesetResolver.isSimdSupported(), signal, 2500, '运行库检测超时。').catch(error => {
        if (signal.aborted) throw error;
        return false;
      });
      const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
      const loadRuntime = async fast => {
        const prefix = fast ? 'vision_wasm_internal' : 'vision_wasm_nosimd_internal';
        const name = fast || appleMobile ? '手势运行库' : '手势兼容运行库';
        const binary = await downloadGestureAsset(new URL(`${prefix}.wasm`, wasmRoot),
          new URL(`${prefix}-parts-v1/`, wasmRoot), name, signal, label);
        return { binary, loader: new URL(`${prefix}.js`, wasmRoot).href };
      };
      const initialize = async ({ binary, loader }) => {
        if (signal.aborted) throw signal.reason;
        label('正在启动手势识别…');
        const wasmBinaryPath = URL.createObjectURL(new Blob([binary], { type: 'application/wasm' }));
        try {
          return await bounded(HandLandmarker.createFromOptions({ wasmLoaderPath: loader, wasmBinaryPath }, options),
            signal, 45_000, '手势运行库已下载，但识别启动超时。请用 Safari 或 Chrome 重试。', task => task.close());
        } finally {
          URL.revokeObjectURL(wasmBinaryPath);
        }
      };
      const fast = simd && !appleMobile;
      const runtime = await loadRuntime(fast);
      const recognizer = await initialize(runtime).catch(async error => {
        if (signal.aborted || !fast) throw error;
        return initialize(await loadRuntime(false));
      });
      if (session !== this.session) return recognizer.close();
      this.recognizer = recognizer;
      this.lastScan = 0;
      this.lastVideoTime = -1;
      this.lastFrame = performance.now();
      this.previewStalled = false;
      this.pose = null;
      this.stable = '';
      this.candidate = '';
      this.countdown = [];
      this.events.label('请把手放进画面');
      this.request = requestAnimationFrame(time => this.scan(time));
    } catch (error) {
      if (session === this.session) this.fail(error, stage);
    }
  }

  stop() {
    this.session++;
    this.running = false;
    this.modelLoad?.abort();
    this.modelLoad = null;
    cancelAnimationFrame(this.request);
    this.stream?.getTracks().forEach(track => track.stop());
    this.recognizer?.close();
    this.stream = this.recognizer = null;
    this.video.srcObject = null;
    this.events.release();
    this.events.closed();
  }

  fail(error, stage = 'capture') {
    this.stop();
    this.events.error(error, stage);
  }

  scan(time) {
    if (!this.recognizer) return;
    try {
      if (time - this.lastScan >= this.scanInterval && this.lastVideoTime !== this.video.currentTime && this.video.readyState >= 2) {
        this.lastVideoTime = this.video.currentTime;
        this.lastScan = time;
        this.lastFrame = time;
        if (this.previewStalled) {
          this.previewStalled = false;
          this.events.label('请把手放进画面');
        }
        this.update(this.recognizer.detectForVideo(this.video, time).landmarks[0], time);
      } else if (!this.previewStalled && !document.hidden && time - this.lastFrame > 3200) {
        this.previewStalled = true;
        this.update(null, time);
        this.events.label('摄像头画面暂停。请保持此页面打开，或关闭手势后重新开启。');
      }
      this.request = requestAnimationFrame(next => this.scan(next));
    } catch (error) {
      this.fail(error, 'model');
    }
  }

  update(landmarks, time) {
    const old = this.pose;
    if (!landmarks) {
      if (old?.pinched) this.events.release();
      this.pose = null;
      this.stable = this.candidate = '';
      this.events.track(null);
      this.events.label('请把手放进画面');
      return;
    }
    const pose = readPose(landmarks, old?.pinched, this.video.videoWidth / this.video.videoHeight || 1);
    this.pose = pose;
    this.events.track(pose);
    if (pose.pinched && !old?.pinched) this.events.pinch(pose);
    if (!pose.pinched && old?.pinched) this.events.release();
    if (old && !old.pinched && !pose.pinched) {
      this.events.move(old.center.x - pose.center.x, pose.center.y - old.center.y, pose.palm / old.palm);
    }
    const sign = pose.pinched ? 'pinch' : pose.sign;
    if (sign !== this.candidate) {
      this.candidate = sign;
      this.candidateSince = time;
    }
    if (sign === this.stable || time - this.candidateSince < 145) return;
    this.stable = sign;
    const labels = { open: '张掌 · 星云', fist: '握拳 · 成树', pinch: '捏合', 3: '倒数 · 3', 2: '倒数 · 2', 1: '倒数 · 1' };
    this.events.label(labels[sign] || '手势已连接');
    if (sign === 'open' || sign === 'fist') this.events.mode(sign === 'open');
    if (sign === '3') this.countdown = [time];
    if (sign === '2' && this.countdown.length === 1 && time - this.countdown[0] < 4000) this.countdown.push(time);
    if (sign === '1' && this.countdown.length === 2 && time - this.countdown[1] < 4000) {
      this.countdown = [];
      this.events.fireworks();
    }
  }
}
