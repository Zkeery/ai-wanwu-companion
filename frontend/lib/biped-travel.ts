import type {BipedDesign} from './biped-design';
import {footwork} from './biped-motion';

type Point={x:number;z:number};
export const yardScale=.61;
const shortest=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));

export function gaitFor(spec:BipedDesign){
  if(spec.form==='bottle' && spec.material==='gloss'){
    if(spec.shape==='box')return {length:.29,period:.39,gentle:true};
    return {length:.302,period:.365};
  }
  const compact=spec.shape==='flat'||spec.form==='fruit'||spec.form==='ears';
  const heavy=spec.material==='metal'||spec.form==='clock';
  if(compact)return {length:.285,period:.302};
  if(heavy)return {length:.305,period:.39};
  return {length:.34,period:.348};
}

// Keep local bone translations small even in rooms far from the origin.
function relative(frame:ReturnType<typeof footwork>){
  for(const p of [frame.hips,frame.left.pos,frame.right.pos]) p.sub(frame.center);
  return frame;
}

export function segment(from:Point,to:Point,yaw:number,spec:BipedDesign,scale=yardScale,finalYaw?:number) {
  const dx=to.x-from.x,dz=to.z-from.z;
  const d=Math.hypot(dx,dz);
  const angle=d>1e-6?shortest(Math.atan2(dx,dz)-yaw):shortest((finalYaw??yaw)-yaw);
  const turns=Math.abs(angle)<.005?0:Math.ceil(Math.abs(angle)/(Math.PI/6));
  const gait=gaitFor(spec);
  const count=Math.max(1,Math.ceil(d/(scale*gait.length)));
  const length=d/scale/count;
  const turnTime=turns?(turns+1)*Math.min(.32,.11+Math.abs(angle/turns)*.38):0;
  const period=gait.period*Math.max(.5,length/gait.length);
  const duration=turnTime+(d===0?0:(count+1)*period);
  const origin={...from};
  function sample(time:number) {
    const turning=time<turnTime;
    const frame=turning?
      footwork(Math.max(0,time)/turnTime*(turns+1),turns,yaw,gait.length,angle/turns,undefined,gait.gentle):
      footwork(d===0?0:Math.min(count+1,(time-turnTime)/period),count,yaw+angle,length,0,undefined,gait.gentle);
    const x=origin.x+scale*frame.center.x,z=origin.z+scale*frame.center.z;
    return {x,z,frame:relative(frame),done:time>=duration};
  }
  return {to,sample,turnTime,duration,elapsed:0};
}

// Other living worlds already own their trajectories and speed. Sample
// their actual travel, including a stationary change in heading.
export function trackedStride(spec:BipedDesign){
  const {length,gentle}=gaitFor(spec);
  let previous:Point|undefined,lastYaw=0,phase=0,weight=0;
  return (point:Point,yaw:number,scale:number,dt:number,animate:boolean)=>{
    const d=previous?Math.hypot(point.x-previous.x,point.z-previous.z)/scale:0;
    const delta=previous?shortest(yaw-lastYaw):0;
    previous={...point};lastYaw=yaw;
    if(!animate||d>1||dt>.4){phase=0;weight=0;return footwork(0,1,0,length,0);}
    const pivot=d<.001 && Math.abs(delta)>.002;
    const moving=d>.001 || pivot;
    weight=Math.max(0,Math.min(1,weight+(moving?1:-1)*dt*8));
    phase=(phase+(pivot?Math.abs(delta)/.5:d/length))%2;
    const frame=relative(footwork(phase+2,6,0,length,0,undefined,gentle));
    if(!weight)return footwork(0,1,0,length,0);
    const rest=footwork(0,1,0,length,0);
    frame.hips.lerp(rest.hips,1-weight);
    frame.intensity=weight;
    frame.shift*=weight;
    if(pivot)frame.turnDirection=Math.sign(delta);
    frame.swingRatio*=pivot?0:weight;
    for(const side of ['left','right'] as const){
      const foot=frame[side];
      foot.pos.lerp(rest[side].pos,1-weight);
      foot.pitch*=weight;
      if(pivot){foot.pos.z=0;foot.pitch=0;}
    }
    return frame;
  };
}
