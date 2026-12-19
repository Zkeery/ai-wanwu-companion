import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { buildHomeWorldEnvironment, applyHomeWorldArchitectureView } from '@/lib/living-home-world-meshes';
import { applyToonScene } from '@/lib/living-scene-toon';
import { applySoftCottageView } from '@/lib/living-home-cottage';
import { applyVillaUpperView } from '@/lib/living-villa-upper-floor';
import { disposeLivingObject } from '@/lib/living-world-engine';
import { homeFloorCovered, setHomeActorCutaway } from '@/lib/living-home-cutaway';

const roots: THREE.Group[] = [];
afterEach(() => { roots.splice(0).forEach(root => disposeLivingObject(root)); vi.restoreAllMocks(); });
function room() {
  vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
  const root = buildHomeWorldEnvironment('summer', { resting: 1, sleeping: 1 }, { realistic: true, referenceVilla: true, toon: true });
  roots.push(root); applyToonScene(root, 'home');
  return root;
}
function visible(object: THREE.Object3D) {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}
function view(root: THREE.Group, exterior = false, upper = false) {
  const camera = { x: 11, y: upper ? 13 : 3.8, z: 10 };
  applyHomeWorldArchitectureView(root, exterior ? 'exterior' : 'interior', camera);
  applyVillaUpperView(root, upper, camera, exterior);
  applySoftCottageView(root, exterior, upper);
}
it('keeps stair treads solid while viewing the ground-floor bedroom', () => {
  const root = room(); view(root);
  for (let n = 0; n < 20; n++) {
    const tread = root.getObjectByName(`villa-stair-tread-${n}`) as THREE.Mesh;
    expect(visible(tread)).toBe(true);
    for (const material of Array.isArray(tread.material) ? tread.material : [tread.material]) {
      expect(material.opacity).toBe(1); expect(material.transparent).toBe(false); expect(material.depthWrite).toBe(true);
      expect(['c79768', 'bf8c5c', 'd2a576']).toContain((material as THREE.MeshToonMaterial).color.getHexString());
    }
  }
});
it('does not leave floating upper landing rails when the upper floor is hidden', () => {
  const root = room(); view(root);
  for (const name of ['villa-stair-handrail-front', 'villa-stair-handrail-upper-0.4', 'villa-stair-post-upper-0.4--6']) {
    expect(visible(root.getObjectByName(name)!)).toBe(false);
  }
  view(root, false, true);
  expect(visible(root.getObjectByName('villa-stair-handrail-front')!)).toBe(true);
  view(root);
  expect(visible(root.getObjectByName('villa-stair-handrail-front')!)).toBe(false);
});
it('uses a clean cutaway instead of transparent solid walls and restores the exterior', () => {
  const root = room(); view(root);
  const ghosts: string[] = [];
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh) || !visible(object)) return;
    let ghost = false;
    for (let node: THREE.Object3D | null = object; node; node = node.parent) ghost ||= !!node.userData.homeWallGhost;
    if (!ghost) return;
    if ((Array.isArray(object.material) ? object.material : [object.material]).some(material => material.opacity < 1)) ghosts.push(object.name);
  });
  expect(ghosts).toEqual([]);
  view(root, true);
  expect(visible(root.getObjectByName('home-soft-cottage-wall-body')!)).toBe(true);
});
it('hides actors on the other floor without changing their pose, logical visibility or collision bounds', () => {
  const actor = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
  actor.add(mesh); actor.position.set(1, 3.5, -4); mesh.layers.enable(3);
  const bounds = new THREE.Box3().setFromObject(actor), mask = mesh.layers.mask;
  expect(homeFloorCovered(2, false)).toBe(true); expect(homeFloorCovered(2, true)).toBe(false);
  expect(homeFloorCovered(1, true)).toBe(true); expect(homeFloorCovered(1, false)).toBe(false);
  setHomeActorCutaway(actor, true);
  expect(mesh.layers.test(new THREE.Layers())).toBe(false);
  expect(actor.visible).toBe(true); expect(new THREE.Box3().setFromObject(actor)).toEqual(bounds);
  const lateMesh = new THREE.Mesh(mesh.geometry, mesh.material); actor.add(lateMesh); setHomeActorCutaway(actor, true);
  expect(lateMesh.layers.mask).toBe(0);
  setHomeActorCutaway(actor, false);
  expect(mesh.layers.mask).toBe(mask); expect(actor.visible).toBe(true);
  expect(lateMesh.layers.mask).toBe(1);
  expect(actor.position.toArray()).toEqual([1, 3.5, -4]);
  mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
});
