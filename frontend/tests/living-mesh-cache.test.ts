import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeshoptEncoder } from 'meshoptimizer';
import { loadCourtyardMeshBuffer, meshoptCompressGlb } from '@/lib/living-mesh-cache';

function glb(bytes: Uint8Array) {
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ byteLength: bytes.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bytes.byteLength, byteStride: 12, target: 34962 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: bytes.byteLength / 12, type: 'VEC3' }],
  }));
  const jsonPad = (4 - (json.byteLength % 4)) % 4;
  const binPad = (4 - (bytes.byteLength % 4)) % 4;
  const total = 12 + 8 + json.byteLength + jsonPad + 8 + bytes.byteLength + binPad;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
  view.setUint32(12, json.byteLength + jsonPad, true); view.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20); out.fill(0x20, 20 + json.byteLength, 20 + json.byteLength + jsonPad);
  const binAt = 20 + json.byteLength + jsonPad;
  view.setUint32(binAt, bytes.byteLength + binPad, true); view.setUint32(binAt + 4, 0x004e4942, true);
  out.set(bytes, binAt + 8);
  return out.buffer;
}

describe('courtyard mesh download', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('asks for the model inside the mounted application path', async () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/partner');
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([103, 108, 84, 70]).buffer));
    vi.stubGlobal('fetch', fetchMock);
    const downloaded = await loadCourtyardMeshBuffer(23, { Authorization: 'Bearer token' });
    expect(fetchMock).toHaveBeenCalledWith('/partner/api/v1/characters/23/courtyard-mesh', expect.objectContaining({ headers: { Authorization: 'Bearer token' } }));
    expect(downloaded.cached).toBe(false);
    expect(downloaded.bytes.byteLength).toBe(4);
  });
});

describe('courtyard mesh compression', () => {
  it('returns the original path for a file that is not a glb', async () => {
    await MeshoptEncoder.ready;
    expect(meshoptCompressGlb(new ArrayBuffer(8), (source, count, size, mode) => MeshoptEncoder.encodeGltfBuffer(source, count, size, mode))).toBeNull();
  });

  it('stores a smaller meshopt glb when the geometry repeats', async () => {
    await MeshoptEncoder.ready;
    const floats = new Float32Array(900);
    for (let index = 0; index < floats.length; index++) floats[index] = (index % 3) * 0.01;
    const compressed = meshoptCompressGlb(glb(new Uint8Array(floats.buffer)), (source, count, size, mode) => MeshoptEncoder.encodeGltfBuffer(source, count, size, mode));
    expect(compressed).not.toBeNull();
    expect(new TextDecoder().decode(compressed!)).toContain('EXT_meshopt_compression');
    expect(compressed!.byteLength).toBeLessThan(glb(new Uint8Array(floats.buffer)).byteLength);
  });
});
