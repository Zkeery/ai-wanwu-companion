import { accessible, barriers, clamp, distance, trail, walkTrail, waterside, type Point, type Viewpoint } from './garden-view';
import { walkers, type Walker } from './garden-walk';
import { steer } from './garden-heading';
import { pondVisit, type PondGuest, type PondStep } from './garden-pond-seat';
import type { company } from './garden-company';

type Friends=ReturnType<typeof company>;
type Companion=Point & {yaw:number;path:Point[];facing:number;sit:number};
export type PondPhase='walking'|'waiting'|'lowering'|'seated'|'blocked';
const smooth=(t:number)=>t*t*(3-2*t);

// The old group camera sat inside the tree boundary. Pick a walkable
// vantage point first, with alternate places if the lawn has been edited.
function viewpoint(eye:Viewpoint,solo:boolean,bounds:typeof barriers){
  const wide={x:-4.78,z:2.63,yaw:.81,pitch:-.203};
  const views=solo?[waterside,{...waterside,x:-3.34,yaw:.46}]:
    [wide,{...wide,x:-4.21,z:2.85,yaw:.66},{...waterside,yaw:.38,pitch:-.241}];
  for(const goal of views){
    const path=trail(eye,goal,undefined,bounds);
    if(path.length)return {goal,path};
  }
}

function turn(actor:{yaw:number},angle:number,limit:number){
  const delta=angle-actor.yaw;
  const arc=Math.atan2(Math.sin(delta),Math.cos(delta));
  actor.yaw+=clamp(arc,-limit,limit);
  return Math.abs(arc)<=limit+1e-7;
}

function companions(eye:Point,friends:Friends,selected:Walker|null,bounds:typeof barriers,resident?:Point,origin?:Point){
  const reserved=resident?[resident]:[];
  const places=new Map<Walker,Companion>();
  // Keep the nearer walker on the near side of the bank to avoid crossing.
  const invited=walkers.filter(id=>(!selected || selected===id) && !friends.busy(id))
    .sort((a,b)=>friends.position(b).z-friends.position(a).z);
  if(selected && !invited.length)return;
  const candidates=selected?[.92,.48,1.35,0,-.52]:
    resident?[-.38,-1.78,1.28,-1.06,.24,-2.22]:[.84,-.8,-1.92,.04,1.5];
  for(const id of invited){
    const start=friends.position(id);
    for(const z of candidates){
      const spot={x:-1.53,z};
      if(reserved.some(p=>distance(spot,p)<1.07))continue;
      if(![-.31,0,.31].every(offset=>accessible({x:spot.x,z:z+offset},bounds) &&
        accessible({x:spot.x+.33,z:z+offset},bounds)))continue;
      const obstacle=origin && distance(origin,start)<.84?origin:distance(eye,spot)>1?eye:undefined;
      const path=trail(start,spot,obstacle,bounds);
      if(!path.length)continue;
      places.set(id,{x:start.x,z:start.z,yaw:friends.appearance(id,true).yaw,
        facing:selected?-1.48:-1.63-.08*z,path,sit:0});
      reserved.push(spot);
      break;
    }
    if(!places.has(id))return;
  }
  return places;
}

// One shared arrival barrier: a walker that arrives early waits standing.
// The viewer is the real navigation eye throughout, including after rising.
export function pondJourney(eye:Viewpoint,friends:Friends,selected:Walker|null,
  bounds=barriers,guest?:PondGuest){
  const view=viewpoint(eye,!!selected,bounds);
  if(!view)return;
  const biped=guest && !selected?pondVisit(guest,bounds):undefined;
  if(guest && !selected && !biped)return;
  const planned=companions(eye,friends,selected,bounds,biped?.feet,biped?guest?.pos:undefined);
  if(!planned)return;
  const places=planned;
  const {goal}=view;
  // Leave passing space at the occupied edge. From the back of the yard the
  // shortest trail otherwise hugs the water and goes through waiting friends.
  const pass=[...bounds];
  for(const p of [...Array.from(places.values(),a=>a.path.at(-1)!),biped?.feet]){
    if(p && Math.max(Math.abs(p.x-eye.x),Math.abs(p.z-eye.z))>.78){
      pass.push({left:p.x-.76,right:p.x+.76,back:p.z-.76,front:p.z+.76});
    }
  }
  let path=trail(eye,goal,undefined,pass);
  if(!path.length)path=view.path;
  let phase:PondPhase='walking',progress=0,speed=0;
  let step:PondStep|undefined;
  let finished=false,detourDelay=0;
  function release(){
    if(finished)return;
    for(const [id,actor] of places)friends.leavePond(id,actor,actor.yaw);
    finished=true;
  }

  function walk(dt:number,reduced:boolean){
    const next=path[0];
    const gap=distance(eye,goal);
    let angle=goal.yaw;
    if(next && gap>.25){
      // Frame the advancing party and the water together instead of looking
      // straight at the far end of the path while moving along the bank.
      let x=-2.4,z=selected?.92:-.4,count=1;
      for(const actor of places.values()){x+=actor.x;z+=actor.z;count++;}
      if(step){x+=step.x;z+=step.z;count++;}
      const look=Math.atan2(x/count-eye.x,eye.z-z/count);
      const heading=Math.atan2(next.x-eye.x,eye.z-next.z);
      const follow=smooth(clamp((gap-.25)/1.65,0,1));
      const ahead=smooth(clamp((gap-4.7)/2,0,1));
      const gaze=look+Math.atan2(Math.sin(heading-look),Math.cos(heading-look))*ahead;
      angle=goal.yaw+Math.atan2(Math.sin(gaze-goal.yaw),Math.cos(gaze-goal.yaw))*follow;
    }
    const aligned=turn(eye,angle,dt*(reduced?1.55:2.3));
    eye.pitch+=clamp(goal.pitch-eye.pitch,-dt*.86,dt*.86);
    if(next){
      const forward=clamp((Math.cos(angle-eye.yaw)+.16)*1.4,0,1);
      speed=Math.min(speed+dt*3.25,1.72,Math.sqrt(gap*5.6));
      // Detour only on an actual approach, keeping the current track
      // when a friend is passing behind the viewer.
      const candidate={...eye};
      walkTrail(candidate,[next],dt*speed*forward);
      const near=[...places.values(),step].find(p=>p && distance(candidate,p)<.88 &&
        distance(candidate,p)<distance(eye,p));
      // Commit to the detour instead of oscillating between two walkers.
      detourDelay=Math.max(0,detourDelay-dt);
      if(near && !detourDelay){
        const alternate=trail(eye,goal,near,pass);
        if(alternate.length){path=alternate;detourDelay=.32;}
      }
      walkTrail(eye,path,dt*speed*forward);
    }
    let together=true;
    for(const actor of places.values()){
      if(actor.path.length){
        const pace=steer(actor,actor,actor.path[0],dt);
        const forward=1.49*pace*dt;
        const next={x:actor.x,z:actor.z};
        walkTrail(next,[actor.path[0]],forward);
        const yieldToGuest=biped && step && !biped.arrived &&
          biped.clearance(actor,step)>=.74 && biped.clearance(next,step)<.74;
        if(!yieldToGuest && distance(next,eye)>=Math.min(.78,distance(actor,eye))){
          walkTrail(actor,actor.path,forward);
        }else if(!path.length && !yieldToGuest){
          const around=trail(actor,actor.path.at(-1)!,eye,bounds);
          if(around.length)actor.path=around;
        }
        together=false;
      }else if(!turn(actor,actor.facing,dt*4.7))together=false;
    }
    const arrived=!next && aligned && Math.abs(eye.pitch-goal.pitch)<1e-6;
    phase=!arrived?'walking':together && (!biped || biped.arrived)?'lowering':'waiting';
  }

  function update(seconds:number,requested:boolean,reduced=false){
    if(finished)return;
    // Bound jumps after a suspended tab and keep corners on the checked path.
    const dt=clamp(seconds,0,.15);
    if(!requested){
      progress=Math.max(0,progress-dt/.7);
    }else if(phase==='walking'||phase==='waiting'){
      walk(dt,reduced);
    }else{
      progress=Math.min(1,progress+dt/.78);
      if(progress===1)phase='seated';
    }
    if(biped){
      const elapsed=requested && !biped.arrived?dt:0;
      step={id:biped.id,seat:biped.seat,...biped.sample(elapsed,progress)};
    }
    for(const [id,actor] of places){
      actor.sit=smooth(Math.min(1,progress*(id==='xiaoq'?1.18:1)));
    }
    if(!requested && !progress)release();
    return {phase,step,finished,height:1.52-(selected?.5:.34)*smooth(progress)};
  }
  return {update,release,places,bounds,selected,guestId:biped?.id};
}
