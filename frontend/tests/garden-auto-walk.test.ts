import { expect, it, vi } from 'vitest';
import * as T from 'three';
import { isolateFigure } from '@/lib/garden-silhouette';
import { bindGait } from '@/lib/garden-auto-walk';

function sample(filled:(x:number,y:number)=>boolean,opaque=false) {
  const data=new Uint8ClampedArray(100*100*4);
  for(let y=0;y<100;y++) for(let x=0;x<100;x++) {
    const shade=110+Math.floor(y/2);
    data.set(filled(x,y)?[240,168,90,255]:[shade,shade,shade,opaque?255:0],4*(100*y+x));
  }
  return {width:100,height:100,data,colorSpace:'srgb'} as ImageData;
}
const person=(x:number,y:number)=>Math.hypot(x-50,y-38)<30 ||
  (y>=54 && y<91 && Math.abs(Math.abs(x-50)-14)<8);

it.each([true,false])('finds two separate feet, preserves the torso and clears the background (opaque %s)',opaque=>{
  const pixels=sample(person,opaque);
  const shape=isolateFigure(pixels)!;
  expect(shape.gait).toBe('stride');
  expect(shape.supports).toHaveLength(2);
  expect(pixels.data[4*(38*100+50)+3]).toBe(255);
  expect(pixels.data[4*(85*100+50)+3]).toBe(0);
  expect(pixels.data[3]).toBe(0);
});

it('alternates foot contact, counter-swings the arms, resets on pause and disposes the rig',()=>{
  const pixels=sample(person);
  const shape=isolateFigure(pixels)!;
  const map=new T.Texture();
  const walk=bindGait(shape,pixels,map);
  const {mesh,pose}=walk;
  const [root,tip,arm1,arm2,left,right]=mesh.skeleton.bones;
  const stride=.68+.27*shape.width/shape.height;
  const positions=mesh.geometry.attributes.position;
  const center=Math.floor(positions.count/4);
  expect(positions.getZ(center)).toBeGreaterThan(0);
  expect(positions.getZ(center+positions.count/2)).toBeLessThan(0);
  pose(0,true);
  expect(left.position.y).toBeGreaterThan(right.position.y);
  pose(stride/2,true);
  expect(left.position.y).toBeLessThan(right.position.y);
  pose(stride/4,true);
  expect(left.rotation.x*right.rotation.x).toBeLessThan(0);
  expect(arm1.rotation.x*arm2.rotation.x).toBeLessThan(0);
  expect(arm1.rotation.x*left.rotation.x).toBeLessThan(0);
  pose(stride/4,false);
  expect(root.rotation.y+tip.rotation.z).toBeCloseTo(0);
  expect(left.position.y).toBeCloseTo(right.position.y);
  expect(left.rotation.x).toBeCloseTo(0);
  const releases=[map,mesh.geometry,mesh.material,mesh.skeleton].map(o=>vi.spyOn(o,'dispose'));
  walk.dispose();
  for(const release of releases) expect(release).toHaveBeenCalledOnce();
});

it.each([['rock',26,40],['glide',42,18]] as const)('adapts a continuous base without adding feet (%s)',(kind,w,h)=>{
  const pixels=sample((x,y)=>Math.hypot((x-50)/w,(y-50)/h)<1);
  const shape=isolateFigure(pixels)!;
  expect(shape.gait).toBe(kind);
  expect(shape.supports).toEqual([]);
  const walk=bindGait(shape,pixels,new T.Texture());
  const [root,tip]=walk.mesh.skeleton.bones;
  expect(walk.mesh.skeleton.bones).toHaveLength(4);
  walk.pose(.12,true);
  expect(tip.rotation.z).not.toBeCloseTo(0);
  expect(root.rotation.y).not.toBeCloseTo(0);
  walk.pose(1,false);
  expect(root.rotation.y).toBeCloseTo(0);
  expect(tip.rotation.z).toBeCloseTo(0);
  walk.dispose();
});

it('rejects a blank, rectangular or tiny input instead of walking a framed picture',()=>{
  for(const pixels of [sample(()=>false),sample(()=>true),sample(()=>false,true),
      sample((x,y)=>x>10 && x<90 && y>10 && y<90,true),sample((x,y)=>x===50 && y===60)]) {
    expect(isolateFigure(pixels)).toBeUndefined();
  }
});
