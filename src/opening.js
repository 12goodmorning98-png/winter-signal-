import * as THREE from 'three';

const TAU = Math.PI * 2;
const smooth = THREE.MathUtils.smoothstep;

export const OPENING_SECONDS = 8.4;

function lightTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.14, 'rgba(255,255,255,.88)');
  glow.addColorStop(0.36, 'rgba(255,255,255,.31)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function box(parent, color, size, position) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color }));
  mesh.position.set(...position);
  parent.add(mesh);
}

function giftBox() {
  const gift = new THREE.Group();
  gift.position.set(0, -2.97, 0.62);
  gift.rotation.y = -0.38;
  box(gift, '#743c5b', [0.48, 0.33, 0.45], [0, 0.165, 0]);
  box(gift, '#ddb28c', [0.066, 0.331, 0.453], [0, 0.166, 0]);
  box(gift, '#b88566', [0.482, 0.331, 0.067], [0, 0.166, 0]);
  const lid = new THREE.Group();
  lid.position.set(0, 0.32, -0.225);
  box(lid, '#a85d7b', [0.52, 0.09, 0.49], [0, 0.045, 0.225]);
  box(lid, '#f5cba4', [0.077, 0.092, 0.492], [0, 0.046, 0.225]);
  box(lid, '#eab38e', [0.522, 0.092, 0.072], [0, 0.046, 0.225]);
  for (const direction of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.014, 8, 24), new THREE.MeshBasicMaterial({ color: '#ffd8b2' }));
    loop.position.set(direction * 0.07, 0.13, 0.23);
    loop.scale.set(1, 0.52, 1);
    loop.rotation.z = direction * 0.43;
    lid.add(loop);
  }
  gift.add(lid);
  return { gift, lid };
}

function heartPoints(map) {
  const count = 1150;
  const dots = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    const a = Math.random() * TAU;
    const fill = 0.48 + 0.52 * Math.sqrt(Math.random());
    dots[index * 3] = 0.024 * 16 * Math.sin(a) ** 3 * fill;
    dots[index * 3 + 1] = 0.023 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2) * fill;
    dots[index * 3 + 2] = (Math.random() - 0.5) * 0.095;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dots, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({
    color: '#ffc1de', map, size: 2.05, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}

function spiralPoint(progress, out) {
  const radius = THREE.MathUtils.lerp(0.16, 2.60, Math.sin(Math.PI * progress) ** 1.4) * (1 - progress * 0.34);
  const angle = -Math.PI * 0.4 + TAU * 2.5 * progress;
  return out.set(Math.cos(angle) * radius, -2.70 + 6.15 * progress, Math.sin(angle) * radius);
}

export class Opening {
  constructor(world) {
    const map = lightTexture();
    const gift = giftBox();
    this.gift = gift.gift;
    this.lid = gift.lid;
    this.trailPositions = new Float32Array(180 * 3);
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    this.trail = new THREE.Points(trailGeometry, new THREE.PointsMaterial({ color: '#ffaad7', map, size: 2.8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.trail.frustumCulled = false;
    const sprite = (color) => new THREE.Sprite(new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.head = sprite('#ffe2f0');
    this.halo = sprite('#d879aa');
    this.halo.position.set(0, -2.85, 0);
    this.halo.scale.set(7.9, 1.05, 1);
    this.heart = heartPoints(map);
    this.heart.position.set(0, 3.88, 0);
    this.point = new THREE.Vector3();
    world.add(this.gift, this.halo, this.trail, this.head, this.heart);
  }

  update(seconds, scatter, time, heading) {
    const focus = 1 - scatter;
    const rise = smooth(seconds, 1.05, 4.75);
    const front = this.head.position;
    this.gift.visible = focus > 0.11;
    this.lid.rotation.x = -1.02 * smooth(seconds, 0.5, 1.55);
    this.halo.material.opacity = focus * (0.29 * smooth(seconds, 0.3, 1.1) + 0.20 * smooth(seconds, 4.2, 6.0));
    this.head.visible = seconds < 5.3 && focus > 0.04;
    this.trail.visible = rise > 0 && seconds < 5.3 && focus > 0.04;
    if (this.head.visible) {
      spiralPoint(rise, front);
      this.head.material.opacity = focus * smooth(seconds, 0.38, 1) * (1 - smooth(seconds, 4.65, 5.3));
      this.head.scale.setScalar(0.8 + 0.43 * Math.sin(Math.PI * rise));
    }
    if (this.trail.visible) {
      const fade = 1 - smooth(seconds, 4.35, 5.3);
      for (let index = 0; index < this.trailPositions.length; index += 3) {
        const tail = (index / this.trailPositions.length) * Math.min(0.34, rise);
        spiralPoint(Math.max(0, rise - tail), this.point);
        this.point.toArray(this.trailPositions, index);
      }
      this.trail.geometry.attributes.position.needsUpdate = true;
      this.trail.material.opacity = focus * fade * 0.87;
    }
    this.heart.visible = seconds > 6.75 && focus > 0.035;
    this.heart.rotation.y = -heading + Math.sin(time * 0.75) * 0.22;
    this.heart.scale.setScalar(1 + 0.053 * Math.sin(time * 3.2));
    this.heart.material.opacity = focus * smooth(seconds, 6.75, 7.95) * 0.86;
  }
}
