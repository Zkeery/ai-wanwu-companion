import * as T from 'three';
import { size, sitAt } from './biped-motion';
import { segment, yardScale } from './biped-travel';
import { accessible, barriers, clamp, distance, trail, type Point } from './garden-view';
import type { BipedDesign } from './biped-design';


export type PondGuest={id:number;design:BipedDesign;pos:Point;yaw:number};

// Build every segment from the last actual footprint. The final pivot
// ends in a standing pose until the rest of the party is ready.
export function pondVisit(guest:PondGuest,bounds=barriers,placement?:{feet:Point;yaw:number}){
  const yaw=placement?.yaw??-1.02;
  for(const z of placement?[placement.feet.z]:[.94,.52,1.32,.05,-.4]){
    const feet=placement?.feet??{x:-1.93,z};
    const seat={x:feet.x-Math.sin(yaw)*size.thigh*yardScale,z:z-Math.cos(yaw)*size.thigh*yardScale};
    if(!accessible(seat,bounds))continue;
    const path=trail(guest.pos,feet,undefined,bounds);
    if(!path.length)continue;
    let from={...guest.pos},heading=guest.yaw;
    const steps=path.map(to=>{
      const step=segment(from,to,heading,guest.design);
      heading=step.sample(step.duration).frame.yaw;
      from=to;
      return step;
    });
    steps.push(segment(feet,feet,heading,guest.design,yardScale,yaw));
    let index=0;
    return {id:guest.id,seat,feet,
      get arrived(){return index===steps.length;},
      // Reserve the remaining footprints so a faster companion can yield
      // before crossing them, including when the guest rounds a corner.
      clearance(point:Point,current:Point){
        let gap=distance(point,current),a=current;
        for(let i=index;i<path.length;i++){
          const b=path[i],x=b.x-a.x,z=b.z-a.z;
          const t=clamp(((point.x-a.x)*x+(point.z-a.z)*z)/(x*x+z*z||1),0,1);
          gap=Math.min(gap,Math.hypot(point.x-a.x-t*x,point.z-a.z-t*z));
          a=b;
        }
        return gap;
      },
      sample(dt:number,lower:number){
        while(index<steps.length){
          const step=steps[index];
          step.elapsed+=dt*1.55;
          if(step.elapsed<step.duration)return step.sample(step.elapsed);
          dt=(step.elapsed-step.duration)/1.55;
          index++;
        }
        return {...feet,frame:sitAt(yaw,lower)};
      }
    };
  }
}
export type PondStep=ReturnType<NonNullable<ReturnType<typeof pondVisit>>['sample']> & {id:number;seat:Point};

export function pondStool(){
  const root=new T.Group();
  root.name='pond-stool';
  root.visible=false;
  const wood=new T.MeshStandardMaterial({color:0x925134,roughness:.78});
  const oak=new T.MeshStandardMaterial({color:0xbc7951,roughness:.67});
  const height=(size.ankle+size.shin-.043)*yardScale;
  const lid=new T.CylinderGeometry(.144,.14,.035,32);
  const leg=new T.CylinderGeometry(.017,.021,height-.03,10);
  const top=new T.Mesh(lid,oak);
  top.position.y=height-.0175;
  root.add(top);
  for(const x of [-.076,.076])for(const z of [-.076,.076]){
    const mesh=new T.Mesh(leg,wood);
    mesh.position.set(x,(height-.03)/2,z);
    root.add(mesh);
  }
  return {root,dispose(){
    root.removeFromParent();
    lid.dispose();leg.dispose();wood.dispose();oak.dispose();
  }};
}
