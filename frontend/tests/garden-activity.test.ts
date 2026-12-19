import {expect,it,vi} from 'vitest';
import {activityJourney,type Outing} from '@/lib/garden-activity';
import {company} from '@/lib/garden-company';
import {accessible,barriers,distance,entrance} from '@/lib/garden-view';
import {readBiped} from '@/lib/biped-design';
import examples from '@/app/local-biped/examples.json';
import {plots,yardLayout} from '@/lib/garden-layout';
import type {LivingItem} from '@/lib/contracts';

const bench=plots[7];
const layout=yardLayout([{kind:'bench',id:'one',...bench.coords,stored:false} as LivingItem]);
const design=readBiped(examples[0].design)!;
const kinds:Outing['kind'][]=['sleep','rest','tea','television','observe','walk','bench','talk'];
for(const id of [1,'xiaoq','tao'] as const){
  it.each(kinds)(id+' reaches %s with the viewer and leaves on a clear spot',kind=>{
    const friends=company(vi.fn(),()=>.42);
    const plan:Outing={kind,id,run:1,cue:0,bench};
    const bounds=layout.bounds;
    const peer={id:1,pos:{x:-1,z:1.4},design,yaw:0};
    const eye=entrance();
    const trip=activityJourney(eye,friends,bounds,()=>peer,plan)!;
    expect(trip).toBeDefined();
    function tick(paused=false,leaving=false){
      const prev={...eye};
      const frame=trip.update(.05,{...plan,paused,leaving});
      const actor=frame.steps[0]??[...trip.places.values()][0];
      if(frame.steps.length)peer.pos={x:actor.x,z:actor.z};
      if(!accessible(eye,bounds)||!accessible(actor,bounds)||distance(prev,eye)>.13)throw Error('unsafe footprint');
      return frame;
    }
    let frame=tick();
    const original={...eye};
    tick(true);expect(eye).toEqual(original);
    for(let i=0;i<1200 && frame.phase!=='active';i++)frame=tick();
    expect(frame.phase).toBe('active');
    if(kind==='walk'){
      const spot={...eye};
      for(let i=0;i<85;i++)frame=tick();
      expect(distance(spot,eye)).toBeGreaterThan(.6);
    }
    if(kind==='sleep')expect(frame.offset.roll).toBeCloseTo(Math.PI/2);
    if(kind==='tea')expect(frame.tray).toBeDefined();
    if(['television','rest','bench'].includes(kind)){
      expect(frame.steps[0]?.frame.seated??[...trip.places.values()][0]?.sit).toBe(1);
      expect(frame.offset.lift).toBeGreaterThan(.23);
    }
    for(let i=0;i<40 && frame.phase!=='finished';i++)frame=tick(false,true);
    expect(frame.phase).toBe('finished');expect(frame.offset.lift).toBe(0);
    expect(frame.camera).toEqual({x:eye.x,z:eye.z});
    trip.release();
  });
}
it('rejects missing participants, absent benches, layout changes and cancels without teleporting',()=>{
  const friends=company(vi.fn()),eye=entrance();
  const plan:Outing={kind:'bench',run:1,cue:0,id:'tao'};
  expect(activityJourney(eye,friends,barriers,()=>undefined,plan)).toBeUndefined();
  plan.kind='sleep';
  expect(activityJourney(eye,friends,barriers,()=>undefined,{...plan,id:42})).toBeUndefined();
  const trip=activityJourney(eye,friends,barriers,()=>undefined,plan)!;
  expect(trip.valid(layout.bounds)).toBe(false);
  trip.update(.05,plan);
  const prev={...eye};
  expect(trip.update(.05,{...plan,leaving:true}).phase).toBe('finished');
  expect(distance(prev,eye)).toBe(0);
});

it.each([[-1,-8],[2.6,-8],[-1,-13],[3,-13]])('meets for a chat in the room at %s, %s', (x,z)=>{
  const eye={...entrance(),x,z};
  const plan:Outing={kind:'talk',id:'xiaoq',run:1,cue:0};
  const journey=activityJourney(eye,company(vi.fn()),barriers,()=>undefined,plan)!;
  expect(journey).toBeDefined();
  let frame=journey.update(.05,plan);
  for(let i=0;i<800 && frame.phase!=='active';i++)frame=journey.update(.05,plan);
  expect(frame.phase).toBe('active');
  expect(Math.abs(eye.z-z)).toBeLessThan(1.5);
  expect(Math.abs(eye.x-x)).toBeLessThan(1.5);
});

it('both cups lift, tilt, lose tea and return to the table, with all temporary props released',async()=>{
  const T=await import('three');
  const {activityProps}=await import('@/lib/garden-activity-props');
  const scene=new T.Scene();
  const plan:Outing={kind:'tea',id:1,run:1,cue:0};
  const props=activityProps(scene,plan);
  const frame=(cue:number,elapsed:number)=>props.update({elapsed,amount:1,tray:{x:0,z:0}},{...plan,cue});
  const cups=scene.children[0].children.filter(v=>v instanceof T.Group);
  expect(cups).toHaveLength(2);
  frame(1,0);frame(1,2);
  const distanceBefore=cups[0].position.distanceTo(cups[1].position);
  frame(2,2);frame(2,2.9);
  expect(cups[0].position.distanceTo(cups[1].position)).toBeLessThan(distanceBefore);
  frame(3,4);frame(3,5.375);
  for(const cup of cups){
    expect(cup.position.y).toBeGreaterThan(.75);
    expect(Math.abs(cup.rotation.x)).toBeGreaterThan(.4);
  }
  frame(3,7);
  for(const cup of cups){
    expect(cup.position.y).toBeCloseTo(.612);
    expect(cup.children.at(-1)?.scale.y).toBeCloseTo(.54);
  }
  props.dispose();
  expect(scene.children).toHaveLength(0);
});

for(const others of [['xiaoq','tao'],[2,'tao'],['xiaoq']] as Outing['id'][][]){
  it.each(kinds)('all arrive, each has their own place, and release together '+others.join(',')+' %s',kind=>{
    const eye=entrance(),companyHere=company(vi.fn(),()=>.4);
    const plan:Outing={kind,run:7,id:1,others,bench,cue:0};
    const guests=[1,2].map(id=>({id,design,yaw:0,pos:{x:id===1?-1:1.4,z:1}}));
    const trip=activityJourney(eye,companyHere,layout.bounds,id=>guests[id-1],plan)!;
    expect(trip).toBeDefined();
    const tick=(leaving=false)=>{
      const frame=trip.update(.05,{...plan,leaving});
      for(const step of frame.steps)Object.assign(guests[step.id-1],{pos:{x:step.x,z:step.z},yaw:step.frame.yaw});
      if(!leaving && frame.arrived.length<others.length+1 && kind!=='walk' && frame.amount>0)throw Error('early start');
      return frame;
    };
    let frame=tick();
    for(let i=0;i<1050 && frame.phase==='walking';i++)frame=tick();
    expect(frame.phase).toBe('active');
    expect(frame.arrived).toHaveLength(others.length+1);
    const positions=[1,...others].map(id=>{
      const pos=typeof id==='number'?guests[id-1].pos:trip.places.get(id)!;
      const offset=frame.offsets.get(id)!;
      expect(accessible(pos,layout.bounds)).toBe(true);
      return {x:pos.x+offset.x,z:pos.z+offset.z};
    });
    for(const [i,a] of positions.entries())for(const b of positions.slice(i+1))expect(distance(a,b)).toBeGreaterThan(.79);
    if(kind==='walk'){
      for(let i=0;i<360;i++)frame=tick();
      expect(frame.phase).toBe('active');
    }
    for(let i=0;i<40 && frame.phase!=='finished';i++)frame=tick(true);
    expect(frame.phase).toBe('finished');
    expect([...frame.offsets.values()].every(o=>!o.lift&&!o.roll)).toBe(true);
    trip.release();
  });
}
