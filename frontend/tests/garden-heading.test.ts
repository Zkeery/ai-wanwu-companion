import * as T from 'three';
import { it,expect } from 'vitest';
import { steer } from '@/lib/garden-heading';
import { bodyVolume } from '@/lib/garden-volume';
import { company } from '@/lib/garden-company';
import { residentWalks } from '@/lib/garden-residents';
import { walkers } from '@/lib/garden-walk';
import { entrance } from '@/lib/garden-view';
import { rooms } from '@/lib/garden-floor';

const origin={x:0,z:0};
it('turns by the short arc at the seam and turns before walking backwards',()=>{
  const actor={yaw:Math.PI-.05};
  steer(actor,origin,{x:-.05,z:-1},.05);
  expect(actor.yaw).toBeGreaterThan(Math.PI);
  expect(actor.yaw).toBeLessThan(Math.PI+.06);
  actor.yaw=0;
  const goal={x:0,z:-1};
  expect(steer(actor,origin,goal,.05)).toBe(0);
  expect(actor.yaw).toBeCloseTo(.39);
  for(let i=0;i<8;i++) steer(actor,origin,goal,.05);
  expect(actor.yaw).toBeCloseTo(Math.PI);
  expect(steer(actor,origin,goal,.05)).toBe(1);
  steer(actor,origin,origin,.1);
  expect(actor.yaw).toBeCloseTo(Math.PI);
});

it('faces the actual path through the door, holds during pause and never spins toward the viewer',()=>{
  const friends=company(()=>{},()=>.5),people=residentWalks(()=>.5);
  people.sync([{id:100,name:'梨',image_path:null}]);
  const resident=people.routes.get(100)!;
  const read=()=>[
    ...walkers.map(id=>({...friends.position(id),yaw:friends.appearance(id,false).yaw})),
    {...resident.pos,yaw:resident.yaw}
  ];
  const steps=[0,0,0];
  let before=read();
  for(let i=0;i<400;i++) {
    const pause=i>=102 && i<121;
    const eye=pause?{x:3,z:4}:i<90?entrance():rooms.lounge.seat;
    friends.update(eye,.05,pause,null);
    people.update(eye,.05,pause,[]);
    const after=read();
    if(pause) expect(after).toEqual(before);
    after.forEach(({x,z,yaw},j)=>{
      const dx=x-before[j].x,dz=z-before[j].z;
      expect(Math.abs(yaw-before[j].yaw)).toBeLessThanOrEqual(.390001);
      if(Math.hypot(dx,dz)<.00001) return;
      steps[j]++;
      expect((Math.sin(yaw)*dx+Math.cos(yaw)*dz)/Math.hypot(dx,dz)).toBeGreaterThan(.76);
    });
    before=after;
  }
  expect(steps.every(s=>s>50)).toBe(true);
});

it('has a pickable side and an independently coloured back with no front artwork',()=>{
  const data=new Uint8ClampedArray(100*100*4);
  for(let i=0;i<10000;i++){
    const d=Math.hypot(i%100-50,Math.floor(i/100)-50);
    if(d<45) data.set(d<9?[255,0,0,255]:[10,190,10,255],4*i);
  }
  const g=bodyVolume({width:100,height:100,data} as ImageData,{width:100,height:100,top:0,left:0});
  const body=new T.Mesh(g,new T.MeshBasicMaterial());
  const center=new T.Vector3(0,.5,0);
  for(const pos of [new T.Vector3(0,.5,-3),new T.Vector3(3,.5,0),new T.Vector3(-3,.5,0),new T.Vector3(0,.5,3)]) {
    const ray=new T.Raycaster(pos,center.clone().sub(pos).normalize());
    const hit=ray.intersectObject(body)[0];
    expect(hit.distance).toBeLessThan(2.8);
    if(pos.z===0) continue;
    const pigment=g.getAttribute('surface'),i=hit.face!.a;
    expect(pigment.getW(i)).toBe(pos.z<0?0:1);
    expect(pigment.getY(i)).toBeGreaterThan(.3);
    expect(pigment.getX(i)).toBeLessThan(.02);
  }
  body.material.dispose();g.dispose();
});
