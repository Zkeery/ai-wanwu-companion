import {Object3D,Quaternion,Vector3,MathUtils} from 'three';

// The table asks for a pose. Only the actual posed bone can carry a tile.
export type TableGrip={
  target:Vector3;forward:Vector3;hand:number;weight:number;closed:number;
  bind:(bone:Object3D,local:Vector3)=>void;
};

const origin=(node:Object3D)=>node.getWorldPosition(new Vector3());
const rotation=(node:Object3D)=>node.getWorldQuaternion(new Quaternion());
function shift(node:Object3D,delta:Vector3){
  const point=origin(node).add(delta);
  node.position.copy(node.parent!.worldToLocal(point));
}
function aim(node:Object3D,child:Object3D,goal:Vector3){
  const base=origin(node);
  const swing=new Quaternion().setFromUnitVectors(origin(child).sub(base).normalize(),goal.clone().sub(base).normalize());
  node.quaternion.copy(rotation(node.parent!).invert().multiply(swing).multiply(rotation(node)));
}

type Leg={hip:Object3D;knee:Object3D;ankle:Object3D};
type Chain={upper:Object3D;lower:Object3D;tip:Object3D;chest:Object3D;detached?:boolean;legs?:Leg[]};

// As the seated pelvis comes forward, bend the knees instead of pulling
// the torso away from the legs. Preserve both ankle positions and headings.
function plant({hip,knee,ankle}:Leg,forward:Vector3){
  const foot=origin(ankle),rest=rotation(ankle);
  const a=origin(hip).distanceTo(origin(knee)),b=origin(knee).distanceTo(foot);
  return ()=>{
    const base=origin(hip),axis=foot.clone().sub(base);
    const d=MathUtils.clamp(axis.length(),Math.abs(a-b)+.0001,a+b-.0001);
    axis.normalize();
    const along=(a*a-b*b+d*d)/(2*d);
    const bend=forward.clone().addScaledVector(axis,-forward.dot(axis)).normalize();
    aim(hip,knee,base.addScaledVector(axis,along).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-along*along))));
    aim(knee,ankle,foot);
    ankle.quaternion.copy(rotation(knee).invert().multiply(rest));
  };
}
export function holdTile(grip:TableGrip,chain:Chain,kind:'paw'|'cat'|'hand'){
  const {upper,lower,tip,chest,detached}=chain;
  const {target,weight,forward,hand,closed}=grip;
  if(weight<=0)return;
  const up=new Vector3(0,1,0);
  const right=forward.clone().cross(up);
  const facing=new Quaternion().setFromAxisAngle(up,Math.atan2(forward.x,forward.z));
  const handPose=kind==='hand';
  // Local +Z is forward on the sculpt. The GLB paw has its own bind axes.
  // The palm extends down the wrist's -Y axis. Roll it over the tile.
  const orientation=handPose?facing.multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),-1.34)):
    kind==='cat'?rotation(tip):facing;
  const local=handPose?new Vector3(0,-.107,-.058):
    forward.clone().multiplyScalar(kind==='cat'?.106:.102).addScaledVector(up,-.066)
      .applyQuaternion(orientation.clone().invert()).divide(tip.getWorldScale(new Vector3()));
  const offset=local.clone().multiply(tip.getWorldScale(new Vector3())).applyQuaternion(orientation);
  const wrist=target.clone().sub(offset).addScaledVector(up,.06*(1-closed));
  const shoulder=origin(upper),joint=origin(lower),end=origin(tip);
  const a=shoulder.distanceTo(joint),b=joint.distanceTo(end);
  if(a<.001 || b<.001)return;
  // Lean from the torso to bridge the last part of the reach. Never scale
  // arm bones or move planted feet. The sculpt's hips are siblings of its body.
  const delta=wrist.clone().sub(shoulder);
  const extra=Math.max(0,delta.length()-a-b+.009);
  const lean=delta.normalize().multiplyScalar(extra*weight);
  const feet=chain.legs?.map(leg=>plant(leg,forward));
  shift(chest,lean);
  feet?.forEach(reset=>reset());
  if(detached)shift(upper,lean);
  shoulder.add(lean);
  const goal=end.add(lean).lerp(wrist,weight);
  const axis=goal.clone().sub(shoulder);
  const d=MathUtils.clamp(axis.length(),Math.abs(a-b)+.0001,a+b-.0001);
  axis.normalize();
  const pole=right.multiplyScalar(hand).addScaledVector(up,-.28).addScaledVector(forward,-.36);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along=(a*a-b*b+d*d)/(2*d);
  const elbow=shoulder.clone().addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
  const base=upper.quaternion.clone(),bend=lower.quaternion.clone(),rest=tip.quaternion.clone();
  aim(upper,lower,elbow);
  aim(lower,tip,goal);
  tip.quaternion.copy(rotation(lower).invert().multiply(orientation));
  upper.quaternion.slerp(base,1-weight);
  lower.quaternion.slerp(bend,1-weight);
  tip.quaternion.slerp(rest,1-weight);
  if(weight===1 && closed===1)grip.bind(tip,local);
}
