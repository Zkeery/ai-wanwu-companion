import { describe, expect, it } from 'vitest';
import { MeshoptEncoder } from 'meshoptimizer';
import { meshoptCompressGlb } from '@/lib/living-mesh-cache';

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
