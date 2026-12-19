import {expect,it,vi} from 'vitest';
import * as T from 'three';
import {sculptWalker} from '@/lib/garden-sculpt';
import {company} from '@/lib/garden-company';
import {pondJourney} from '@/lib/garden-pond-friends';
import {walkers} from '@/lib/garden-walk';
import {accessible,barriers,clear,distance,entrance,waterside} from '@/lib/garden-view';

it.each(walkers)('folds the hind legs of %s with feet grounded and restores the standing pose',id=>{
  const model=sculptWalker(id);
  const {root}=model;
  const body=root.children[0];
  const matrices=()=>{
    root.updateMatrixWorld(true);
    return root.children.map(o=>o.matrixWorld.clone());
  };
  model.pose(0,0);
  const before=matrices();
  const belly=()=>new T.Box3().setFromObject(body,true).min.y;
  expect(belly()).toBeGreaterThan(.15);
  for(let step=0;step<=20;step++){
    model.pose(0,0,step/20);
    root.updateMatrixWorld(true);
    for(const hip of root.children.slice(1)){
      const paw=hip.children[0].children[0];
      expect(paw.getWorldPosition(new T.Vector3()).y).toBeCloseTo(.063,5);
    }
  }
  expect(belly()).toBeGreaterThanOrEqual(0);
  expect(belly()).toBeLessThan(.008);
  expect(body.rotation.x).toBeLessThan(-.45);
  const hips=root.children.slice(1).map(h=>h.position.y).sort();
  expect(hips[1]).toBeLessThan(.22);
  expect(hips[2]).toBeGreaterThan(.35);
  model.pose(0,0,0);
  expect(matrices()).toEqual(before);
});

it.each([null,...walkers])('walks to the bank from the current poses before sitting (%s) and rejoins the stroll',id=>{
  const friends=company(vi.fn(),()=>.42);
  const eye=entrance();
  for(let n=0;n<3;n++){
    const start={...eye};
    const trip=pondJourney(eye,friends,id)!;
    expect([...trip.places.keys()].sort()).toEqual(id?[id]:[...walkers].sort());
    for(const [k,p] of trip.places)expect(distance(friends.position(k),p)).toBe(0);
    expect(distance(start,eye)).toBe(0);
    let down=false;
    for(let i=0;i<550;i++){
      const before={...eye};
      const points=Array.from(trip.places.values(),p=>({...p}));
      const state=trip.update(.04,true)!;
      if(distance(before,eye)>.07 || !clear(before,eye) || Math.abs(eye.yaw-before.yaw)>.093)throw Error('camera jumped');
      Array.from(trip.places.values()).forEach((p,j)=>{
        if(!clear(points[j],p)||distance(points[j],p)>.061)throw Error('companion jumped');
        if(state.height<1.52){
          expect(p.path).toHaveLength(0);
          expect(p.sit).toBeGreaterThan(0);
          expect(distance(eye,before)).toBe(0);
        }else expect(p.sit).toBe(0);
      });
      if(state.phase==='seated'){down=true;break;}
    }
    expect(down).toBe(true);
    const bank={...eye};
    if(id)expect(distance(eye,waterside)).toBeCloseTo(0);
    for(let i=0;i<20;i++)trip.update(.04,false);
    expect(distance(bank,eye)).toBe(0);
    for(const [guest,seat] of trip.places)expect(distance(friends.position(guest),seat)).toBeLessThan(.001);
    for(let i=0;i<420;i++){
      const before=walkers.map(k=>({...friends.position(k)}));
      friends.update(eye,.04,false,null);
      walkers.forEach((k,j)=>{
        const now=friends.position(k);
        if(!accessible(now)||!clear(before[j],now)||distance(before[j],now)>.11)throw Error('invalid route');
      });
    }
    expect(friends.yardWalkers()).toHaveLength(2);
  }
});

it('pauses, cancels where everyone stands and leaves room helpers alone',()=>{
  const friends=company(vi.fn());
  expect(friends.invite('xiaoq','lounge')).toBe(true);
  const eye=entrance(),trip=pondJourney(eye,friends,null)!;
  expect([...trip.places.keys()]).toEqual(['tao']);
  for(let i=0;i<24;i++)trip.update(.04,true);
  const before={...eye},tao={...trip.places.get('tao')!};
  for(let i=0;i<10;i++)trip.update(0,true);
  expect(eye).toEqual(before);
  expect(distance(trip.places.get('tao')!,tao)).toBe(0);
  expect(trip.update(.04,false)?.finished).toBe(true);
  expect(distance(friends.position('tao'),tao)).toBe(0);
  expect(eye).toEqual(before);
  expect(friends.busy('xiaoq')).toBe(true);
});

it('takes an unobstructed route around the water and furniture even with reduced motion, or stays put',()=>{
  const friends=company(vi.fn());
  const eye={x:-4,z:-3.4,yaw:2.93,pitch:.1};
  const bounds=[...barriers,{left:-2,right:-1,back:.51,front:1.25}];
  const trip=pondJourney(eye,friends,null,bounds)!;
  expect(trip.places.size).toBe(2);
  let seated=false;
  for(let i=0;i<650;i++){
    const old={...eye};
    const frame=trip.update(.05,true,true)!;
    if(!clear(old,eye,bounds)||distance(old,eye)>.087)throw Error('camera clipped');
    if(frame.phase==='seated'){seated=true;break;}
  }
  expect(seated).toBe(true);
  const before={...eye};
  const wall={left:-5,right:-2,back:2.1,front:3.6};
  expect(pondJourney(eye,friends,null,[...bounds,wall])).toBeUndefined();
  expect(eye).toEqual(before);
});
