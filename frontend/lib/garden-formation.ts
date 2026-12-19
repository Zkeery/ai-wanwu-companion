import type { Outing, Stop } from './garden-activity';
import { areaAt } from './garden-floor';
import { type Point } from './garden-view';

export type Place = Pick<Stop,'feet'|'facing'|'chair'|'pose'|'lift'>;
export type Gathering = Stop & { spots:Place[]; stool?:Point; mat?:Point };
const point=(x:number,z:number)=>({x,z});
export const participants=(plan:Outing)=>[plan.id,...(plan.others??[])];
export const teaAngle=(i:number,n:number)=>(i-(n-1)/2)*(n===2?1.35:1.04);

// Floor marks stay navigable even when the final posture is on furniture.
export function formation(plan:Outing,base:Stop):Gathering{
  const ids=participants(plan),n=ids.length;
  const group:Gathering={...base,spots:[]};
  if(n===1)return {...group,spots:[base]};
  group.spots=ids.map((id,i):Place=>{
    const upright=typeof id==='number',side=i-(n-1)/2;
    switch(plan.kind){
      case 'rest':
      case 'television':{
        const tv=plan.kind==='television';
        group.camera=point(-3.93,-6.29);
        group.focus=point(tv?-4.64:-5.44,-8.37);
        group.height=1.55;
        group.pitch=-.27;
        const z=-8.2+side*(n===2?1.42:.945);
        return {feet:point(-4.74+i*.7,-6.97),facing:tv?Math.atan2(2.05,-9.39-z):Math.atan2(1.5,-6.29-z),
          pose:point(upright?-5.21:-5.57,z),lift:upright?.30:.53,chair:true};
      }
      case 'sleep':{
        const extra=i===2;
        const z=extra?-11.62:-13.24+(i===0?-.49:.49);
        if(extra)group.mat=point(-5.21,z);
        group.viewer=point(-2.42,-12.72);
        group.focus=point(-5.2,n===3?-12.76:-13.24);
        group.height=2.12;group.pitch=-.43;
        return {feet:point(-3.57,z),facing:0,pose:point(upright?-4.52:-5.00,z),
          lift:(upright?1.04:id==='tao'?1.08:1.16)-(extra?.645:0)};
      }
      case 'bench':{
        const {x,z}=plan.bench!;
        const sign=base.viewer.x>x?1:-1;
        const extra=i===2;
        const dx=(extra?1.39:i===0?-.406:.406)*sign;
        const dz=extra?.24:0;
        if(extra)group.stool=point(x+dx,z+dz);
        const middle=x+(n===3?.44*sign:0);
        const depth=Math.min(2.56,5.14-z);
        group.viewer=point(x,z+.79);
        group.camera=point(middle,z+depth);
        group.focus=point(middle,z+.1);
        group.height=depth<2?2.16:1.66;
        group.pitch=-Math.atan2(group.height-1,depth-.12);
        return {feet:point(x+dx,z+.84),facing:extra?-.32*sign:0,
          pose:point(x+dx,z+dz+(upright?.24:.055)),chair:true,lift:upright?.26:.49};
      }
      case 'observe':{
        const z=base.feet.z;
        group.viewer=point(-.51,z+2.69);
        group.focus=point(-2.82,z-.16);group.height=2.21;group.pitch=-.46;
        return {feet:point(-1.78+(i===0?.21:0),z+side*1.04),facing:-1.38};
      }
      case 'walk':{
        const {x,z}=base.feet;
        const dx=Math.cos(base.facing),dz=-Math.sin(base.facing);
        group.height=1.48;group.pitch=-.39;
        return {feet:point(x+dx*side*.91,z+dz*side*.91),facing:base.facing};
      }
      case 'tea':{
        const angle=teaAngle(i,n),{x,z}=base.tray!;
        group.viewer=point(x,z+1.49);
        group.pitch=-.36;group.height=1.39;
        return {feet:point(x+1.12*Math.sin(angle),z-1.12*Math.cos(angle)),facing:-angle};
      }
      case 'talk':{
        const room=areaAt(base.viewer);
        const x=room==='yard'?base.viewer.x:room==='kitchen'?2.7:room==='bath'?3.42:-1.18;
        group.viewer=point(x,base.viewer.z);
        group.focus=point(x,base.feet.z);group.pitch=-.31;
        return {feet:point(x+side*1.04,base.feet.z+Math.abs(side)*.18),facing:-side*.5};
      }
    }
  });
  return group;
}
