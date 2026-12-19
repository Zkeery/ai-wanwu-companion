import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLivingWorld } from '@/lib/living-world-engine';
import { parseGathering } from '@/lib/gatherings';
import { parseFloor } from '@/lib/villa-floor-sync';
import { createVillaFloorLife } from '@/lib/living-villa-floor-life';
import { VILLA_STAIR_BOTTOM } from '@/lib/living-villa-stair-visit';
import shape from './fixtures/floor-live-restore-shape-20261025.json';

const gpu = vi.hoisted(() => ({ scene: null as THREE.Scene | null, camera: null as THREE.Camera | null }));
vi.mock('three', async original => {
  const actual = await original<typeof import('three')>();
  class Renderer {
    domElement = document.createElement('canvas'); shadowMap = { enabled: false, type: 0 };
    outputColorSpace = ''; toneMapping = 0; toneMappingExposure = 1;
    setPixelRatio = vi.fn(); setSize = vi.fn(); setClearColor = vi.fn(); dispose = vi.fn(); forceContextLoss = vi.fn(); setAnimationLoop = vi.fn();
    render(scene: THREE.Scene, camera: THREE.Camera) { scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); gpu.scene = scene; gpu.camera = camera; }
  }
  return { ...actual, WebGLRenderer: Renderer };
});
const worlds: ReturnType<typeof createLivingWorld>[] = [];
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => { throw Error('No model or network access'); }));
  vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { worlds.splice(0).forEach(w => w.dispose()); expect(fetch).not.toHaveBeenCalled(); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('does not render an upstairs sleeper without its floor and restores it with the upper room', () => {
  const group = parseGathering(structuredClone(shape.group));
  const host = document.createElement('div'), labels = document.createElement('div');
  Object.defineProperties(host, { clientWidth: { value: 1108 }, clientHeight: { value: 558 } }); document.body.append(host, labels);
  const world = createLivingWorld(host, labels, group, vi.fn(), undefined, { cartoonScene: true, realistic: true, persistentWorld: true, localReferenceVilla: true, localRoomTransitions: true, localLeisurePreview: true, localCompanionDoors: true });
  worlds.push(world);
  const command = parseFloor({ ...shape.floor, seq: 1, applied: 0, commands: [{ seq: 1, id: 4, activity: 'sleep' }] });
  expect(world.applyServerFloor(command)).toBe(true);
  const checkpoint = world.exportServerFloor().checkpoint, controller = createVillaFloorLife();
  expect(controller.restore(checkpoint, id => {
    const s = checkpoint.states.find(s => s.id === id);
    return s ? { radius: s.radius, plan: s.homePlan } : null;
  })).toBe(true);
  for (let n = 0; n < 5000 && controller.snapshot(4)?.phase !== 'upper'; n++) {
    if (controller.snapshot(4)?.phase === 'approach') controller.board(4, VILLA_STAIR_BOTTOM, Math.PI);
    controller.step(.1, true, () => true);
  }
  expect(controller.snapshot(4)?.phase).toBe('upper');
  expect(world.applyServerFloor({ ...command, applied: 1, commands: [], checkpoint: controller.export() })).toBe(true);
  world.setMotion(false); world.update(group, null, 'bedroom'); world.setHouseView('interior');
  const actor = gpu.scene!.children.find(o => o.userData.characterId === 4)!;
  const bounds = new THREE.Box3().setFromObject(actor), saved = world.exportServerFloor();
  expect(actor.userData.homeFloor).toBe(2); expect(actor.visible).toBe(true);
  actor.traverse(o => expect(o.layers.mask).toBe(0));
  world.setUpperFloorView(true);
  expect(actor.layers.mask).toBe(1); expect(gpu.scene!.getObjectByName('home-villa-upper-interior')!.visible).toBe(true);
  const point = new THREE.Box3().setFromObject(actor, true).getCenter(new THREE.Vector3()).project(gpu.camera!);
  const marker = labels.querySelector<HTMLSpanElement>('.living3d-marker:not([hidden])')!;
  const coordinates = marker.style.transform.match(/translate\(([\d.-]+)px,\s*([\d.-]+)px\)/)!;
  expect(Math.abs(Number(coordinates[1]) - (point.x * .5 + .5) * 1108)).toBeLessThan(120);
  expect(Math.abs(Number(coordinates[2]) - (-point.y * .5 + .5) * 558)).toBeLessThan(100);
  expect(new THREE.Box3().setFromObject(actor)).toEqual(bounds);
  world.setUpperFloorView(false);
  actor.traverse(o => expect(o.layers.mask).toBe(0));
  expect(world.exportServerFloor()).toEqual(saved);
  expect(new THREE.Box3().setFromObject(actor)).toEqual(bounds);
});
