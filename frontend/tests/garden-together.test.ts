import {expect,it,vi} from 'vitest';
import {residentWalks,workSpot} from '@/lib/garden-residents';
import {roomIds,rooms,areaAt} from '@/lib/garden-floor';
import {accessible,distance} from '@/lib/garden-view';
import {readBiped} from '@/lib/biped-design';
import examples from '@/app/local-biped/examples.json';
import {articulation,utterances} from '@/lib/yard-call';
import {cameraWalker} from '@/lib/biped-camera';

const person={id:77,name:'同行',image_path:null,biped:readBiped(examples[0].design)!};
it.each(roomIds)('walks to %s and turns before signalling, holds the spot and can leave',room=>{
  const group=residentWalks(()=>.35),arrived=vi.fn();
  group.sync([person]);
  const actor=group.routes.get(77)!;
  expect(group.invite(77,room,arrived)).toBe(true);
  const view=rooms[room].seat;
  group.update(view,.05,true,[]);
  expect(arrived).not.toHaveBeenCalled();
  for(let i=0;i<900&&!arrived.mock.calls.length;i++){
    const prev={...actor.pos};
    group.update(view,.05,false,[]);
    expect(accessible(actor.pos)).toBe(true);
    expect(distance(actor.pos,prev)).toBeLessThan(.12);
  }
  expect(arrived).toHaveBeenCalledTimes(1);
  expect(areaAt(actor.pos)).toBe(room);
  for(let i=0;i<90;i++)group.update(view,.05,false,[]);
  expect(arrived).toHaveBeenCalledTimes(1);
  expect(distance(actor.pos,workSpot(room))).toBeLessThan(.02);
  group.invite(77,null,arrived);
  for(let i=0;i<200;i++)group.update(view,.05,false,[]);
  expect(distance(actor.pos,workSpot(room))).toBeGreaterThan(.1);
});
it('does not finish a cancelled task or accept a removed resident',()=>{
  const g=residentWalks(),done=vi.fn();
  g.sync([person]);g.invite(77,'kitchen',done);
  g.invite(77,null,done);
  for(let i=0;i<900;i++)g.update(rooms.kitchen.seat,.05,false,[]);
  expect(done).not.toHaveBeenCalled();
  g.sync([]);expect(g.invite(77,'kitchen',done)).toBe(false);
});
it('distinguishes silence, speech onset, a pause and interrupted recording',()=>{
  const onset=vi.fn(),send=vi.fn();
  const v=utterances(16000,onset,send);
  const feed=(ms:number,x=0)=>{for(let i=0;i<ms;i+=10)v.push(new Float32Array(160).fill(x));};
  feed(800);feed(20,.15);feed(300);
  expect(onset).not.toHaveBeenCalled();
  feed(70,.1);
  expect(onset).toHaveBeenCalledOnce();
  feed(500,.2);feed(240);feed(150,.18);
  expect(send).not.toHaveBeenCalled();
  feed(700);expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][0].type).toBe('audio/wav');
  feed(400,.08);v.reset();feed(800);
  expect(send).toHaveBeenCalledOnce();
});
it('uses separate mouth geometry and only approximates local speech boundaries',()=>{
  for(const {design} of examples){
    const actor=cameraWalker(readBiped(design));
    expect(actor.parts.some(p=>p.name.startsWith('speech-'))).toBe(true);
  }
  expect(articulation('吗',.1)[0]).toBe(0);
  expect(articulation('鱼',.4)[1]).toBeLessThan(articulation('你',.4)[1]);
  expect(articulation('。',.4)[0]).toBe(0);
});

it.each(['lounge','kitchen'] as const)('keeps the near aisle clear in %s while the invited partner helps',async room=>{
  const {company}=await import('@/lib/garden-company');
  const group=company(vi.fn(),()=>.43);
  for(let frame=0;frame<800;frame++)group.update(rooms[room].seat,.05,false,null,room);
  expect(areaAt(group.position('xiaoq'))).toBe(room);
  expect(distance(group.position('xiaoq'),workSpot(room))).toBeGreaterThan(1);
});

it('follows through each door and turns toward the caller without teleporting',()=>{
  const group=residentWalks(()=>.35);
  group.sync([person]);
  const r=group.routes.get(person.id)!;
  for(const eye of [...roomIds.map(room=>rooms[room].seat),{x:-1,z:4.55,yaw:0}]){
    for(let i=0;i<1300;i++){
      const before={...r.pos};
      group.update(eye,.05,false,[],person.id);
      expect(accessible(r.pos)).toBe(true);
      expect(distance(before,r.pos)).toBeLessThan(.12);
    }
    expect(areaAt(r.pos)).toBe(areaAt(eye));
    expect(distance(r.pos,eye)).toBeLessThan(2.65);
    const diff=Math.atan2(eye.x-r.pos.x,eye.z-r.pos.z)-r.yaw;
    expect(Math.cos(diff)).toBeGreaterThan(.92);
  }
  const before={...r.pos};
  for(let i=0;i<300;i++)group.update({x:-1,z:4.55},.05,false,[]);
  expect(distance(before,r.pos)).toBeGreaterThan(.1);
});

it('animates generated faces, then releases the mouth on silence and restores the smile',async()=>{
  const {expression}=await import('@/lib/biped-expression');
  const {footwork}=await import('@/lib/biped-motion');
  for(const design of [examples[0].design,{...examples[8].design,shape:'box',material:'gloss'}]){
    const actor=cameraWalker(readBiped(design));
    const update=expression(actor,1);
    const mouth=actor.parts.find(p=>p.name==='call-lips')!;
    const eye=actor.head.getObjectByName('blinking-eye')!;
    const gaze=actor.head.getObjectByName('gaze')!;
    const dimensions=()=>{
      mouth.geometry.computeBoundingBox();
      const bounds=mouth.geometry.boundingBox!;
      return [bounds.max.x-bounds.min.x,bounds.max.y-bounds.min.y];
    };
    const pose=footwork(0,1,0,.34,0);
    actor.apply(pose,1);
    update(.05,1.187,.7,false,0,true,'speaking',.9,.6);
    expect(eye.scale.y).toBeLessThan(.1);
    expect(gaze.position.x).toBeGreaterThan(0);
    const round=dimensions();
    actor.apply(pose,2);
    update(.05,2,.3,false,0,true,'speaking',.28,1.22);
    expect(dimensions()[0]).toBeGreaterThan(round[0]);
    expect(dimensions()[1]).toBeLessThan(round[1]);
    update(.05,2.05,0,false,0,false,'listening');
    expect(dimensions()[1]).toBeLessThan(.016);
    update(.05,2.1,0,false,0,false);
    expect(mouth.visible).toBe(false);
    expect(actor.head.getObjectByName('rest-smile')?.visible).toBe(true);
  }
});

it('takes the guided destination into account before the viewer arrives',()=>{
  const group=residentWalks(()=>.35);
  group.sync([person]);
  const r=group.routes.get(person.id)!;
  const eye={x:-1,z:4.55,yaw:0};
  const desk=rooms.kitchen.seat;
  group.update(eye,.04,false,[],person.id,desk);
  const end=r.path.at(-1)!;
  expect(areaAt(end)).toBe('kitchen');
  expect(end.x).toBeGreaterThan(desk.x);
  expect(Math.abs(end.z-desk.z)).toBeLessThan(.6);
  const before={...r.pos};
  for(let i=0;i<85;i++)group.update(eye,.04,false,[],person.id,desk);
  expect(distance(r.pos,before)).toBeGreaterThan(.1);
  group.update(eye,.04,false,[],person.id);
  expect(r.goal).toBe('yard');
});
