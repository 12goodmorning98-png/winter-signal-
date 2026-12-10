import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const vision = new URL('../public/vision/', import.meta.url);
const model = new URL('hand_landmarker.task', vision);
const modelUrl = 'https://storage.googleapis.com/mediapipe-assets/hand_landmarker.task';
const modelHash = '2ed44f10872e87a5834b9b1130fb9ada30e107af2c6fcc4562ad788aca4e7bc4';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

await mkdir(vision, { recursive: true });
const existing = await readFile(model).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
let bytes = existing;
if (!existing || sha256(existing) !== modelHash) {
  const response = await fetch(modelUrl, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`Hand Landmarker download failed (${response.status})`);
  bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== modelHash) throw new Error('Hand Landmarker SHA-256 checksum mismatch');
  await writeFile(model, bytes);
}
async function writeCompressedParts(bytes, directory) {
  const packed = gzipSync(bytes, { level: 9 });
  await mkdir(directory, { recursive: true });
  const sizes = [];
  for (let offset = 0; offset < packed.length; offset += 262_144) {
    const part = packed.subarray(offset, offset + 262_144);
    await writeFile(new URL(`${sizes.length}.bin`, directory), part);
    sizes.push(part.length);
  }
  await writeFile(new URL('index.json', directory), JSON.stringify(sizes));
}

await writeCompressedParts(bytes, new URL('parts-v1/', vision));
const wasmSource = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url);
const wasm = new URL('wasm/', vision);
await cp(wasmSource, wasm, { recursive: true });
for (const prefix of ['vision_wasm_internal', 'vision_wasm_nosimd_internal']) {
  const binary = await readFile(new URL(`${prefix}.wasm`, wasmSource));
  await writeCompressedParts(binary, new URL(`${prefix}-parts-v1/`, wasm));
}
