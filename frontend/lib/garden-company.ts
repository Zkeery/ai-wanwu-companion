import { areaAt, rooms, type Area, type Room } from './garden-floor';
import { clear, distance, friendPoint, trail, walkTrail, yardPoint, type Point } from './garden-view';
import { advanceWalk, newWalk, pose, walkers, type Walker } from './garden-walk';
import { steer } from './garden-heading';

// Two sides of each room, kept clear of the doorways, activity and camera.
const corners:Record<Room,Point[][]>={
  lounge:[
    [{x:-3.92,z:-6.93},{x:-4.79,z:-6.69},{x:-3.32,z:-7.27}],
    [{x:-4.12,z:-9.53},{x:-3.32,z:-9.23},{x:-4.96,z:-9.59}],
  ],
  kitchen:[
    [{x:4.38,z:-6.86},{x:3.82,z:-7.28},{x:5.06,z:-6.48}],
    [{x:4.58,z:-9.52},{x:3.87,z:-9.08},{x:5.16,z:-9.86}],
  ],
  bedroom:[
    [{x:-4.12,z:-11.72},{x:-3.4,z:-12.34},{x:-5.29,z:-11.51}],
    [{x:-3.72,z:-14.39},{x:-3.44,z:-13.77},{x:-4.85,z:-14.82}],
  ],
  bath:[
    [{x:4.95,z:-11.97},{x:4.44,z:-11.63},{x:4.04,z:-12.34}],
    [{x:4.9,z:-14.2},{x:4.06,z:-13.97},{x:4.36,z:-14.68}],
  ],
};

type Step = {
  pos:Point; path:Point[]; goal:Area; side:number; wait:number;
  helping:boolean; moving:boolean; stride:number; blocked:number; speed:number;
};

export function company(arrived:(room:Room,id:Walker)=>void,random=Math.random,findRoute=trail) {
  const yard=newWalk();
  const headings={xiaoq:{yaw:0},tao:{yaw:0}};
  const trips=new Map<Walker,Step>();
  const position=(id:Walker)=>trips.get(id)?.pos ?? friendPoint(yard,id);
  const other=(id:Walker)=>id==='xiaoq'?'tao':'xiaoq';
  const sideOf=(id:Walker)=>id==='xiaoq'?0:1;
  function route(id:Walker,goal:Area,side:number,to:Point,kind:'follow'|'stroll'|'help') {
    const old=trips.get(id);
    const pos=position(id);
    const path=findRoute(pos,to);
    if(!path.length) return false;
    trips.set(id,{pos,path,goal,side,helping:kind==='help',speed:kind==='stroll'?1.12:2.48,wait:0,blocked:0,moving:false,
      stride:old?.stride??0});
    return true;
  }
  function invite(id:Walker,room:Room|null) {
    if(room) {
      // Use both sides of the furniture. Swapping places in a narrow aisle
      // would leave the two walkers waiting for each other at the bed.
      const side=sideOf(id);
      const spot=side===0?rooms[room].friend:corners[room][side][0];
      return route(id,room,side,spot,'help');
    }
    const trip=trips.get(id);
    if(trip?.helping) {
      trip.helping=false;
      trip.path=[];
      trip.wait=0;
      trip.moving=false;
    }
    return true;
  }
  function stroll(id:Walker,room:Room,side:number,eye:Point,entering:boolean) {
    const from=position(id);
    const choices=corners[room][side].filter(p=>distance(p,eye)>1.05 && distance(p,from)>.58);
    const first=entering?0:Math.floor(random()*choices.length);
    for(let i=0;i<choices.length;i++) {
      if(route(id,room,side,choices[(first+i)%choices.length],entering?'follow':'stroll')) break;
    }
  }
  function plan(id:Walker,area:Area,eye:Point,dt:number,working?:Room,calling=false) {
    const trip=trips.get(id);
    if(trip?.helping) return;
    if(area==='yard') {
      if(trip && trip.goal!=='yard') route(id,area,0,friendPoint(yard,id),'follow');
      return;
    }
    const side=sideOf(id);
    // Leave the central sightline free for the speaking resident.
    if(calling){
      const far=corners[area][side][0];
      const target=trip?.path.at(-1)??position(id);
      if(!trip || trip.goal!==area || distance(target,far)>.02)route(id,area,side,far,'follow');
      return;
    }
    // The near aisle belongs to the invited resident. Walk to the far
    // side once, instead of repeatedly crossing between them and the viewer.
    if(working===area && side===0 && (area==='kitchen'||area==='lounge')){
      const far=corners[area][side][area==='kitchen'?2:1];
      const target=trip?.path.at(-1)??position(id);
      if(!trip || trip.goal!==area || distance(target,far)>.02){
        route(id,area,side,far,'follow');
      }
      return;
    }
    if(!trip || trip.goal!==area || trip.side!==side) {
      stroll(id,area,side,eye,true);
    } else if(!trip.path.length) {
      trip.wait-=dt;
      if(trip.wait<=0 || distance(eye,trip.pos)<.91) stroll(id,area,side,eye,false);
    }
  }
  function step(id:Walker,s:Step,dt:number,paused:boolean) {
    const next=s.path[0];
    if(!next || !dt) return;
    const pos=s.pos, peer=position(other(id));
    const candidate={...pos};
    walkTrail(candidate,[next],dt*s.speed);
    const gap=distance(pos,peer);
    const nextGap=distance(candidate,peer);
    if(nextGap<.76 && nextGap<gap) {
      s.blocked+=dt;
      if(s.blocked>(id==='xiaoq'?.32:.56)) {
        const goal=s.path[s.path.length-1];
        // A paused companion may be standing right at the activity.
        // Reach the same furniture from its other side without moving them.
        const targets=paused && s.helping && s.goal!=='yard'
          ? [goal,...corners[s.goal][1-s.side]]:[goal];
        for(const to of targets) {
          if(distance(peer,to)<.76) continue;
          const alternate=findRoute(pos,to,peer);
          if(alternate.length) {
            s.path=alternate;
            if(to!==goal) s.side=1-s.side;
            break;
          }
        }
        s.blocked=0;
      }
      return;
    }
    s.blocked=0;
    const before={...pos};
    walkTrail(pos,s.path,dt*s.speed*steer(headings[id],pos,next,dt));
    s.stride+=distance(pos,before);
    s.moving=!!s.path.length && distance(pos,before)>1e-6;
    if(!s.path.length) {
      if(s.goal==='yard') trips.delete(id);
      else if(s.helping) arrived(s.goal,id);
      else s.wait=2.6+random()*3.3+(id==='tao'?1.3:0);
    }
  }
  function update(eye:Point,dt:number,paused:boolean,talking:Walker|null,working?:Room,calling=false) {
    const area=areaAt(eye);
    // Reserve the exact yard poses until both have walked back to them.
    if(area==='yard' && !trips.size) {
      if(paused) return;
      const before={xiaoq:{...yard.xiaoq},tao:{...yard.tao}};
      const yaw={xiaoq:headings.xiaoq.yaw,tao:headings.tao.yaw};
      advanceWalk(yard,dt,talking,random,(id,goal)=>steer(headings[id],position(id),yardPoint(goal),dt));
      for(const id of walkers) {
        const p=position(id);
        if(distance(p,eye)<.94 && distance(p,eye)<distance(friendPoint(before,id),eye)) {
          headings[id].yaw=yaw[id];
          const a=yard[id]=before[id];
          if(a.at!==a.to) {
            [a.at,a.to]=[a.to,a.at];
            a.progress=1-a.progress;
            a.facing*=-1;
          }
        }
      }
      return;
    }
    for(const id of walkers) {
      const trip=trips.get(id);
      if(trip) trip.moving=false;
      if(talking===id) continue;
      if(!paused) plan(id,area,eye,dt,working,calling);
      const current=trips.get(id);
      if(current && (!paused || current.helping)) step(id,current,dt,paused);
    }
  }
  function appearance(id:Walker,still:boolean) {
    const s=trips.get(id);
    const frame=s ? (s.moving?1+Math.floor(s.stride*10)%8:0)
      : (trips.size || !yard[id].progress?0:pose(yard[id]).frame);
    return {frame:still?0:frame,yaw:headings[id].yaw};
  }
  // Rejoin the reserved walking loop via a real path from the bank.
  // Don't cancel an outstanding room invitation or overwrite yard progress.
  function leavePond(id:Walker,from:Point,yaw:number){
    if(trips.get(id)?.helping)return;
    const path=findRoute(from,friendPoint(yard,id));
    if(!path.length)return;
    headings[id].yaw=yaw;
    trips.set(id,{pos:{x:from.x,z:from.z},path,goal:'yard',side:sideOf(id),wait:0,
      moving:false,helping:false,blocked:0,stride:0,speed:1.12});
  }
  // While stopped, a caller can turn toward the listener. Never turn against
  // the walking path or through a wall, and keep the stored model unchanged.
  function faceListener(id:Walker,eye:Point,dt:number){
    const trip=trips.get(id),from=position(id);
    if(trip ? trip.path.length || trip.moving : yard[id].at!==yard[id].to)return;
    if(areaAt(eye)===areaAt(from) && clear(eye,from))steer(headings[id],from,eye,dt*.48);
  }
  return {position,update,invite,appearance,faceListener,leavePond,
    busy:(id:Walker)=>!!trips.get(id)?.helping,
    moving:()=>walkers.some(id=>trips.get(id)?.path.length),
    yardWalkers:()=>walkers.filter(id=>!trips.has(id)).map(position),
    reachable:(id:Walker,eye:Point)=>areaAt(position(id))===areaAt(eye) && clear(eye,position(id)),
  };
}
