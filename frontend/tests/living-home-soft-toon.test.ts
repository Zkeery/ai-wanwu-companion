import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildHomeWorldEnvironment, applyHomeWorldArchitectureView } from '@/lib/living-home-world-meshes';
import { applyToonScene } from '@/lib/living-scene-toon';
import { SCENE_SCALE, HOME_CARTOON_CAMERA } from '@/lib/living-scene-scale';
import { applySoftCottageView } from '@/lib/living-home-cottage';
import { applyVillaUpperView } from '@/lib/living-villa-upper-floor';
import { applySoftHomeScene } from '@/lib/living-home-soft-toon';
import { sceneRoundedBox } from '@/lib/living-scene-shapes';
import { collectHomeJourneyObstacles, setHomeJourneyDoorOpenness } from '@/lib/living-home-journey-geometry';
import { createLivingNavigation } from '@/lib/living-navigation';
import { buildRealisticHomeItem } from '@/lib/living-home-realistic-details';
import type { HomeMaterialLibrary } from '@/lib/living-home-materials';
import { disposeLivingObject } from '@/lib/living-world-engine';

const roots:THREE.Object3D[]=[];
beforeEach(()=>vi.spyOn(THREE.TextureLoader.prototype,'load').mockImplementation(()=>new THREE.Texture()));
afterEach(()=>{roots.splice(0).forEach(root=>disposeLivingObject(root));vi.restoreAllMocks();});
function world(){const root=buildHomeWorldEnvironment('summer',{resting:1,sleeping:1},{realistic:true,referenceVilla:true,toon:true});roots.push(root);applyToonScene(root,'home');return root;}
function box(root:THREE.Object3D,name:string){root.updateWorldMatrix(true,true);return new THREE.Box3().setFromObject(root.getObjectByName(name)!,true);}
function visibleBudget(root:THREE.Object3D){let draws=0,triangles=0;function visit(object:THREE.Object3D){if(!object.visible)return;if(object instanceof THREE.Mesh){draws++;triangles+=(object.geometry.index?.count??object.geometry.getAttribute('position')?.count??0)/3*(object instanceof THREE.InstancedMesh?object.count:1);}object.children.forEach(visit);}visit(root);return{draws,triangles};}

it('keeps the shared ruler at half the actual doorway and gives seats usable world dimensions',()=>{
  const root=world(),door=root.getObjectByName('home-main-entry-door')!;
  expect(door.userData.opening.top).toBe(SCENE_SCALE.doorHeight);
  expect(SCENE_SCALE.companionHeight/door.userData.opening.top).toBe(.5);
  const chair=box(root,'home-mahjong-chair-0-seat');
  expect(chair.getSize(new THREE.Vector3()).x).toBeCloseTo(SCENE_SCALE.seatWidth,5);
  expect(chair.max.y).toBeCloseTo(SCENE_SCALE.seatHeight,5);
  const stool=box(root,'home-tea-stool-seat');
  expect(stool.getSize(new THREE.Vector3()).x).toBeCloseTo(SCENE_SCALE.stoolDiameter,5);
  expect(stool.max.y).toBeCloseTo(SCENE_SCALE.seatHeight,5);
  for(const name of ['home-farmhouse-planter-left','home-farmhouse-planter-right','room-planter--4.28--0.55']){
    const object=root.getObjectByName(name);if(!object)continue;
    expect(new THREE.Box3().setFromObject(object,true).getSize(new THREE.Vector3()).y).toBeLessThanOrEqual(SCENE_SCALE.smallPropMaxHeight+.001);
  }
  const items=new THREE.Group();roots.push(items);const library=root.userData.homeMaterialLibrary as HomeMaterialLibrary;
  const bench=buildRealisticHomeItem('bench','summer',library);items.add(bench);applyToonScene(items,'home');
  const seat=bench.localToWorld(new THREE.Vector3(0,bench.userData.homeRestSeats[0].y,0));
  expect(seat.y).toBeCloseTo(SCENE_SCALE.seatHeight,5);
});

it('leaves the existing doorway passages clear after rounded geometry and furniture sizing',()=>{
  const root=world();for(const id of ['home-main-entry-door','home-room-connection-door','home-courtyard-gate'] as const)setHomeJourneyDoorOpenness(root,id,1);
  const graph=createLivingNavigation({bounds:{minX:-11.3,maxX:11.3,minZ:-8.3,maxZ:8.22},blocked:collectHomeJourneyObstacles(root,null),clearance:.2});
  expect(graph.isSegmentClear({x:-2.4,z:1.8},{x:-2.4,z:-1.4})).toBe(true);
  expect(graph.isSegmentClear({x:-1.6,z:-1.48934},{x:1.6,z:-1.48934})).toBe(true);
});

it('uses smooth gradients, local ambient occlusion and beveled volumes without fetching surfaces',()=>{
  const root=world(),wall=root.getObjectByName('home-exterior-front-low-wall-body') as THREE.Mesh;
  const colors=wall.geometry.getAttribute('color');expect(colors).toBeTruthy();
  expect(new Set(Array.from(colors.array)).size).toBeGreaterThan(6);
  expect(wall.geometry.getAttribute('sceneOcclusion')).toBeTruthy();
  expect((wall.material as THREE.MeshStandardMaterial).userData.bakedAmbientOcclusion).toBe(true);
  expect(root.getObjectByName('home-soft-contact-ambient-occlusion')).toBeTruthy();
  expect(root.getObjectByName('home-soft-garden-details')!.children.length).toBeGreaterThan(5);
  expect(THREE.TextureLoader.prototype.load).not.toHaveBeenCalled();
  const shape=sceneRoundedBox(1,2,.5);shape.computeBoundingBox();
  expect(shape.getAttribute('position').count/3).toBe(44);
  expect(shape.boundingBox!.getSize(new THREE.Vector3()).toArray()).toEqual([1,2,.5]);shape.dispose();
});

it('keeps the visible full-house geometry budget below the original realistic scene',()=>{
  const original=buildHomeWorldEnvironment('summer',{resting:1,sleeping:1},{realistic:true,referenceVilla:true});roots.push(original);
  const root=world();for(const environment of [original,root])applyHomeWorldArchitectureView(environment,'exterior',{x:13.8,y:13.8,z:22.5});applySoftCottageView(root,true);
  const before=visibleBudget(original),after=visibleBudget(root);
  expect(after.draws).toBeLessThanOrEqual(before.draws);expect(after.triangles).toBeLessThanOrEqual(before.triangles);
  console.info('Full-house scene budget',JSON.stringify({original:before,softHome:after}));
});

it('keeps a one-storey rounded exterior after the villa controller runs and restores the interior on entry',()=>{
  const root=world();applyHomeWorldArchitectureView(root,'exterior',{x:4,y:4,z:11});applyVillaUpperView(root,false,{x:4,y:4,z:11},true);applySoftCottageView(root,true);
  expect(root.getObjectByName('home-soft-cottage')!.visible).toBe(true);
  expect(root.getObjectByName('home-reference-villa-upper-and-roof')!.visible).toBe(false);
  expect(root.getObjectByName('home-villa-upper-interior')!.visible).toBe(false);
  expect(root.getObjectByName('home-main-entry-door')!.visible).toBe(true);
  applyHomeWorldArchitectureView(root,'interior',{x:-4,y:2,z:-2});applySoftCottageView(root,false);
  expect(root.getObjectByName('home-soft-cottage')!.visible).toBe(false);expect(root.getObjectByName('home-environment-indoor')!.visible).toBe(true);
});

it('frames the half-door-height companion visibly in the lower half of the 1440px desktop default',()=>{
  const camera=new THREE.PerspectiveCamera(42,1108/558,.1,160);camera.position.set(...HOME_CARTOON_CAMERA.position);camera.lookAt(...HOME_CARTOON_CAMERA.target);camera.updateMatrixWorld(true);
  const foot=new THREE.Vector3(.24,0,4.42).project(camera),head=new THREE.Vector3(.24,SCENE_SCALE.companionHeight,4.42).project(camera);
  const height=(head.y-foot.y)*558/2,centerY=(1-(head.y+foot.y)/2)*558/2;
  expect(height).toBeGreaterThan(90);expect(height).toBeLessThan(180);expect(centerY).toBeGreaterThan(558*.5);expect(centerY).toBeLessThan(558*.88);
});

it('rounds small foliage without expanding its radius or losing baked vertex positions',()=>{
  const root=new THREE.Group(),shape=new THREE.IcosahedronGeometry(.12,0);shape.translate(2,.4,1);
  const mesh=new THREE.Mesh(shape,new THREE.MeshStandardMaterial({color:'#8baa71'}));root.add(mesh);roots.push(root);
  const before=new THREE.Box3().setFromObject(mesh,true);applySoftHomeScene(root);const after=new THREE.Box3().setFromObject(mesh,true);
  expect(after.min.toArray()).toEqual(expect.arrayContaining(before.min.toArray().map(v=>expect.closeTo(v,5))));
  expect(after.max.toArray()).toEqual(expect.arrayContaining(before.max.toArray().map(v=>expect.closeTo(v,5))));
});
