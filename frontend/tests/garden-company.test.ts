import { expect, it, vi } from 'vitest';
import { company } from '@/lib/garden-company';
import { areaAt, porch, roomIds, rooms, type Area } from '@/lib/garden-floor';
import { accessible, clear, distance, entrance, trail, walkTrail } from '@/lib/garden-view';
import { walkers } from '@/lib/garden-walk';

function journey(seed=17) {
  const arrived=vi.fn();
  const friends=company(arrived,()=>((seed=seed*16807%2147483647)/2147483647));
  const eye=entrance();
  const positions=()=>walkers.map(id=>({...friends.position(id)}));
  const dt=.05;
  function walk(ticks:number,paused=false) {
    for(let i=0;i<ticks;i++) {
      const before=positions();
      friends.update(eye,dt,paused,null);
      const after=positions();
      after.forEach((p,j)=>{
        if(!accessible(p) || !clear(before[j],p) || distance(before[j],p)>.19)
          throw Error(JSON.stringify({before,after,eye}));
      });
      if(distance(after[0],after[1])<.75) throw Error('overlap '+JSON.stringify(after));
    }
  }
  function go(area:Area) {
    const path=trail(eye,area==='yard'?porch:rooms[area].seat);
    expect(path.length).toBeGreaterThan(0);
    while(path.length) {
      walkTrail(eye,path,dt*2.35);
      walk(1);
    }
  }
  return {friends,eye,arrived,walk,positions,go};
}

it('walks through all rooms, roams on both sides, then resumes the yard stroll',()=>{
  const {friends,go,walk,arrived,positions}=journey();
  for(const room of ['lounge','kitchen','bath','bedroom','lounge'] as const) {
    go(room);
    walk(185);
    const start=positions();
    expect(start.map(areaAt),JSON.stringify(start)).toEqual([room,room]);
    const moved=[false,false];
    for(let i=0;i<120;i++) {
      walk(2);
      positions().forEach((p,j)=>{
        if(distance(start[j],p)>.45) moved[j]=true;
        expect(areaAt(p)).toBe(room);
      });
    }
    expect(moved).toEqual([true,true]);
  }
  go('yard');
  walk(220);
  expect(friends.yardWalkers()).toHaveLength(2);
  expect(arrived).not.toHaveBeenCalled();
});

it('redirects both friends on rapid turns and resumes from exactly the paused positions',()=>{
  const {go,walk,positions,arrived}=journey(42);
  go('lounge');
  const doorway=positions();
  walk(100,true);
  expect(positions()).toEqual(doorway);
  go('yard');
  go('bath');
  go('bedroom');
  go('kitchen');
  walk(220);
  expect(positions().map(areaAt)).toEqual(['kitchen','kitchen']);
  expect(arrived).not.toHaveBeenCalled();
});

it('only the invited friend contributes once at the work position and can be released',()=>{
  for(const id of walkers) for(const room of roomIds) {
    const {friends,walk,arrived,eye,positions}=journey();
    Object.assign(eye,rooms[room].seat);
    walk(200);
    expect(friends.invite(id,room)).toBe(true);
    walk(240);
    expect(arrived.mock.calls,JSON.stringify({id,room,pos:positions()})).toEqual([[room,id]]);
    const spot={...friends.position(id)};
    expect(areaAt(spot)).toBe(room);
    if(id==='xiaoq') expect(spot).toEqual(rooms[room].friend);
    else expect(spot.z).toBeLessThan(rooms[room].seat.z);
    friends.invite(id,null);
    walk(32);
    expect(distance(friends.position(id),spot)).toBeGreaterThan(.1);
  }
});

it('cancels a pending invitation without completing it, and holds the speaker in place',()=>{
  const {friends,walk,arrived,eye}=journey();
  Object.assign(eye,rooms.bath.seat);
  friends.invite('tao','bath');
  walk(9);
  friends.invite('tao',null);
  walk(220);
  const before={...friends.position('tao')};
  for(let i=0;i<200;i++) friends.update(eye,.05,false,'tao');
  expect(friends.position('tao')).toEqual(before);
  expect(arrived).not.toHaveBeenCalled();
});

it('leaves a paused companion in place when inviting the other to the same furniture',()=>{
  const {walk,eye,positions,friends,arrived}=journey();
  Object.assign(eye,rooms.lounge.seat);
  walk(105);
  const [first]=positions();
  expect(distance(first,rooms.lounge.friend)).toBeLessThan(.76);
  friends.invite('tao','lounge');
  walk(140,true);
  expect(positions()[0]).toEqual(first);
  expect(arrived.mock.calls).toEqual([['lounge','tao']]);
});

it('keeps separate activity sides at the bed regardless of the moment of invitation',()=>{
  for(const ticks of [90,135,167,198,267,341,387,460]) {
    const {walk,eye,friends,arrived,positions}=journey(ticks);
    Object.assign(eye,rooms.bedroom.seat);
    walk(ticks);
    friends.invite('tao','bedroom');
    walk(120);
    expect(arrived.mock.calls,JSON.stringify({ticks,pos:positions()})).toEqual([['bedroom','tao']]);
    expect(positions()[0].z).toBeGreaterThan(rooms.bedroom.seat.z);
    expect(positions()[1].z).toBeLessThan(rooms.bedroom.seat.z);
  }
});

it('handles different yard starting points, interruptions and return paths',()=>{
  for(let seed=1;seed<=10;seed++) {
    const {walk,go,positions,friends}=journey(seed*31);
    walk(seed*47);
    go(roomIds[seed%4]);
    walk(seed*9);
    go(roomIds[(seed+2)%4]);
    walk(230);
    expect(positions().map(areaAt),JSON.stringify({seed,pos:positions()})).toEqual(Array(2).fill(roomIds[(seed+2)%4]));
    go('yard');
    walk(260);
    expect(friends.yardWalkers(),JSON.stringify({seed,pos:positions()})).toHaveLength(2);
  }
},15000);

it('turns a stationary caller toward the listener without moving their feet',()=>{
  const friends=company(vi.fn());
  const before={...friends.position('tao')};
  const eye={...before,x:before.x-.5};
  for(let i=0;i<20;i++)friends.faceListener('tao',eye,.05);
  expect(friends.position('tao')).toEqual(before);
  expect(friends.appearance('tao',true).yaw).toBeCloseTo(-Math.PI/2);
  expect(friends.appearance('xiaoq',true).yaw).toBe(0);
});
