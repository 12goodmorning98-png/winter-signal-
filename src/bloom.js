import * as THREE from 'three';

const vertex = `
  varying vec2 sampleUv;
  void main() {
    sampleUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;

const prefilter = `
  varying vec2 sampleUv;
  uniform sampler2D source;
  uniform vec2 texel;
  vec3 bright(vec2 uv) {
    vec3 color = texture2D(source, uv).rgb;
    float energy = max(color.r, max(color.g, color.b));
    return color * smoothstep(0.29, 1.05, energy);
  }
  void main() {
    vec3 lights = (bright(sampleUv + texel*vec2(-1.,-1.)) + bright(sampleUv + texel*vec2(1.,-1.))
                 + bright(sampleUv + texel*vec2(-1., 1.)) + bright(sampleUv + texel*vec2(1., 1.))) * 0.25;
    gl_FragColor = vec4(lights, 1.);
  }
`;

const blur = `
  varying vec2 sampleUv;
  uniform sampler2D source;
  uniform vec2 direction;
  vec3 readGlow(vec2 uv) { return texture2D(source, uv).rgb; }
  void main() {
    vec3 glow = readGlow(sampleUv)*0.227027;
    glow += (readGlow(sampleUv+direction*1.384615)+readGlow(sampleUv-direction*1.384615))*0.316216;
    glow += (readGlow(sampleUv+direction*3.230769)+readGlow(sampleUv-direction*3.230769))*0.070270;
    gl_FragColor = vec4(glow, 1.);
  }`;

const composite = `
  varying vec2 sampleUv;
  uniform sampler2D source, glow;
  void main() {
    vec4 original = texture2D(source, sampleUv);
    vec3 bloom = texture2D(glow, sampleUv).rgb;
    vec3 lit = original.rgb * 0.94 + bloom * 0.52;
    float alpha = clamp(original.a + max(bloom.r, max(bloom.g, bloom.b))*0.39, 0., 1.);
    gl_FragColor = vec4(vec3(1.)-exp(-lit*1.38), alpha);
    #include <colorspace_fragment>
  }`;

export class SceneBloom {
  constructor(renderer) {
    this.renderer = renderer;
    const linear = { type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType };
    this.image = new THREE.WebGLRenderTarget(1, 1, linear);
    this.horizontal = new THREE.WebGLRenderTarget(1, 1, { ...linear, depthBuffer: false });
    this.vertical = new THREE.WebGLRenderTarget(1, 1, { ...linear, depthBuffer: false });
    this.prefilter = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: prefilter, depthTest: false, depthWrite: false,
      uniforms: { source: { value: this.image.texture }, texel: { value: new THREE.Vector2() } },
    });
    this.blur = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: blur, depthTest: false, depthWrite: false,
      uniforms: { source: { value: null }, direction: { value: new THREE.Vector2() } },
    });
    this.composite = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: composite, depthTest: false, depthWrite: false,
      uniforms: { source: { value: this.image.texture }, glow: { value: this.vertical.texture } },
    });
    this.camera = new THREE.Camera();
    this.screen = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blur);
    this.quad.frustumCulled = false;
    this.screen.add(this.quad);
  }

  resize(width, height) {
    this.image.setSize(width, height);
    const glowWidth = Math.max(1, Math.ceil(width / 4));
    const glowHeight = Math.max(1, Math.ceil(height / 4));
    this.horizontal.setSize(glowWidth, glowHeight);
    this.vertical.setSize(glowWidth, glowHeight);
    this.prefilter.uniforms.texel.value.set(1 / width, 1 / height);
  }

  render(scene, camera) {
    const { renderer, blur, image, horizontal, vertical, screen } = this;
    renderer.setRenderTarget(image);
    renderer.render(scene, camera);
    this.quad.material = this.prefilter;
    renderer.setRenderTarget(vertical);
    renderer.render(screen, this.camera);
    this.quad.material = blur;
    blur.uniforms.source.value = vertical.texture;
    blur.uniforms.direction.value.set(1 / horizontal.width, 0);
    renderer.setRenderTarget(horizontal);
    renderer.render(screen, this.camera);
    blur.uniforms.source.value = horizontal.texture;
    blur.uniforms.direction.value.set(0, 1 / vertical.height);
    renderer.setRenderTarget(vertical);
    renderer.render(screen, this.camera);
    this.quad.material = this.composite;
    renderer.setRenderTarget(null);
    renderer.render(screen, this.camera);
  }
}
