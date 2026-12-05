import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { appFetch as fetch } from './base-path';

const DB_NAME = 'wanwu-courtyard-mesh';
const STORE = 'meshes';

type MeshoptEncoderModule = {
  ready: Promise<void>;
  encodeGltfBuffer: (source: Uint8Array, count: number, size: number, mode: string) => Uint8Array;
};
type MeshoptDecoderModule = Parameters<GLTFLoader['setMeshoptDecoder']>[0];

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function readMesh(id: number): Promise<ArrayBuffer | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result instanceof ArrayBuffer ? request.result : null);
    request.onerror = () => reject(request.error);
  });
}

async function writeMesh(id: number, buffer: ArrayBuffer) {
  if (typeof indexedDB === 'undefined') return;
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, 'readwrite').objectStore(STORE).put(buffer, id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function forgetCourtyardMesh(id: number) {
  if (typeof indexedDB === 'undefined') return;
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const request = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

function pad(length: number) { return (length + 3) & ~3; }

function componentSize(componentType: number) {
  return ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[componentType] ?? 0;
}

function elementCount(type: string) {
  return ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 } as Record<string, number>)[type] ?? 0;
}

/** Repack one glTF binary with EXT_meshopt_compression. Returns null when the file is not a simple glb or the result is not smaller. */
export function meshoptCompressGlb(original: ArrayBuffer, encode: MeshoptEncoderModule['encodeGltfBuffer']): ArrayBuffer | null {
  const view = new DataView(original);
  if (original.byteLength < 28 || view.getUint32(0, true) !== GLB_MAGIC) return null;
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK) return null;
  const jsonStart = 20;
  const binHeader = jsonStart + jsonLength;
  if (binHeader + 8 > original.byteLength || view.getUint32(binHeader + 4, true) !== BIN_CHUNK) return null;
  const binLength = view.getUint32(binHeader, true);
  const bin = new Uint8Array(original, binHeader + 8, binLength);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(original, jsonStart, jsonLength))) as {
    accessors?: Array<{ bufferView?: number; componentType: number; count: number; type: string }>;
    bufferViews?: Array<{ buffer?: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }>;
    buffers?: unknown[];
    extensionsUsed?: string[];
    extensionsRequired?: string[];
  };
  if (!json.accessors || !json.bufferViews || json.buffers?.length !== 1 || json.extensionsRequired?.includes('EXT_meshopt_compression')) return null;
  const pieces: Array<{ bytes: Uint8Array; view: typeof json.bufferViews[number]; extension?: { byteLength: number; byteStride: number; count: number; mode: string } }> = [];
  let compressed = 0;
  for (const [index, bufferView] of json.bufferViews.entries()) {
    const start = bufferView.byteOffset ?? 0;
    const source = bin.slice(start, start + bufferView.byteLength);
    const users = json.accessors.filter(accessor => accessor.bufferView === index);
    const stride = bufferView.byteStride ?? (users.length === 1 ? componentSize(users[0].componentType) * elementCount(users[0].type) : 0);
    const count = users.length ? users[0].count : 0;
    const indexUser = users.length === 1 && users[0].type === 'SCALAR' && (users[0].componentType === 5123 || users[0].componentType === 5125);
    const mode = indexUser ? 'TRIANGLES' : 'ATTRIBUTES';
    const aligned = stride > 0 && stride % 4 === 0 && count > 0 && source.byteLength === count * stride && users.every(accessor => accessor.count === count) && (!indexUser || count % 3 === 0);
    if (!aligned) { pieces.push({ bytes: source, view: bufferView }); continue; }
    try {
      const encoded = encode(source, count, stride, mode);
      if (encoded.byteLength + 32 < source.byteLength) {
        compressed++;
        pieces.push({ bytes: encoded, view: bufferView, extension: { byteLength: encoded.byteLength, byteStride: stride, count, mode } });
        continue;
      }
    } catch { /* Keep this view uncompressed. */ }
    pieces.push({ bytes: source, view: bufferView });
  }
  if (!compressed) return null;
  const binParts: Uint8Array[] = [];
  let cursor = 0;
  const views = pieces.map(piece => {
    const byteOffset = cursor;
    binParts.push(piece.bytes);
    const padding = pad(piece.bytes.byteLength) - piece.bytes.byteLength;
    if (padding) binParts.push(new Uint8Array(padding));
    cursor += piece.bytes.byteLength + padding;
    if (!piece.extension) return { ...piece.view, buffer: 0, byteOffset, byteLength: piece.bytes.byteLength };
    return {
      byteLength: piece.view.byteLength, byteStride: piece.view.byteStride, target: piece.view.target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset, byteLength: piece.extension.byteLength, byteStride: piece.extension.byteStride, count: piece.extension.count, mode: piece.extension.mode } },
    };
  });
  const next = { ...json, bufferViews: views, buffers: [{ byteLength: cursor }], extensionsUsed: [...new Set([...(json.extensionsUsed ?? []), 'EXT_meshopt_compression'])], extensionsRequired: [...new Set([...(json.extensionsRequired ?? []), 'EXT_meshopt_compression'])] };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(next));
  const jsonPad = pad(jsonBytes.byteLength) - jsonBytes.byteLength;
  const total = 12 + 8 + jsonBytes.byteLength + jsonPad + 8 + cursor;
  const out = new ArrayBuffer(total);
  const outView = new DataView(out);
  const bytes = new Uint8Array(out);
  outView.setUint32(0, GLB_MAGIC, true); outView.setUint32(4, 2, true); outView.setUint32(8, total, true);
  outView.setUint32(12, jsonBytes.byteLength + jsonPad, true); outView.setUint32(16, JSON_CHUNK, true);
  bytes.set(jsonBytes, 20); bytes.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonBytes.byteLength + jsonPad);
  const binAt = 20 + jsonBytes.byteLength + jsonPad;
  outView.setUint32(binAt, cursor, true); outView.setUint32(binAt + 4, BIN_CHUNK, true);
  let write = binAt + 8;
  for (const part of binParts) { bytes.set(part, write); write += part.byteLength; }
  return total < original.byteLength * 0.98 ? out : null;
}

/** Meshopt when it makes a smaller glTF. Any failure returns null so the caller keeps the original bytes. */
export async function compressCourtyardMesh(original: ArrayBuffer): Promise<ArrayBuffer | null> {
  try {
    const meshopt = await import('meshoptimizer') as { MeshoptEncoder?: MeshoptEncoderModule };
    const encoder = meshopt.MeshoptEncoder;
    if (!encoder) return null;
    await encoder.ready;
    return meshoptCompressGlb(original, (source, count, size, mode) => encoder.encodeGltfBuffer(source, count, size, mode));
  } catch {
    return null;
  }
}

export function meshoptEncoded(buffer: ArrayBuffer) {
  const view = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 8192));
  const text = new TextDecoder().decode(view);
  return text.includes('EXT_meshopt_compression') || text.includes('KHR_meshopt_compression');
}

export async function attachMeshoptDecoder(loader: GLTFLoader, buffer: ArrayBuffer) {
  if (!meshoptEncoded(buffer)) return;
  const meshopt = await import('meshoptimizer') as { MeshoptDecoder?: MeshoptDecoderModule };
  if (!meshopt.MeshoptDecoder) throw new Error('meshopt');
  await meshopt.MeshoptDecoder.ready;
  loader.setMeshoptDecoder(meshopt.MeshoptDecoder);
}

async function rememberMesh(id: number, original: ArrayBuffer) {
  try {
    const smaller = await compressCourtyardMesh(original.slice(0));
    await writeMesh(id, smaller ?? original);
  } catch {
    try { await writeMesh(id, original); } catch { /* The next visit can download again. */ }
  }
}

/** Repeat visits use the cached model. The first visit still uses the existing mesh response, then stores a smaller copy when compression works. */
export async function loadCourtyardMeshBuffer(id: number, headers: HeadersInit, signal?: AbortSignal): Promise<{ bytes: ArrayBuffer; cached: boolean }> {
  try {
    const cached = await readMesh(id);
    if (cached) return { bytes: cached, cached: true };
  } catch { /* Fall through to the original download. */ }
  const response = await fetch(`/api/v1/characters/${id}/courtyard-mesh`, { headers, signal });
  if (!response.ok) throw new Error('mesh');
  const original = await response.arrayBuffer();
  void rememberMesh(id, original.slice(0));
  return { bytes: original, cached: false };
}
