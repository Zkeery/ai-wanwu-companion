import type { footwork } from './biped-motion';
import { segment } from './biped-travel';
import { areaAt, rooms, type Room, type Area } from './garden-floor';
import { accessible, barriers, clear, distance, trail, walkTrail, type Point } from './garden-view';
import type { Character } from './contracts';
import { steer } from './garden-heading';

export type Resident = Pick<Character,'id'|'name'|'image_path'|'biped'>;
export function residentsHere(people:Character[]) {
  const ready=people.filter(p=>p.status==='ready' && Number.isSafeInteger(p.id) && p.id>0);
  return Array.from(new Map(ready.map(p=>[p.id,p])).values());
}

// These points stay in front of the main furniture. Paths between them still
// have to pass the same door and obstacle checks as the viewer.
const stops:Record<Area,Point[]> = {
  yard:[{x:-1.68,z:1.05},{x:-.36,z:.2},{x:-1.8,z:-2.72},{x:1.42,z:-1.35},{x:2.1,z:1.14},{x:-1.45,z:2.78},{x:.9,z:-2.26},{x:3.6,z:-1.75}],
  lounge:[{x:-3.26,z:-7.15},{x:-3.26,z:-9.28},{x:-4.17,z:-6.8},{x:-3.9,z:-9.56},{x:-3.24,z:-7.68},{x:-3.24,z:-8.73}],
  kitchen:[{x:3.68,z:-7.28},{x:3.57,z:-9.18},{x:4.45,z:-6.78},{x:4.6,z:-9.6},{x:3.93,z:-7.65},{x:3.95,z:-8.78}],
  bedroom:[{x:-3.15,z:-12.25},{x:-3.06,z:-14.04},{x:-4.38,z:-11.66},{x:-3.19,z:-11.65},{x:-3.61,z:-13.74},{x:-3.65,z:-14.47}],
  bath:[{x:4.15,z:-12.35},{x:4.28,z:-13.89},{x:4.88,z:-11.64},{x:3.45,z:-14.3},{x:4.75,z:-13.4},{x:3.67,z:-11.69}],
};

// Work on the near side so the two strolling companions keep their own aisles.
export const workSpot=(room:Room):Point=>room==='kitchen'?{x:3.78,z:-7.44}:
  room==='lounge'?{x:-3.19,z:-7.53}:rooms[room].friend;
type Route = {
  pos:Point; path:Point[]; goal:Area; next:number; wait:number;
  calling?:boolean;
  anchor?:Point;
  design?:Resident['biped'];
  plan?:ReturnType<typeof segment>;
  pose?:ReturnType<typeof footwork>;
  task?:{room:Room; arrived:()=>void; ready:boolean};
  step:number; moving:boolean; delay:number; yaw:number;
};

export function residentWalks(random=Math.random) {
  const routes=new Map<number,Route>();
  let previousBounds=barriers;
  function sync(people:Resident[],bounds=barriers) {
    const ids=new Set(people.map(person=>person.id));
    for(const id of routes.keys()) if(!ids.has(id)) routes.delete(id);
    for(const {id,biped} of people) {
      const current=routes.get(id);
      if(current && accessible(current.pos,bounds)) {
        if(JSON.stringify(current.design)!==JSON.stringify(biped)){
          current.plan=undefined;current.pose=undefined;current.design=biped;
        }
        if(bounds!==previousBounds && current.path.some((p,i)=>!clear(current.path[i-1]??current.pos,p,bounds))) {
          current.path=[]; current.wait=0;
        }
        continue;
      }
      const points=stops.yard.filter(p=>accessible(p,bounds));
      const start=points.find(p=>Array.from(routes.values()).every(r=>distance(r.pos,p)>.68))??points[0];
      if(!start) continue;
      const index=routes.size;
      routes.set(id,{design:biped,pos:{...start},path:[],goal:'yard',next:index,wait:1.3+index*.24,
        step:0,moving:false,delay:0,yaw:0});
    }
    previousBounds=bounds;
  }

  function plan(id:number,r:Route,eye:Point,area:Area,others:Point[]) {
    const options=stops[area];
    const reserved=[...others,...Array.from(routes,([key,v])=>key===id?null:(v.path.at(-1)??v.pos))
      .filter((p):p is Point=>!!p)];
    if(r.calling){
      // Approach a clear spot near the viewer, never snap across a wall.
      const yaw='yaw' in eye && typeof eye.yaw==='number'?eye.yaw:0;
      for(const angle of [0,.19,-.19,.43,-.43,.68,-.68,1.4,-1.4,2.5,-2.5]){
        const target={x:eye.x+1.6*Math.sin(yaw+angle),z:eye.z-1.6*Math.cos(yaw+angle)};
        if(areaAt(target)!==area || !accessible(target,previousBounds) || !clear(eye,target,previousBounds)
          || reserved.some(p=>distance(target,p)<.77))continue;
        const route=trail(r.pos,target,undefined,previousBounds);
        if(route.length){r.path=route;return;}
      }
    }
    const candidates=options.map((_,i)=>options[(i+r.next)%options.length])
      .filter(p=>accessible(p,previousBounds) && distance(eye,p)>1.5 && distance(r.pos,p)>.55);
    // Prefer a clear line of sight as well as free floor space. At a room
    // entrance, two separate spots can look like a single companion.
    const crowding=(p:Point)=>reserved.reduce((cost,q)=>{
      if(distance(p,q)<.78) return cost+3;
      if(areaAt(q)!==area) return cost;
      const dot=(p.x-eye.x)*(q.x-eye.x)+(p.z-eye.z)*(q.z-eye.z);
      return cost+Number(dot>.946*distance(p,eye)*distance(q,eye));
    },0);
    candidates.sort((a,b)=>crowding(a)-crowding(b));
    for(const p of candidates) {
      const path=trail(r.pos,p,undefined,previousBounds);
      if(!path.length) continue;
      r.path=path;
      r.next=(options.indexOf(p)+1+Math.floor(random()*2))%options.length;
      return;
    }
    r.wait=1;
  }

  function invite(id:number,room:Room|null,arrived:()=>void) {
    const r=routes.get(id);
    if(!r?.design)return false;
    const path=room?trail(r.pos,workSpot(room),undefined,previousBounds):[];
    if(room && !path.length)return false;
    r.task=room?{room,arrived,ready:false}:undefined;
    r.path=path;r.plan=undefined;r.wait=0;r.delay=0;
    return true;
  }

  function update(eye:Point,dt:number,paused:boolean,others:Point[],caller?:number,destination?:Point) {
    const area=areaAt(eye);
    for(const [id,r] of routes) {
      r.moving=false;
      if(paused || !dt) continue;
      const calling=id===caller && !!r.design;
      if(!!r.calling!==calling){
        r.calling=calling;r.anchor=undefined;
        if(!r.task){r.path=[];r.plan=undefined;r.wait=0;}
      }
      if(r.task && !r.path.length){
        const task=r.task;
        if(task.ready)continue;
        const spot=workSpot(task.room);
        if(distance(spot,r.pos)>.02){
          r.path=trail(r.pos,spot,undefined,previousBounds);
          if(!r.path.length)continue;
        }else if(r.design){
          const face=rooms[task.room].seat;
          r.plan??=segment(r.pos,r.pos,r.yaw,r.design,undefined,Math.atan2(face.x-r.pos.x,face.z-r.pos.z));
          r.plan.elapsed+=dt;
          const turn=r.plan.sample(r.plan.elapsed);
          r.pose=turn.frame;r.yaw=turn.frame.yaw;
          if(turn.done && area===task.room){task.ready=true;r.plan=undefined;task.arrived();}
          continue;
        }
      }
      // Follow the selected destination from the start of a guided walk.
      // In free walk, refresh only after actual displacement, never a head turn.
      const goal=calling && destination?destination:eye;
      const place=areaAt(goal);
      const movedAway=calling && (!r.anchor || distance(goal,r.anchor)>1.45);
      if(!r.task && (r.goal!==place || movedAway)) {
        if(calling)r.anchor={x:goal.x,z:goal.z};
        r.plan=undefined;r.goal=place; r.path=[]; r.wait=0; r.delay=0;
      }
      if(!r.task && r.path.length && distance(r.path.at(-1)!,goal)<.9) { r.path=[];r.wait=0; }
      if(calling && !r.task && r.design && !movedAway && !r.path.length && areaAt(r.pos)===place && area===place
        && distance(r.pos,eye)>1.2 && distance(r.pos,eye)<2.65 && clear(r.pos,eye,previousBounds)){
        const heading=Math.atan2(eye.x-r.pos.x,eye.z-r.pos.z);
        const diff=heading-r.yaw;
        if(r.plan?.to!==r.pos)r.plan=undefined;
        if(!r.plan && Math.abs(Math.atan2(Math.sin(diff),Math.cos(diff)))>.36){
          r.plan=segment(r.pos,r.pos,r.yaw,r.design,undefined,heading);
        }
        if(r.plan){
          r.plan.elapsed+=dt;
          const turn=r.plan.sample(r.plan.elapsed);
          r.pose=turn.frame;r.yaw=turn.frame.yaw;
          if(turn.done)r.plan=undefined;
        }else r.pose=undefined;
        r.wait=0;
        continue;
      }
      if(!r.path.length) {
        r.wait-=dt;
        if(r.wait<=0) plan(id,r,goal,place,others);
      }
      if(!r.path.length){r.pose=undefined;r.plan=undefined;continue;}
      const pos=r.pos, next={...pos};
      const following=!!r.task || calling || areaAt(pos)!==area;
      const catchingUp=calling && !r.task && distance(pos,goal)>3.1;
      const travel=(following?2.42:1.02)*dt;
      walkTrail(next,[r.path[0]],travel);
      const crowd=[eye,...others,...Array.from(routes.values(),v=>v.pos)];
      const obstacle=crowd.find(p=>p!==pos && distance(p,next)<.73 && distance(p,next)<distance(p,pos));
      if(obstacle && r.delay<.48) { r.delay+=dt;continue; }
      if(obstacle && r.delay<.55) {
        const alternate=trail(pos,r.path.at(-1)!,obstacle,previousBounds);
        if(alternate.length) r.path=alternate;
        // A narrow doorway can have no passing lane. Never leave a follower
        // stuck permanently when the player is standing in that doorway.
        r.delay=.56;
      }
      if(!obstacle) r.delay=0;
      const before={...pos};
      if(r.design){
        if(r.plan?.to!==r.path[0]) r.plan=segment(pos,r.path[0],r.yaw,r.design);
        // Speed up whole strides while catching up, not the root alone.
        r.plan.elapsed+=Math.min(.08,dt)*(catchingUp?2.2:following?1.46:1);
        const state=r.plan.sample(r.plan.elapsed);
        pos.x=state.x;pos.z=state.z;r.yaw=state.frame.yaw;r.pose=state.frame;
        if(state.done){Object.assign(pos,r.path.shift());r.plan=undefined;}
      } else {
        const speed=steer(r,pos,r.path[0],dt);
        walkTrail(pos,r.path,travel*speed);
      }
      const moved=distance(pos,before);
      r.step+=moved;
      r.moving=moved>1e-6;
      if(!r.path.length) {r.wait=calling?.24:1.9+random()*3;r.delay=0;}
    }
  }
  return {routes,sync,update,invite};
}
