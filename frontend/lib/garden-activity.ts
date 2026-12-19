import {formation,participants,type Gathering} from './garden-formation';
import {areaAt} from './garden-floor';
import type { company } from './garden-company';
import { steer } from './garden-heading';
import { accessible, barriers, clamp, clear, distance, trail, walkTrail, type Point, type Viewpoint } from './garden-view';
import { pondVisit, type PondGuest, type PondStep } from './garden-pond-seat';
import type { Walker } from './garden-walk';

import type { Activity } from './garden-activity-labels';
export type Outing = {
  run:number; kind:Exclude<Activity,'mahjong'>; id:Walker|number;
  others?:(Walker|number)[]; bench?:Point; cue:number; leaving?:boolean; paused?:boolean;
};
export type Phase = 'walking'|'active'|'leaving'|'blocked'|'finished';
export type Offset = Point & { lift:number; roll:number };
export type Stop = {
  viewer:Point; feet:Point; facing:number; focus:Point; pitch:number;
  camera?:Point; height?:number; pose?:Point; lift?:number; chair?:boolean; tray?:Point;
};
const point=(x:number,z:number)=>({x,z});
const ease=(x:number)=>x*x*(3-2*x);
function turn(actor:{yaw:number},goal:number,dt:number){
  const delta=goal-actor.yaw;
  actor.yaw+=clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-dt*3.5,dt*3.5);
}
function destinations({kind,bench,id}:Outing,eye:Viewpoint):Stop[]{
  const biped=typeof id==='number';
  switch(kind){
    case 'rest':
    case 'television':
      return [{viewer:point(-3.13,-6.79),feet:point(-4.74,-6.97),facing:kind==='rest'?.98:2.17,
        focus:kind==='rest'?point(-5.29,-8.4):point(-4.71,-8.88),pitch:-.19,
        camera:point(-5.31,-6.84),height:1.39,pose:point(biped?-5.19:-5.51,-8.42),
        lift:biped?.30:.53,chair:true}];
    case 'sleep':
      return [{viewer:point(-3.18,-12.22),feet:point(-3.65,-13.55),facing:0,
        pose:point(biped?-4.53:-5.03,-13.54),lift:biped?1.04:id==='tao'?1.08:1.16,
        focus:point(-5.14,-13.55),height:1.36,pitch:-.14}];
    case 'bench':
      if(!bench)return [];
      return [1,-1].map(side=>({
        viewer:point(bench.x+.43*side,bench.z+.82),feet:point(bench.x-.39*side,bench.z+.82),
        pose:point(bench.x-.39*side,bench.z+(biped?.25:.06)),lift:biped?.26:.49,
        camera:point(bench.x+.61*side,bench.z+.05),height:1.31,facing:side*.56,
        focus:point(bench.x-.49*side,bench.z+.67),pitch:-.26,chair:true,
      }));
    case 'observe':
      return [.34,-.6,1.18].map(z=>({viewer:point(-1.07,z+1.46),feet:point(-1.78,z),
        facing:-1.23,focus:point(-2.95,z-.04),pitch:-.42,height:1.32}));
    case 'walk':
      // Keep the participant ahead on each leg, never on a return path
      // through the viewer. The viewer follows the same clear corners.
      return [[-.71,-1.82,0,1],[2.44,-1.82,-1,0],[2.44,1.98,0,-1],[-.71,1.98,1,0]]
        .map(([x,z,dx,dz])=>({
          feet:point(x,z),viewer:point(x+dx*1.82,z+dz*1.82),facing:Math.atan2(-dx,-dz),
          focus:point(x,z),pitch:id==='tao'?-.43:-.33,height:id==='tao'?1.15:1.31,
        }));
    case 'talk': {
      const room=areaAt(eye);
      if(room!=='yard'){
        const x=room==='kitchen'||room==='bath'?2.03:-1.12;
        const z=room==='bedroom'||room==='bath'?-13.2:-8.2;
        return [{viewer:point(x,z+1.02),feet:point(x,z-.97),facing:0,focus:point(x,z-1),pitch:-.34,height:1.3}];
      }
      return [{viewer:point(.06,1.16),feet:point(.06,-.96),facing:0,focus:point(.06,-1),pitch:-.31,height:1.36},
        {viewer:point(-1.1,1.16),feet:point(-1.1,-.96),facing:0,focus:point(-1.1,-1),pitch:-.31,height:1.36}];
    }
    case 'tea':
      return [[1.91,-.94],[.06,.06],[3.33,-1.74],[1.16,1.83],[-.93,-1.42]].map(([x,z])=>({
        viewer:point(x,z+1.09),feet:point(x,z-.94),facing:0,focus:point(x,z-1),
        pitch:id==='tao'?-.37:-.28,height:1.21,tray:point(x,z),
      }));
  }
}

// Keep the last reachable footprints separate from poses on furniture.
// On exit the models lower their feet onto the same clear patch of floor.
export function activityJourney(eye:Viewpoint,friends:ReturnType<typeof company>,bounds:typeof barriers,
  guest:(id:number)=>PondGuest|undefined,plan:Outing){
  const {kind}=plan;
  const ids=participants(plan);
  if(ids.length>3 || new Set(ids).size!==ids.length)return;
  const places=new Map<Walker,Point & {yaw:number;path:Point[];sit:number}>();
  for(const id of ids)if(typeof id==='string'){
    places.set(id,{...friends.position(id),yaw:friends.appearance(id,true).yaw,path:[],sit:0});
  }
  const stops=destinations(plan,eye).map(s=>formation(plan,s)).filter(s=>
    accessible(s.viewer,bounds) && s.spots.every(p=>accessible(p.feet,bounds)) &&
    (kind!=='walk' || clear(s.viewer,s.feet,bounds)) &&
    (!s.stool || accessible(s.stool,bounds)) &&
    (!s.tray || !bounds.some(b=>s.tray!.x+.53>b.left && s.tray!.x-.53<b.right &&
      s.tray!.z+.53>b.back && s.tray!.z-.53<b.front)));
  let index=-1,stop:Gathering,path:Point[]=[];
  let visits=new Map<number,NonNullable<ReturnType<typeof pondVisit>>>();
  const footprints=new Map<number,PondStep>();
  const delays=new Map<Outing['id'],number>();
  function route(){
    for(let i=1;i<=stops.length;i++){
      const next=(index+i)%stops.length;
      if(next===index)continue;
      const candidate=stops[next];
      const corner=kind==='walk' && index>=0?stops[index].feet:undefined;
      const route=trail(corner??eye,candidate.viewer,undefined,bounds);
      if(!route.length || (corner && !clear(eye,corner,bounds)))continue;
      if(corner)route.unshift(corner);
      const planned=new Map<number,NonNullable<ReturnType<typeof pondVisit>>>();
      const paths=new Map<Walker,Point[]>();
      const ok=ids.every((id,j)=>{
        const spot=candidate.spots[j];
        if(typeof id==='string'){
          const steps=trail(places.get(id)!,spot.feet,undefined,bounds);
          if(!steps.length)return false;
          paths.set(id,steps);
        }else{
          const person=guest(id);
          if(person?.id!==id)return false;
          const visit=pondVisit(person,bounds,{feet:spot.feet,yaw:spot.facing});
          if(!visit)return false;
          planned.set(id,visit);
        }
        return true;
      });
      if(!ok)continue;
      for(const [id,steps] of paths)places.get(id)!.path=steps;
      ids.forEach((id,j)=>delays.set(id,index===-1?j*.42:0));
      visits=planned;path=route;stop=candidate;index=next;
      return true;
    }
    return false;
  }
  if(!route() || (kind==='walk' && stops.length<2))return;
  let progress=0, wait=0, started=false, glance=0, elapsed=0, low=0, blocked=false;
  const layout=JSON.stringify(bounds);
  function position(id:Outing['id']){
    return typeof id==='number'?footprints.get(id):places.get(id);
  }
  return {places,run:plan.run,
    valid(next:typeof barriers){
      return (bounds===next || layout===JSON.stringify(next)) && ids.every(id=>typeof id==='string' || guest(id)?.id===id);
    },
    release(){
      for(const [id,actor] of places)friends.leavePond(id,actor,actor.yaw);
    },
    update(dt:number,{leaving,paused,cue}:Outing){
      if(paused && !leaving)dt=0;
      const next=path[0],walking=kind==='walk';
      const arrived:Outing['id'][]=[];
      // Stagger departures. Yield at the shared doorway to the first
      // participant ahead, without pausing anyone already at their place.
      const advance=ids.map((id,i)=>{
        const p=position(id),goal=stop.spots[i].feet;
        const delay=delays.get(id)??0;
        delays.set(id,Math.max(0,delay-dt));
        if(leaving || delay>0)return 0;
        if(p && distance(p,goal)>1 && p.z< -3.65 && p.z> -6.35){
          const ahead=ids.some((other,j)=>{
            const q=position(other);
            if(!q || other===id || distance(q,p)>.87)return false;
            const sign=Math.sign(goal.z-p.z);
            return sign===Math.sign(stop.spots[j].feet.z-q.z) &&
              (q.z===p.z?j<i:(q.z-p.z)*sign>0);
          });
          if(ahead)return 0;
        }
        return dt;
      });
      ids.forEach((id,i)=>{
        if(typeof id==='number'){
          if(visits.get(id)!.arrived)arrived.push(id);
          return;
        }
        const actor=places.get(id)!,goal=stop.spots[i].facing;
        const delta=advance[i];
        if(actor.path.length)walkTrail(actor,actor.path,delta*1.31*steer(actor,actor,actor.path[0],delta));
        else turn(actor,goal,delta);
        if(!actor.path.length && Math.cos(actor.yaw-goal)>.998)arrived.push(id);
      });
      const visible=ids.map(position).filter((v):v is NonNullable<typeof v>=>!!v);
      const peer=visible.length?point(visible.reduce((a,p)=>a+p.x,0)/visible.length,visible.reduce((a,p)=>a+p.z,0)/visible.length):undefined;
      if(!leaving && next){
        const gap=peer?distance(eye,peer):2;
        const behind=peer && distance(peer,stop.feet)>distance(eye,stop.viewer)+1.1;
        const pace=walking && peer && started ? clamp(1.27+(gap-1.85)*1.65,.2,2.2)
          : behind ? .66 : visits.size ? 1.16 : 1.58;
        walkTrail(eye,path,dt*pace);
      }
      const ready=!path.length && arrived.length===ids.length;
      progress=clamp(progress+(leaving?-1:ready?1:0)*dt*(stop.pose ? .86 : 1.9),0,1);
      const t=ease(progress),sit=ease(clamp((progress-.4)/.6,0,1));
      const offsets=new Map<Outing['id'],Offset>();
      const steps:PondStep[]=[];
      ids.forEach((id,i)=>{
        const spot=stop.spots[i];
        if(typeof id==='number'){
          const v=visits.get(id)!;
          const step={id,seat:v.seat,...v.sample(advance[i],spot.chair?sit:0)};
          footprints.set(id,step);steps.push(step);
        }else places.get(id)!.sit=spot.chair?sit:kind==='sleep'?t:0;
        offsets.set(id,{
          x:spot.pose?(spot.pose.x-spot.feet.x)*t:0,z:spot.pose?(spot.pose.z-spot.feet.z)*t:0,
          lift:(spot.lift??0)*ease(Math.min(1,progress*2.3)),
          roll:kind==='sleep'?Math.PI/2*t:0,
        });
      });
      const camera={x:eye.x+((stop.camera?.x??eye.x)-eye.x)*t,z:eye.z+((stop.camera?.z??eye.z)-eye.z)*t};
      const together=peer && distance(eye,peer)>.75 && clear(eye,peer,bounds);
      const follow=together && (walking && (started || distance(eye,peer)<3) || !next && !ready);
      const focus=follow?peer:next??stop.focus;
      glance+=clamp((cue%2-glance),-dt*1.65,dt*1.65);
      const pan=kind==='bench'?glance*(ids.length>1?.78:1.02*Math.sign(stop.viewer.x-stop.feet.x)):kind==='observe'?-glance*(ids.length>1?.14:.47):0;
      const goal=Math.atan2(focus.x-camera.x,camera.z-focus.z)+pan;
      if(kind==='observe' && started && !leaving) {
        camera.x-=glance*(ids.length>1?1.14:.46);camera.z-=glance*.24;
      }
      turn(eye,goal,dt);
      const tilt=stop.pitch-(kind==='observe'?glance*.26:0);
      eye.pitch+=clamp((next&&!walking?-.21:tilt)-eye.pitch,-dt,dt);
      if(progress===1 && Math.cos(eye.yaw-goal)>.99)started=true;
      if(started)elapsed+=dt;
      if(walking && !leaving && progress===1 && started){
        wait+=dt;
        if(wait>.35){wait=progress=0;blocked=!route();}
      }
      low+=clamp((walking && started && !leaving?1:t)-low,-dt*2,dt*2);
      const phase:Phase=leaving?(progress?'leaving':'finished'):blocked?'blocked':started?'active':'walking';
      return {phase,camera,height:1.52+((stop.height??1.52)-1.52)*low,
        steps,offset:offsets.get(plan.id)!,offsets,arrived,tray:stop.tray,stool:stop.stool,mat:stop.mat,amount:t,elapsed};
    }};
}
