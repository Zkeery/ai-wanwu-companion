import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyToonScene, softCompanionShadow } from '@/lib/living-scene-toon';
import { createHomeMaterials } from '@/lib/living-home-materials';
import { buildHomeWorldEnvironment } from '@/lib/living-home-world-meshes';
import { buildForestEnvironment } from '@/lib/living-forest-world';
import { buildDesertEnvironment } from '@/lib/living-desert-world';
import { collectHomeNavigationObstacles } from '@/lib/living-home-navigation';
import { collectNaturalNavigationObstacles } from '@/lib/living-natural-navigation';
import { disposeLivingObject } from '@/lib/living-world-engine';

const roots: THREE.Object3D[] = [];
beforeEach(() => { vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture()); });
afterEach(() => { roots.forEach(root => disposeLivingObject(root)); roots.length = 0; vi.restoreAllMocks(); });
const build = (kind: string, toon: boolean) => kind === 'home'
  ? buildHomeWorldEnvironment(null, { resting: 0, sleeping: 0 }, { realistic: true, referenceVilla: true, toon })
  : kind === 'forest' ? buildForestEnvironment(null, { indoor: true, leisure: true, toon }) : buildDesertEnvironment(null, { indoor: true, leisure: true, toon });
function budget(root: THREE.Object3D) {
  let draws = 0, triangles = 0;
  function visit(object: THREE.Object3D) {
    if (!object.visible) return;
    if (object instanceof THREE.Mesh) {
      draws += Array.isArray(object.material) ? object.material.length : 1;
      triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position')?.count ?? 0) / 3 * (object instanceof THREE.InstancedMesh ? object.count : 1);
    }
    object.children.forEach(visit);
  }
  visit(root); return { draws, triangles };
}
it('creates pure-color surfaces without fetching diffuse, normal or roughness maps', () => {
  const surfaces = createHomeMaterials({ toon: true });
  for (const role of ['wood', 'stone', 'roof', 'paving', 'grass', 'plaster', 'fabric'] as const) {
    const material = surfaces.material(role, '#eeeeee');
    expect(material.map).toBeNull(); expect(material.bumpMap).toBeNull(); expect(material.normalMap).toBeNull();
  }
  expect(THREE.TextureLoader.prototype.load).not.toHaveBeenCalled();
  expect(surfaces.status).toEqual({ pending: 0, loaded: 0, failed: 0, unavailable: 0 });
});
it.each(['home', 'desert', 'forest'])('%s shares toon materials without increasing scene draws or triangle budget', kind => {
  const original = build(kind, false); roots.push(original);
  const originalBudget = budget(original); vi.mocked(THREE.TextureLoader.prototype.load).mockClear();
  const scene = build(kind, true); roots.push(scene);
  expect(THREE.TextureLoader.prototype.load).not.toHaveBeenCalled();
  const obstacles = () => kind === 'home' ? collectHomeNavigationObstacles(scene, null) : collectNaturalNavigationObstacles(scene, null);
  const before = obstacles(); applyToonScene(scene, kind);
  if (kind !== 'home') expect(obstacles()).toEqual(before);
  else {
    // Home now uses the shared furniture ruler. Physical collision bounds must follow the enlarged seats.
    expect(obstacles().map(obstacle => obstacle.source)).toEqual(before.map(obstacle => obstacle.source));
    for (const id of ['home-main-entry-door', 'home-room-connection-door', 'home-courtyard-gate']) {
      expect(scene.getObjectByName(id)?.userData.opening).toEqual(expect.objectContaining({ width: expect.any(Number), bottom: 0 }));
    }
  }
  const result = budget(scene);
  expect(result.draws).toBeLessThanOrEqual(originalBudget.draws);
  expect(result.triangles).toBeLessThanOrEqual(originalBudget.triangles);
  expect(scene.userData.homeMaterialMode).toBe(kind === 'home' ? 'soft-toon' : 'toon');
  let count = 0;
  scene.traverse(object => { if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshToonMaterial) { count++; expect(object.material.map).toBeNull(); expect(object.material.gradientMap).toBeInstanceOf(THREE.DataTexture); } });
  if (kind !== 'home') expect(count).toBeGreaterThan(40);
  else expect(scene.getObjectByName('home-soft-contact-ambient-occlusion')).toBeTruthy();
});
it('uses a feathered contact shadow without downloading an image', () => {
  const shadow = softCompanionShadow(1); roots.push(shadow);
  expect(shadow.material).toBeInstanceOf(THREE.ShaderMaterial);
  expect((shadow.material as THREE.ShaderMaterial).fragmentShader).toContain('smoothstep');
  expect(shadow.position.y).toBeGreaterThan(0);
  expect(THREE.TextureLoader.prototype.load).not.toHaveBeenCalled();
});
