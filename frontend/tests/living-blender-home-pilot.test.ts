import * as THREE from 'three';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { installBlenderHomePilot, loadBlenderHomePilot } from '@/lib/living-blender-home-pilot';
import { buildHomeWorldEnvironment, applyHomeWorldArchitectureView } from '@/lib/living-home-world-meshes';
import { applySoftCottageView } from '@/lib/living-home-cottage';
import { applyToonScene } from '@/lib/living-scene-toon';
import { applyVillaUpperView } from '@/lib/living-villa-upper-floor';
import { collectHomeJourneyObstacles } from '@/lib/living-home-journey-geometry';
import { SCENE_SCALE } from '@/lib/living-scene-scale';
import { disposeLivingObject } from '@/lib/living-world-engine';

const roots: THREE.Object3D[] = [];
const modelPath = path.resolve('..', 'assets/blender/home-pilot/family-courtyard.glb');
const withBlenderExport = it.skipIf(!existsSync(modelPath));
async function asset() {
  const bytes = readFileSync(modelPath);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const { scene } = await new GLTFLoader().parseAsync(buffer, '');
  roots.push(scene); return scene;
}
function world() {
  const root = buildHomeWorldEnvironment('summer', { resting: 1, sleeping: 1 }, { realistic: true, referenceVilla: true, toon: true });
  applyToonScene(root, 'home'); roots.push(root); return root;
}
beforeEach(() => vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture()));
afterEach(() => { roots.forEach(disposeLivingObject); roots.length = 0; vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

withBlenderExport('loads the actual Blender asset with baked vertex AO and bounded triangles/draws, without image downloads', async () => {
  const bytes = readFileSync(modelPath);
  const source = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const model = await asset();
  expect(['pilot-cottage', 'pilot-table', 'pilot-stool'].every(name => model.getObjectByName(name))).toBe(true);
  expect(source.images ?? []).toHaveLength(0);
  let triangles = 0, meshes = 0;
  model.traverse(object => { if (object instanceof THREE.Mesh) {
    meshes++; triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
    expect(object.geometry.getAttribute('color')).toBeDefined();
    expect(object.userData.bakedAO).toBe(true);
  } });
  expect(meshes).toBeLessThanOrEqual(20); expect(triangles).toBeLessThan(60_000);
  expect(bytes.byteLength).toBeLessThan(2 * 1024 * 1024);
});

withBlenderExport('preserves every navigation obstacle, authoritative seat, door and stair object after art replacement', async () => {
  const root = world(), before = collectHomeJourneyObstacles(root, null);
  const names = ['home-main-entry-door', 'home-room-connection-door', 'villa-indoor-stair', 'home-tea-stool'];
  const objects = names.map(name => root.getObjectByName(name));
  const seats = JSON.stringify(root.getObjectByName('home-farmhouse-tea-table')!.userData.homeLeisureSeats);
  installBlenderHomePilot(root, await asset());
  names.forEach((name, i) => expect(root.getObjectByName(name)).toBe(objects[i]));
  expect(JSON.stringify(root.getObjectByName('home-farmhouse-tea-table')!.userData.homeLeisureSeats)).toBe(seats);
  const after = collectHomeJourneyObstacles(root, null);
  expect(after).toHaveLength(before.length);
  after.forEach((obstacle, i) => { expect(obstacle.source).toBe(before[i].source);
    for (const k of ['minX', 'minZ', 'maxX', 'maxZ'] as const) expect(obstacle[k]).toBeCloseTo(before[i][k], 5);
  });
});

withBlenderExport('uses the shared world ruler for furniture rather than compounding the legacy visual scale', async () => {
  const root = world(); installBlenderHomePilot(root, await asset()); root.updateMatrixWorld(true);
  const table = new THREE.Box3().setFromObject(root.getObjectByName('pilot-table')!, true);
  const stool = new THREE.Box3().setFromObject(root.getObjectByName('pilot-stool')!, true);
  expect(table.max.y).toBeCloseTo(SCENE_SCALE.tableHeight, 5);
  expect(table.getSize(new THREE.Vector3()).x).toBeCloseTo(SCENE_SCALE.tableWidth, 5);
  expect(stool.max.y).toBeCloseTo(SCENE_SCALE.seatHeight, 5);
});

withBlenderExport('hides the Blender shell indoors and upstairs while preserving opaque toon materials and the original doors', async () => {
  const root = world(); installBlenderHomePilot(root, await asset());
  for (const [mode, upper] of [['exterior', false], ['interior', false], ['interior', true]] as const) {
    applyHomeWorldArchitectureView(root, mode, { x: 4, y: 3, z: 8 });
    applyVillaUpperView(root, upper, { x: 4, y: 3, z: 8 }, mode === 'exterior');
    applySoftCottageView(root, mode === 'exterior', upper);
    expect(root.getObjectByName('home-soft-cottage')!.visible).toBe(mode === 'exterior' && !upper);
  }
  root.getObjectByName('pilot-cottage')!.traverse(object => { if (object instanceof THREE.Mesh) {
    const material = object.material as THREE.MeshToonMaterial;
    expect(material.isMeshToonMaterial).toBe(true); expect(material.transparent).toBe(false); expect(material.opacity).toBe(1);
  } });
});

it('never downloads in production and leaves the original scene visible on a failed development load', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 404 })); vi.stubGlobal('fetch', fetch);
  const root = world();
  vi.stubEnv('NODE_ENV', 'production');
  await expect(loadBlenderHomePilot(root, new AbortController().signal)).rejects.toThrow('仅供本地');
  expect(fetch).not.toHaveBeenCalled();
  vi.stubEnv('NODE_ENV', 'development');
  await expect(loadBlenderHomePilot(root, new AbortController().signal)).rejects.toThrow('保留原家园');
  expect(root.userData.blenderHomePilot).toBeUndefined();
  expect(root.getObjectByName('home-soft-cottage-wall-body')!.visible).toBe(true);
});
