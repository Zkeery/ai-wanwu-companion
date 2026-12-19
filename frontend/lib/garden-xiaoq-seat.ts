import {holdTile,type TableGrip} from './mahjong-grip';
import * as T from 'three';

// The bundled GLB has stand and walk clips only. Work in the master's
// coordinates before the scene's yard scale and heading are applied.
export function xiaoqSeat(scene:T.Object3D){
  const master=scene.getObjectByName('master')!;
  const body=master.getObjectByName('body')!,head=body.getObjectByName('head')!;
  const chest=body.getObjectByName('chest')!,tail=body.getObjectByName('tail_base')!;
  const start=body.position.clone(),chestStart=chest.position.clone();
  const legs=['frontL','frontR','hindL','hindR'].map(name=>{
    const upper=master.getObjectByName(name+'_upper')!;
    const lower=master.getObjectByName(name+'_lower')!;
    const paw=master.getObjectByName(name+'_paw')!;
    return {upper,lower,paw,a:lower.position.length(),b:paw.position.length()};
  });
  const rest=new Map([body,chest,head,tail,...legs.flatMap(({upper,lower,paw})=>[upper,lower,paw])]
    .map(node=>[node,node.quaternion.clone()] as const));
  const vector=(node:T.Object3D)=>master.worldToLocal(node.getWorldPosition(new T.Vector3()));
  const inMaster=(node:T.Object3D)=>master.getWorldQuaternion(new T.Quaternion()).invert()
    .multiply(node.getWorldQuaternion(new T.Quaternion()));
  const footprints=legs.map(({upper,lower,paw})=>({
    goal:vector(paw),orientation:inMaster(paw),
    pole:vector(lower).sub(vector(upper).lerp(vector(paw),.5))
  }));
  const x=new T.Vector3(1,0,0);
  let applied=false;
  function reset(){
    if(!applied)return;
    chest.position.copy(chestStart);
    body.position.copy(start);
    for(const [node,q] of rest)node.quaternion.copy(q);
    applied=false;
  }
  const seatedHead=new T.Quaternion();
  function look(turn:number,nod:number){
    head.quaternion.copy(seatedHead);
    head.rotateY(turn);head.rotateX(nod);
  }
  function lowerBody(t:number,reach=0,grip?:TableGrip){
    if(!t)return;
    const front=grip?.hand===1?0:1;
    chest.position.copy(chestStart);
    applied=true;
    body.position.copy(start);
    body.position.y-=.145*t;
    body.position.z-=.055*t;
    body.quaternion.copy(rest.get(body)!).premultiply(new T.Quaternion().setFromAxisAngle(x,-.38*t));
    // Spread the counter-rotation over the spine and neck to protect the muzzle.
    chest.quaternion.copy(rest.get(chest)!).multiply(new T.Quaternion().setFromAxisAngle(x,.11*t));
    head.quaternion.copy(rest.get(head)!).multiply(new T.Quaternion().setFromAxisAngle(x,.10*t));
    seatedHead.copy(head.quaternion);
    tail.quaternion.copy(rest.get(tail)!).multiply(new T.Quaternion().setFromAxisAngle(x,.34*t));
    // Preserve both segment lengths and each paw's planted orientation.
    legs.forEach(({upper,lower,paw,a,b},i)=>{
      const {orientation,pole}=footprints[i];
      const goal=footprints[i].goal.clone();
      if(i===front && reach){
        // Lift outside the rim before reaching over it.
        goal.y+=.86*T.MathUtils.smoothstep(reach,0,.57);
        goal.z+=.35*T.MathUtils.smoothstep(reach,.52,1);
      }
      const origin=vector(upper);
      const axis=goal.clone().sub(origin),d=reach?T.MathUtils.clamp(axis.length(),Math.abs(a-b)+.001,a+b-.001):axis.length();
      axis.normalize();
      const h=(a*a-b*b+d*d)/(2*d);
      // Let the stifles fold outwards instead of driving the knees into the ground.
      const fold=pole.clone();
      if(i===front && reach)fold.x+=.14*Math.sign(origin.x)*Math.sin(Math.PI*reach);
      if(i>=2)fold.x+=Math.sign(origin.x)*t*.14;
      const bend=fold.clone().addScaledVector(axis,-fold.dot(axis)).normalize();
      const knee=origin.clone().addScaledVector(axis,h).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-h*h)));
      for(const [joint,child,target] of [[upper,lower,knee],[lower,paw,goal]] as const){
        const from=vector(child).sub(vector(joint)).normalize();
        const to=target.clone().sub(vector(joint)).normalize();
        const rotation=new T.Quaternion().setFromUnitVectors(from,to).multiply(inMaster(joint));
        joint.quaternion.copy(inMaster(joint.parent!).invert().multiply(rotation));
      }
      paw.quaternion.copy(inMaster(lower).invert().multiply(orientation));
    });
    if(grip){
      const {upper,lower,paw}=legs[front];
      holdTile(grip,{upper,lower,tip:paw,chest:body},'cat');
    }
  }
  return {reset,lowerBody,look};
}
