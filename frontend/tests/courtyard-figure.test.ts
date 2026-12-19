import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { LivingAvatarMesh } from '@/lib/living-meshes';
import { updateCourtyardFigure } from '@/lib/courtyard-figure';
import * as auth from '@/lib/auth';
import * as images from '@/lib/private-images';
import { TOON_SCENE } from '@/lib/living-scene-toon';
import { SCENE_SCALE } from '@/lib/living-scene-scale';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

function avatar() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  root.add(body, leftArm, rightArm, leftLeg, rightLeg);
  body.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.7, 0.25), new THREE.MeshBasicMaterial({ color: '#efa3b8' })));
  return { root, body, leftArm, rightArm, leftLeg, rightLeg, leftKnee: new THREE.Group(), rightKnee: new THREE.Group(), eyes: new THREE.Group(), seatHeight: 0.4, bedSupportZ: -0.3, bedBodySupportZ: -0.3, sleepSupport: null, headHeight: 1.3 } as LivingAvatarMesh;
}

const camera = new THREE.PerspectiveCamera();
const companion = { id: 14, portrait: '/uploads/juanjuan.png', courtyard_figure: 'ready' as const };

describe('one companion figure for every home state', () => {
  it('replaces a pending portrait with the ready mesh without remounting or lifting its feet', async () => {
    const model = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2), new THREE.MeshStandardMaterial());
    mesh.position.y = 2; model.add(mesh);
    vi.spyOn(auth, 'getToken').mockReturnValue('isolated-transition');
    vi.spyOn(images, 'privateImageBlob').mockResolvedValue(new Blob(['portrait'], { type: 'image/png' }));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 20, height: 30 })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { callback(0); return 1; }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(8))));
    vi.spyOn(GLTFLoader.prototype, 'parse').mockImplementation((_data, _path, onLoad) => onLoad({ scene: model } as GLTF));
    try {
      const actor = avatar(), redraw = vi.fn();
      actor.root.userData.homeRegion = 'outdoor';
      updateCourtyardFigure(actor, { id: 16, portrait: '/uploads/xiaoque.jpg', courtyard_figure: 'pending' }, camera, 1, false, 'home', redraw, true);
      await vi.waitFor(() => expect(redraw).toHaveBeenCalled());
      expect(fetch).not.toHaveBeenCalled();
      updateCourtyardFigure(actor, { id: 16, portrait: '/uploads/xiaoque.jpg', courtyard_figure: 'ready' }, camera, 2, false, 'home', redraw, true);
      await vi.waitFor(() => expect(model.parent).not.toBeNull());
      updateCourtyardFigure(actor, { id: 16, portrait: '/uploads/xiaoque.jpg', courtyard_figure: 'ready' }, camera, 2.5, false, 'home', redraw, true);
      actor.root.updateWorldMatrix(true, true);
      expect(new THREE.Box3().setFromObject(model, true).min.y).toBeCloseTo(0, 5);
      expect(new THREE.Box3().setFromObject(model, true).getSize(new THREE.Vector3()).y).toBeCloseTo(SCENE_SCALE.doorHeight / 2, 5);
      updateCourtyardFigure(actor, { id: 16, portrait: '/uploads/xiaoque.jpg', courtyard_figure: 'ready' }, camera, 3, false, 'home', redraw, true);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
  it('fits an existing GLB to half the door height and applies runtime toon without changing its source color', async () => {
    const material=new THREE.MeshStandardMaterial({color:'#b37cb8'}),model=new THREE.Group();
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(2,4,2),material);mesh.position.y=2;model.add(mesh);
    vi.spyOn(auth,'getToken').mockReturnValue('isolated-existing-mesh');
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(new ArrayBuffer(8))));
    vi.stubGlobal('requestAnimationFrame',vi.fn((callback:FrameRequestCallback)=>{callback(0);return 1;}));
    vi.spyOn(GLTFLoader.prototype,'parse').mockImplementation((_data,_path,onLoad)=>onLoad({scene:model} as GLTF));
    try {
      const actor=avatar(),redraw=vi.fn();actor.root.userData.homeRegion='outdoor';actor.root.scale.setScalar(1.1363636363636362);
      updateCourtyardFigure(actor,{id:16,courtyard_figure:'ready'},camera,1,false,'home',redraw,true);
      await vi.waitFor(()=>expect(redraw).toHaveBeenCalledOnce());
      updateCourtyardFigure(actor,{id:16,courtyard_figure:'ready'},camera,2,false,'home',redraw,true);
      actor.root.updateWorldMatrix(true,true);const bounds=new THREE.Box3().setFromObject(model,true);
      expect(bounds.min.y).toBeCloseTo(0,5);expect(bounds.getSize(new THREE.Vector3()).y).toBeCloseTo(SCENE_SCALE.doorHeight/2,5);
      expect(mesh.material).toBeInstanceOf(THREE.MeshToonMaterial);expect(material.color.getHexString()).toBe('b37cb8');
      expect(model.getObjectByName('companion-toon-outline')).toBeTruthy();
      expect(model.getObjectByName('companion-toon-outline')!.castShadow).toBe(false);
      expect(actor.root.scale.toArray()).toEqual([1.1363636363636362,1.1363636363636362,1.1363636363636362]);
      const shadow=actor.root.getObjectByName('courtyard-shadow')!;
      expect(shadow.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(.012*actor.root.scale.y,5);
      updateCourtyardFigure(actor,{id:16,courtyard_figure:'ready'},camera,2.8,true,'home',redraw,true);
      actor.root.updateWorldMatrix(true,true);
      expect(new THREE.Box3().setFromObject(model,true).min.y, 'idle breathing keeps the real feet on the lawn').toBeCloseTo(0,5);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally { vi.restoreAllMocks();vi.unstubAllGlobals(); }
  });
  it.each(['home', 'desert', 'forest'])('%s reuses the same portrait, visual scale and soft shadow without scaling navigation', async sceneType => {
    vi.spyOn(auth, 'getToken').mockReturnValue('isolated-scene-test');
    vi.spyOn(images, 'privateImageBlob').mockResolvedValue(new Blob(['portrait'], { type: 'image/png' }));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 20, height: 30 })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    try {
      const figure = avatar(), redraw = vi.fn(), originalScale = figure.root.scale.clone();
      const actor = { id: 16, portrait: '/uploads/xiaoque.jpg', courtyard_figure: 'pending' as const };
      updateCourtyardFigure(figure, actor, camera, 1, false, sceneType, redraw, true);
      await vi.waitFor(() => expect(redraw).toHaveBeenCalledOnce());
      updateCourtyardFigure(figure, actor, camera, 2, false, sceneType, redraw, true);
      expect(figure.root.scale).toEqual(originalScale);
      const shown = figure.root.getObjectByName('courtyard-figure')!;
      expect(shown.scale.x).toBe(sceneType === 'home' ? SCENE_SCALE.companionHeight / 1.72 : TOON_SCENE.companionScale);
      expect(shown.getObjectByName('courtyard-standee')).toBeTruthy();
      expect((shown.getObjectByName('courtyard-shadow') as THREE.Mesh).material).toBeInstanceOf(THREE.ShaderMaterial);
    } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
  it('redraws an asynchronously loaded portrait even when the world is paused', async () => {
    vi.spyOn(auth, 'getToken').mockReturnValue('isolated-portrait-test');
    vi.spyOn(images, 'privateImageBlob').mockResolvedValue(new Blob(['portrait'], { type: 'image/png' }));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 20, height: 30 })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    try {
      const figure = avatar(), redraw = vi.fn();
      updateCourtyardFigure(figure, { id: 16, portrait: '/uploads/xiaoque.jpg', courtyard_figure: 'pending' }, camera, 1, false, 'home', redraw);
      expect(figure.body.visible).toBe(true);
      await vi.waitFor(() => expect(redraw).toHaveBeenCalledOnce());
      expect(figure.root.getObjectByName('courtyard-standee')).toBeTruthy();
      updateCourtyardFigure(figure, { id: 16, portrait: '/uploads/xiaoque.jpg', courtyard_figure: 'pending' }, camera, 2, false, 'home', redraw);
      expect(figure.body.visible).toBe(false);
    } finally { vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
  it('keeps the original body until a replacement loads, then uses the same figure lying down', () => {
    const figure = avatar();
    figure.root.rotation.x = -Math.PI / 2;
    figure.root.userData.homeRegion = 'bedroom';
    updateCourtyardFigure(figure, companion, camera, 1, false, 'home');
    expect(figure.body.visible).toBe(true);
    expect(figure.leftArm.visible).toBe(true);
    const shown = figure.root.getObjectByName('courtyard-figure')!;
    expect(shown.visible).toBe(true);
    expect(shown.getObjectByName('courtyard-zzz')).toBeTruthy();
    expect(shown.rotation.x).toBe(0);
    expect(shown.rotation.y).toBe(Math.PI);
    const mesh = new THREE.Group(); mesh.name = 'courtyard-mesh'; shown.add(mesh);
    updateCourtyardFigure(figure, companion, camera, 2, false, 'home');
    expect(figure.body.visible).toBe(false);
    expect(figure.leftArm.visible).toBe(false);
  });

  it('keeps a portrait card face up when it sleeps', () => {
    const figure = avatar();
    figure.root.rotation.x = -Math.PI / 2;
    updateCourtyardFigure(figure, { id: 14, portrait: '/uploads/juanjuan.png' }, camera, 1, false, 'home');
    expect(figure.root.getObjectByName('courtyard-figure')!.rotation.y).toBe(0);
  });

  it('uses that same figure while standing in the courtyard', () => {
    const figure = avatar();
    figure.root.userData.homeRegion = 'outdoor';
    updateCourtyardFigure(figure, companion, camera, 1, true, 'home');
    expect(figure.body.visible).toBe(true);
    expect(figure.root.getObjectByName('courtyard-figure')!.visible).toBe(true);
    expect(figure.root.getObjectByName('courtyard-zzz')?.visible ?? false).toBe(false);
  });

  it('leaves scenes without a portrait or mesh on their original body', () => {
    const figure = avatar();
    updateCourtyardFigure(figure, { id: 14 }, camera, 1, false, 'home');
    expect(figure.body.visible).toBe(true);
  });
});
