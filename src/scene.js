import * as THREE from 'three';
import { SceneBloom } from './bloom.js';
import { Opening, OPENING_SECONDS } from './opening.js';

const TAU = Math.PI * 2;
const mix = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const random = (min, max) => mix(min, max, Math.random());
const warmFireworks = ['#ffc078', '#ffda9e', '#ff9b70', '#f6aa98', '#ffe5b0'];
const particleCounts = { low: 52000, medium: 116000, high: 168000 };

export const palettes = {
  rose: { base: '#a579a0', light: '#fff6f5', jewel: '#ff85b8', accent: '#ffd0e5' },
  ember: { base: '#bf7858', light: '#ffc078', jewel: '#f67f9c', accent: '#ffbd83' },
  frost: { base: '#518fc8', light: '#c2f2ff', jewel: '#b8a2fa', accent: '#9bddfa' },
  pine: { base: '#3b9d7b', light: '#ffe2a7', jewel: '#b2fbd5', accent: '#92dfbc' },
  plum: { base: '#895ab1', light: '#f7bdfb', jewel: '#a7aaff', accent: '#e6a4ff' },
};

function makeConstellation(count) {
  const positions = new Float32Array(count * 3);
  const stars = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    const offset = index * 3;
    const group = Math.random();
    const height = 1 - Math.pow(Math.random(), 0.79);
    let angle = random(0, TAU);
    const taper = Math.pow(1 - height, 1.04) * 2.99;
    const tier = (height * 8.35 + 0.12) % 1;
    const branch = 0.74 + 0.26 * Math.pow(1 - tier, 0.6);
    const lobes = 1 + 0.056 * Math.cos(angle * 5 + height * 34) + 0.028 * Math.cos(angle * 13 - height * 54);
    let radius = taper * branch * lobes * Math.pow(Math.random(), 0.22);
    let y = -2.61 + height * 6.15 + random(-0.075, 0.075) * (0.3 + 0.7 * (1 - height));
    let style = random(0.19, 0.71);
    if (group > 0.79 && group < 0.91) {
      angle = height * TAU * 5.25 + random(-0.13, 0.13);
      radius = taper * (0.86 + 0.1 * Math.pow(1 - tier, 0.6)) + random(-0.13, 0.13);
      y += random(-0.12, 0.12);
      style = random(0.72, 1);
    } else if (group >= 0.91) {
      radius = 4.7 * Math.pow(Math.random(), 1.2);
      radius = Math.round(radius * 5) / 5 + random(-0.09, 0.09);
      y = random(-2.98, -2.78);
      style = random(0.01, 0.16);
    }
    positions.set([Math.cos(angle) * radius, y, Math.sin(angle) * radius], offset);
    const orbit = 0.18 + Math.pow(Math.random(), 0.72) * 5.15;
    const arm = Math.floor(random(0, 4)) * TAU / 4 + orbit * 0.93 + random(-0.85, 0.85);
    stars.set([Math.cos(arm) * orbit, random(-1, 1) * (0.45 + orbit * 0.18), Math.sin(arm) * orbit * 0.68], offset);
    seeds.set([Math.random(), random(0.65, 1.5), style], offset);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('nebula', new THREE.BufferAttribute(stars, 3));
  geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 3));
  return geometry;
}

const vertex = `
  attribute vec3 nebula;
  attribute vec3 seed;
  uniform float time, scatter, intro, ratio, ribbon;
  uniform vec3 base, light, jewel;
  varying vec3 tint;
  varying float strength;
  varying float halo;
  varying float flash;
  void main() {
    float rise = clamp((position.y+2.95)/6.45, 0., 1.);
    float reveal = smoothstep(rise*0.74, rise*0.74+0.23, intro);
    vec3 tree = position;
    float turn = (1.-reveal)*2.3;
    tree.xz = mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*tree.xz;
    tree.xz *= mix(0.22,1.,reveal);
    tree.y = mix(-2.95,tree.y,reveal);
    float band = step(0.72,seed.z);
    float ribbonReveal = smoothstep(rise*0.77,rise*0.77+0.2,ribbon);
    vec3 p = mix(tree, nebula, scatter);
    p.y += sin(time*0.48+seed.x*35.)*(0.026+scatter*0.17);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
    float pulse = 0.5 + 0.5*sin(seed.x*131.+time*(0.82+seed.y));
    float glint = 0.69 + 0.31*pulse;
    flash = smoothstep(.968,1.,seed.x)*pow(pulse,5.)*mix(1.,.55,scatter);
    halo = max(band*0.53, smoothstep(0.84,1.,seed.x)*0.84);
    gl_PointSize = ratio * (1.88+2.82*pow(seed.x,8.)+1.5*band+flash*10.) * mix(0.74,1.,glint);
    float silhouette = (1.-smoothstep(0.78,0.99,rise))*0.44+0.56;
    float ground = 1.-step(0.18,seed.z);
    strength = mix(reveal*mix(1.,ribbonReveal,band),1.,scatter) * (0.47+0.53*glint) * mix(0.67,0.73,band) * mix(silhouette,0.53,ground);
    strength *= 1. - 0.32 * smoothstep(0.69,0.95,rise) * (1. - scatter);
    tint = mix(base, light, clamp(seed.z*0.75+seed.x*0.52,0.,1.));
    tint = mix(tint,mix(jewel,light,0.22),band*0.89 + (1.-band)*smoothstep(0.80,1.,seed.x)*0.34);
  }`;

const fragment = `
  varying vec3 tint;
  varying float strength;
  varying float halo;
  varying float flash;
  void main() {
    vec2 st = abs(gl_PointCoord-0.5)*2.;
    float d = length(st);
    float rays = exp(-min(st.x,st.y)*34.) * exp(-d*4.4) * flash * 0.78;
    float core = (exp(-d*d*10.2)+halo*exp(-d*d*3.5)*0.53+rays)*(1.-smoothstep(.63,1.,d));
    gl_FragColor = vec4(tint,core*strength);
    #include <colorspace_fragment>
  }`;

function starTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(128, 128, 0, 128, 128, 127);
  glow.addColorStop(0, '#fffff4');
  glow.addColorStop(0.075, '#fff7d3dd');
  glow.addColorStop(0.24, '#ffbe757b');
  glow.addColorStop(1, '#fb794200');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);
  ctx.beginPath();
  for (let step = 0; step < 8; step++) {
    const angle = step * TAU / 8;
    const radius = step % 2 ? 12 : (step % 4 === 0 ? 60 : 112);
    ctx.lineTo(128 + Math.cos(angle) * radius, 128 + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fillStyle = '#fff4d3ed';
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class WinterScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, preserveDrawingBuffer: true });
    this.bloom = new SceneBloom(this.renderer);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera();
    this.camera.position.z = 20;
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.uniforms = {
      time: { value: 0 }, scatter: { value: 0 }, intro: { value: 0 }, ribbon: { value: 0 }, ratio: { value: 1 },
      base: { value: new THREE.Color() }, light: { value: new THREE.Color() }, jewel: { value: new THREE.Color() },
    };
    this.cloud = new THREE.Points(makeConstellation(particleCounts.high), new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: vertex, fragmentShader: fragment,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.cloud.frustumCulled = false;
    this.world.add(this.cloud);
    this.sparkMap = starTexture();
    this.opening = new Opening(this.world);
    this.projection = new THREE.Vector3();
    const dust = new Float32Array(1290 * 3);
    for (let index = 0; index < dust.length; index += 3) dust.set([random(-17, 17), random(-9, 9), random(-8, 1)], index);
    const dustGeometry = new THREE.BufferGeometry();
    dustGeometry.setAttribute('position', new THREE.BufferAttribute(dust, 3));
    this.dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({ color: '#ead9e4', size: 1.4, transparent: true, opacity: 0, sizeAttenuation: false }));
    this.scene.add(this.dust);
    this.effects = [];
    this.scattered = false;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.auto = !this.reducedMotion.matches;
    this.heading = 0;
    this.tilt = 0;
    this.zoom = 1;
    this.quality = 'medium';
    this.applyTheme('rose', true);
    this.replay();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.renderer.setAnimationLoop(time => this.frame(time));
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    const pixelRatio = Math.min(devicePixelRatio, { low: 0.85, medium: 1.4, high: 2 }[this.quality]);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.bloom.resize(Math.round(width * pixelRatio), Math.round(height * pixelRatio));
    this.uniforms.ratio.value = pixelRatio * (width <= 700 ? 0.92 : 1.16);
    const mobile = width <= 700;
    const vertical = mobile ? Math.max(10.3, 6.6 * height / width) : 10.1;
    const horizontal = vertical * width / height;
    Object.assign(this.camera, { left: -horizontal / 2, right: horizontal / 2, top: vertical / 2, bottom: -vertical / 2, near: 0.1, far: 65 });
    this.camera.updateProjectionMatrix();
    this.world.position.set(mobile ? 0 : horizontal * 0.157, mobile ? vertical * 0.19 : -0.19, 0);
    this.scale = mobile ? Math.min(0.84, horizontal / 8.7) : Math.min(1.10, horizontal / 10.5);
  }

  applyTheme(key, immediate = false) {
    this.theme = Object.fromEntries(['base', 'light', 'jewel'].map(channel => [channel, new THREE.Color(palettes[key][channel])]));
    if (immediate) for (const channel of Object.keys(this.theme)) this.uniforms[channel].value.copy(this.theme[channel]);
  }

  setQuality(quality) {
    this.quality = quality;
    this.cloud.geometry.setDrawRange(0, particleCounts[quality]);
    this.resize();
  }

  replay() { this.started = performance.now(); this.openingComplete = this.reducedMotion.matches; }
  skipOpening() { this.started = performance.now() - OPENING_SECONDS * 1000; }
  reset() { this.heading = 0; this.tilt = 0; this.zoom = 1; }
  rotate(dx, dy) { this.heading += dx; this.tilt = clamp(this.tilt + dy, -0.6, 0.68); }
  magnify(factor) { this.zoom = clamp(this.zoom * factor, 0.65, 1.8); }

  projectOrbit(index, count, clock) {
    const angle = clock * 0.39 + index * TAU / count;
    const depth = Math.sin(angle);
    const view = this.camera.right - this.camera.left;
    const edgePadding = view * 0.092;
    const visibleRadius = this.camera.right - Math.abs(this.world.position.x) - edgePadding;
    const scale = this.world.scale.x;
    const radius = Math.min(4.5 * scale, Math.max(0, visibleRadius));
    const projected = this.projection.set(radius * Math.cos(angle), (0.15 + 1.17 * depth) * scale, 2.75 * depth * scale);
    projected.add(this.world.position).project(this.camera);
    return { x: 50 + 50 * projected.x, y: 50 - 50 * projected.y, depth };
  }

  spark(x, y, large = false) {
    const count = large ? 162 : 37;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const origin = new THREE.Vector3(x * 2 - 1, 1 - 2 * y, 0).unproject(this.camera);
    origin.z = 0;
    for (let index = 0; index < count; index++) {
      const angle = large ? index / count * TAU + random(-0.04, 0.04) : random(0, TAU);
      const speed = large ? (index % 3 === 0 ? random(0.55, 1.3) : random(1.3, 3.65)) : random(0.38, 1.48);
      positions.set([origin.x, origin.y, 0], index * 3);
      velocities.set([Math.cos(angle) * speed, Math.sin(angle) * speed, random(-1, 1)], index * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const color = large ? warmFireworks[Math.floor(Math.random() * warmFireworks.length)] : this.theme.light;
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color, map: this.sparkMap, size: large ? 4.6 : 2.2, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    points.frustumCulled = false;
    this.scene.add(points);
    let trail;
    if (large) {
      const segments = new THREE.BufferGeometry();
      segments.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 6), 3));
      trail = new THREE.LineSegments(segments, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      trail.frustumCulled = false;
      this.scene.add(trail);
    }
    this.effects.push({ points, trail, positions, velocities, age: 0, duration: large ? 2.15 : 1.1 });
  }

  frame(time) {
    const dt = clamp((time - (this.last ?? time)) / 1000, 0, 0.05);
    this.last = time;
    const smooth = 1 - Math.exp(-dt * 5);
    const { uniforms } = this;
    uniforms.time.value = time / 1000;
    uniforms.scatter.value = mix(uniforms.scatter.value, Number(this.scattered), smooth * 0.75);
    const elapsed = this.reducedMotion.matches ? OPENING_SECONDS : (time - this.started) / 1000;
    this.openingComplete = elapsed >= OPENING_SECONDS;
    uniforms.intro.value = clamp((elapsed - 3.25) / 3.5, 0, 1);
    uniforms.ribbon.value = clamp((elapsed - 5.55) / 2.37, 0, 1);
    for (const channel of Object.keys(this.theme)) uniforms[channel].value.lerp(this.theme[channel], smooth);
    if (this.auto) this.heading += dt * (this.openingComplete ? 0.18 : 0.08);
    this.world.rotation.y = mix(this.world.rotation.y, this.heading, smooth);
    this.world.rotation.x = mix(this.world.rotation.x, this.tilt + 0.08 + uniforms.scatter.value * 0.23, smooth);
    this.world.scale.setScalar(mix(this.world.scale.x, this.scale * this.zoom, smooth));
    this.opening.update(elapsed, uniforms.scatter.value, uniforms.time.value, this.world.rotation.y);
    this.dust.material.opacity = 0.13 + 0.44 * uniforms.intro.value;
    this.dust.position.y = this.reducedMotion.matches ? 0 : -0.29 * Math.sin(time * 0.00018);
    for (const effect of this.effects) {
      effect.age += dt;
      const { positions, velocities, points, trail } = effect;
      const trailPositions = trail?.geometry.attributes.position;
      const tail = Math.min(effect.age, 0.11 + effect.age * 0.09);
      for (let index = 0; index < positions.length; index += 3) {
        velocities[index + 1] -= dt * 0.85;
        for (let axis = 0; axis < 3; axis++) {
          const component = index + axis;
          positions[component] += velocities[component] * dt;
          if (trailPositions) {
            trailPositions.array[index * 2 + axis] = positions[component];
            trailPositions.array[index * 2 + axis + 3] = positions[component] - velocities[component] * tail;
          }
        }
      }
      points.geometry.attributes.position.needsUpdate = true;
      const glow = Math.max(0, 1 - effect.age / effect.duration) ** 1.25;
      points.material.opacity = glow;
      if (trail) {
        trailPositions.needsUpdate = true;
        trail.material.opacity = glow * 0.70;
      }
      if (effect.age >= effect.duration) {
        for (const object of trail ? [points, trail] : [points]) {
          this.scene.remove(object);
          object.geometry.dispose();
          object.material.dispose();
        }
      }
    }
    this.effects = this.effects.filter(effect => effect.age < effect.duration);
    this.bloom.render(this.scene, this.camera);
    this.onFrame?.(dt);
  }
}
