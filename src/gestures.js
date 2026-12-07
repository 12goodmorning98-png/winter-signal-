const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

export function readPose(points, wasPinched) {
  const palm = Math.max(gap(points[0], points[9]), 0.015);
  const extended = fingers.map(([base, middle, tip]) => {
    const a = points[base], b = points[middle], c = points[tip];
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) + (b.z - a.z) * (c.z - b.z);
    return dot > gap(a, b) * gap(b, c) * 0.58 && gap(c, points[0]) > palm * 1.14;
  });
  const count = extended.filter(Boolean).length;
  const pinched = gap(points[4], points[8]) / palm < (wasPinched ? 0.42 : 0.32);
  const sign = count === 4 ? 'open' : count === 0 && gap(points[4], points[8]) > palm * 0.19 ? 'fist'
    : extended[0] && extended.slice(0, count).every(Boolean) ? String(count) : '';
  return { sign, pinched: pinched && sign !== 'fist', x: (points[4].x + points[8].x) / 2, y: (points[4].y + points[8].y) / 2, center: points[9], palm };
}

export class GestureCamera {
  constructor(video, events) {
    this.video = video;
    this.events = events;
    this.session = 0;
    this.running = false;
  }

  async start() {
    const session = ++this.session;
    this.running = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('请用本机地址或 HTTPS 打开以启用摄像头');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      if (session !== this.session) return stream.getTracks().forEach(track => track.stop());
      this.stream = stream;
      this.video.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (this.session === session) this.fail(new Error('摄像头已断开'));
      });
      await this.video.play();
      const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
      const root = new URL('./vision/', document.baseURI);
      const files = await FilesetResolver.forVisionTasks(new URL('wasm', root).href);
      if (session !== this.session) return;
      const recognizer = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('hand_landmarker.task', root).href, delegate: 'CPU' },
        runningMode: 'VIDEO', numHands: 1,
      });
      if (session !== this.session) return recognizer.close();
      this.recognizer = recognizer;
      this.lastScan = 0;
      this.lastVideoTime = -1;
      this.pose = null;
      this.stable = '';
      this.candidate = '';
      this.countdown = [];
      this.events.label('请把手放进画面');
      this.request = requestAnimationFrame(time => this.scan(time));
    } catch (error) {
      if (session === this.session) this.fail(error);
    }
  }

  stop() {
    this.session++;
    this.running = false;
    cancelAnimationFrame(this.request);
    this.stream?.getTracks().forEach(track => track.stop());
    this.recognizer?.close();
    this.stream = this.recognizer = null;
    this.video.srcObject = null;
    this.events.release();
    this.events.closed();
  }

  fail(error) {
    this.stop();
    this.events.error(error);
  }

  scan(time) {
    if (!this.recognizer) return;
    try {
      if (time - this.lastScan >= 55 && this.lastVideoTime !== this.video.currentTime && this.video.readyState >= 2) {
        this.lastVideoTime = this.video.currentTime;
        this.lastScan = time;
        this.update(this.recognizer.detectForVideo(this.video, time).landmarks[0], time);
      }
      this.request = requestAnimationFrame(next => this.scan(next));
    } catch (error) {
      this.fail(error);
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
    const pose = readPose(landmarks, old?.pinched);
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
