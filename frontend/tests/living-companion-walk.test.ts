import * as THREE from 'three';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindCompanionWalk, companionWalk } from '@/lib/living-companion-walk';

// The original private model and the Blender export are never shipped in Git.
const modelPath = path.resolve('../assets/blender/home-pilot/xiaoq-walk-preview.glb');
const originalPath = path.resolve('../.runtime/desktop-life-fix-20261028/uploads/meshes/16.glb');
const withWalkModel = it.skipIf(!existsSync(modelPath));
function json(data: Buffer) { return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString()); }
function imageHash(data: Buffer) {
  const doc=json(data),view=doc.bufferViews[doc.images[0].bufferView],start=28+data.readUInt32LE(12)+(view.byteOffset??0);
  return createHash('sha256').update(data.subarray(start,start+view.byteLength)).digest('hex');
}
async function load() {
  const asset = readFileSync(modelPath);
  // Decode real skin/animation buffers; replace image material in memory only
  // so jsdom never downloads or decodes an image. Image bytes are checked separately.
  const doc=json(asset),oldSize=asset.readUInt32LE(12);
  delete doc.images;delete doc.textures;
  doc.materials=doc.materials.map(()=>({pbrMetallicRoughness:{baseColorFactor:[1,1,1,1]}}));
  const text=JSON.stringify(doc),size=Math.ceil(Buffer.byteLength(text)/4)*4;
  const binary=asset.subarray(20+oldSize);
  const buffer=new ArrayBuffer(20+size+binary.length),bytes=new Uint8Array(buffer),view=new DataView(buffer);
  bytes.set([103,108,84,70]);view.setUint32(4,2,true);view.setUint32(8,buffer.byteLength,true);
  view.setUint32(12,size,true);view.setUint32(16,0x4e4f534a,true);bytes.fill(32,20,20+size);
  bytes.set(Buffer.from(text),20);bytes.set(binary,20+size);
  const model=await new GLTFLoader().parseAsync(buffer,'');
  const gait=bindCompanionWalk(model.scene,model.animations)!;
  let mesh!:THREE.SkinnedMesh;
  model.scene.traverse(object=>{if(object instanceof THREE.SkinnedMesh)mesh=object;});
  function vertices() {
    model.scene.updateMatrixWorld(true);mesh.skeleton.update();
    return Array.from({length:mesh.geometry.getAttribute('position').count},(_,i)=>mesh.localToWorld(mesh.getVertexPosition(i,new THREE.Vector3())));
  }
  return {model,gait,mesh,vertices};
}

it.skipIf(!existsSync(modelPath) || !existsSync(originalPath))('adds a real skin and two clips while preserving the exact original texture and vertex count',async()=>{
  const asset = readFileSync(modelPath), original = readFileSync(originalPath);
  expect(imageHash(asset)).toBe(imageHash(original));
  const {model,mesh}=await load();
  expect(mesh.skeleton.bones).toHaveLength(9);
  expect(model.animations.map(c=>c.name)).toEqual(expect.arrayContaining(['XiaoqWalk','XiaoqStand']));
  const old=json(original);expect(mesh.geometry.getAttribute('position').count).toBe(old.accessors[old.meshes[0].primitives[0].attributes.POSITION].count);
});

withWalkModel('moves the actual paw vertices through a stride while leaving head vertices fixed',async()=>{
  const {gait,vertices}=await load();
  const rest=vertices(),pawIds=rest.flatMap((v,i)=>v.y<.22&&v.z>.65?[i]:[]),head=rest.findIndex(v=>v.y>1.5);
  expect(pawIds.length).toBeGreaterThan(30);expect(head).toBeGreaterThan(-1);
  gait.sample({now:0,position:new THREE.Vector3(),motion:true});
  let maximumPawDelta=0,maximumHeadDelta=0,maximumLift=0;
  for(let frame=1;frame<=24;frame++){
    gait.sample({now:frame*.05,position:new THREE.Vector3(0,0,frame*.025),motion:true});
    const pose=vertices();
    for(const i of pawIds){maximumPawDelta=Math.max(maximumPawDelta,pose[i].distanceTo(rest[i]));maximumLift=Math.max(maximumLift,pose[i].y-rest[i].y);}
    maximumHeadDelta=Math.max(maximumHeadDelta,pose[head].distanceTo(rest[head]));
  }
  expect(maximumPawDelta).toBeGreaterThan(.12);expect(maximumLift).toBeGreaterThan(.05);
  expect(maximumHeadDelta).toBeLessThan(.00001);
});

withWalkModel('advances by distance at different frame rates and does not step when the camera redraws in place',async()=>{
  const a=await load(),b=await load();
  let resultA, resultB;
  for(let i=0;i<=20;i++)resultA=a.gait.sample({now:i/20,position:new THREE.Vector3(0,0,i*.02),motion:true});
  for(let i=0;i<=40;i++)resultB=b.gait.sample({now:i/40,position:new THREE.Vector3(0,0,i*.01),motion:true});
  expect(resultA!.phase).toBeCloseTo(resultB!.phase,8);
  const phase=resultA!.phase;
  for(let i=1;i<=30;i++)resultA=a.gait.sample({now:1+i*.05,position:new THREE.Vector3(0,0,.4),motion:true});
  expect(resultA!.phase).toBe(phase);expect(resultA!.amplitude).toBe(0);
});

withWalkModel('freezes the bone pose during pause, ignores paused travel and resets a suspended seated/sleeping pose',async()=>{
  const {gait,mesh}=await load();
  gait.sample({now:0,position:new THREE.Vector3(),motion:true});
  gait.sample({now:.05,position:new THREE.Vector3(0,0,.025),motion:true});
  const snapshot=()=>mesh.skeleton.bones.map(b=>b.position.toArray());
  const pose=snapshot();
  const paused=gait.sample({now:10,position:new THREE.Vector3(0,0,2),motion:false});
  expect(snapshot()).toEqual(pose);
  const resumed=gait.sample({now:10.05,position:new THREE.Vector3(0,0,2),motion:true});
  expect(resumed.phase).toBe(paused.phase);
  expect(gait.sample({now:10.1,position:new THREE.Vector3(0,0,2),motion:true,suspended:true})).toMatchObject({amplitude:0,phase:0});
});

withWalkModel('releases the mixer and shared skin resources when the authored model is removed',async()=>{
  const {model,mesh}=await load();
  const dispose=vi.spyOn(mesh.skeleton,'dispose');
  const parent=new THREE.Group();parent.add(model.scene);parent.remove(model.scene);
  expect(dispose).toHaveBeenCalledOnce();expect(companionWalk(model.scene)).toBeUndefined();
});
