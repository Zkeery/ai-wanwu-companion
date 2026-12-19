import * as T from 'three';

// The bundled GLB has stand and walk clips only. Work in the master's
// coordinates before the scene's yard scale and heading are applied.
export function xiaoqSeat(scene:T.Object3D){
  const master=scene.getObjectByName('master')!;
  const body=master.getObjectByName('body')!,head=body.getObjectByName('head')!;
  const chest=body.getObjectByName('chest')!,tail=body.getObjectByName('tail_base')!;
  const start=body.position.clone();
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
    body.position.copy(start);
    for(const [node,q] of rest)node.quaternion.copy(q);
    applied=false;
  }
  function lowerBody(t:number){
    if(!t)return;
    applied=true;
    body.position.copy(start);
    body.position.y-=.145*t;
    body.position.z-=.055*t;
    body.quaternion.copy(rest.get(body)!).premultiply(new T.Quaternion().setFromAxisAngle(x,-.38*t));
    // Spread the counter-rotation over the spine and neck to protect the muzzle.
    chest.quaternion.copy(rest.get(chest)!).multiply(new T.Quaternion().setFromAxisAngle(x,.11*t));
    head.quaternion.copy(rest.get(head)!).multiply(new T.Quaternion().setFromAxisAngle(x,.10*t));
    tail.quaternion.copy(rest.get(tail)!).multiply(new T.Quaternion().setFromAxisAngle(x,.34*t));
    // Preserve both segment lengths and each paw's planted orientation.
    legs.forEach(({upper,lower,paw,a,b},i)=>{
      const {goal,orientation,pole}=footprints[i];
      const origin=vector(upper);
      const axis=goal.clone().sub(origin),d=axis.length();
      axis.normalize();
      const h=(a*a-b*b+d*d)/(2*d);
      // Let the stifles fold outwards instead of driving the knees into the ground.
      const fold=pole.clone();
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
  }
  return {reset,lowerBody};
}
