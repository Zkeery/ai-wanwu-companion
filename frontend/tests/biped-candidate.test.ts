import {expect,it} from 'vitest';
import * as T from 'three';
import {bendLeg,duration,skeleton,size} from '@/lib/biped-motion';
import {cameraWalker} from '@/lib/biped-camera';

const world=(b:T.Bone)=>new T.Vector3().setFromMatrixPosition(b.matrixWorld);
const corner=(b:T.Bone,x:number,z:number)=>new T.Vector3(x,-size.ankle,z).applyMatrix4(b.matrixWorld);
const sole=(b:T.Bone)=>[-.1085,.1085].flatMap(x=>[-.124,.204].map(z=>corner(b,x,z)));

it('builds two independent hand and foot chains with actual rigid surfaces',()=>{
  const rig=cameraWalker();
  expect(new Set(rig.bones.map(b=>b.name)).size).toBe(20);
  for(const {hip,knee,ankle,shoulder,elbow,wrist,palm} of rig.limbs){
    for(const [child,parent] of [[palm,wrist],[wrist,elbow],[elbow,shoulder],[ankle,knee],[knee,hip]]){
      expect(child.parent).toBe(parent);
    }
    expect(palm.children.filter(c=>c instanceof T.Mesh).length).toBeGreaterThanOrEqual(6);
    expect(ankle.children.some(c=>c instanceof T.Mesh)).toBe(true);
  }
  const transforms=rig.parts.map(p=>p.scale.clone());
  for(let i=0;i<80;i++){
    rig.pose(duration*i/80);
    expect(rig.parts.every((p,j)=>p.getWorldScale(new T.Vector3()).distanceTo(transforms[j])<1e-6)).toBe(true);
  }
  for(const part of rig.parts){
    part.geometry.dispose();
    for(const m of [part.material].flat()) m.dispose();
  }
});

it('keeps feet grounded, stance still, knees forward and limb lengths constant through both turns',()=>{
  const rig=skeleton();
  const previous=new Map<number,T.Vector3[]>();
  let minGround=1,slip=0,soleGap=1,reachError=0,contactError=0,minForward=1,peak=0,delta=0;
  let prev:T.Vector3[]=[];
  const actions=new Set<string>();
  const samples=Math.ceil(duration*120);
  for(let i=0;i<=samples;i++){
    const pose=rig.pose(duration*i/samples);
    actions.add(pose.action);
    const positions=rig.bones.map(world);
    if(prev.length) positions.forEach((pos,k)=>{delta=Math.max(delta,pos.distanceTo(prev[k]));});
    prev=positions;
    const forward=new T.Vector3(Math.sin(pose.yaw),0,Math.cos(pose.yaw));
    const feet=rig.limbs.map(({ankle,hip,knee,shoulder,elbow,wrist,side})=>{
      const corners=sole(ankle);
      const plan=side===1?pose.right:pose.left;
      const lower=world(ankle),upper=world(hip),mid=world(knee);
      reachError=Math.max(reachError,plan.pos.distanceTo(lower),
        Math.abs(upper.distanceTo(mid)-size.thigh),Math.abs(lower.distanceTo(mid)-size.shin),
        Math.abs(world(shoulder).distanceTo(world(elbow))-size.upper),
        Math.abs(world(elbow).distanceTo(world(wrist))-size.forearm));
      const line=lower.clone().sub(upper).normalize();
      minForward=Math.min(minForward,mid.sub(upper).projectOnPlane(line).dot(forward));
      const last=previous.get(side);
      for(const [k,v] of corners.entries()){
        minGround=Math.min(v.y,minGround);
        if(plan.planted){
          contactError=Math.max(contactError,Math.abs(v.y));
          if(last) slip=Math.max(slip,last[k].distanceTo(v));
        } else peak=Math.max(peak,v.y);
      }
      if(plan.planted) previous.set(side,corners);else previous.delete(side);
      return corners;
    });
    if(!pose.left.planted && !pose.right.planted) throw Error('both feet airborne');
    // Project the full boot rectangles onto both sets of local axes.
    let gap=-1;
    for(const {angle} of [pose.left,pose.right]) for(const a of [angle,angle+Math.PI/2]) {
      const [l,r]=feet.map(set=>set.map(v=>v.x*Math.cos(a)-v.z*Math.sin(a)));
      gap=Math.max(gap,Math.min(...l)-Math.max(...r),Math.min(...r)-Math.max(...l));
    }
    soleGap=Math.min(soleGap,gap);
  }
  console.info({samples:samples+1,minGround,slip,soleGap,reachError,contactError,minForward,peak,delta});
  expect(actions.size).toBe(3);
  expect(contactError).toBeLessThan(1e-6);
  expect(minGround).toBeGreaterThan(-1e-6);
  expect(slip).toBeLessThan(1e-6);
  expect(minForward).toBeGreaterThan(0);
  expect(reachError).toBeLessThan(1e-6);
  expect(peak).toBeGreaterThan(.08);
  expect(delta).toBeLessThan(.04);
  expect(soleGap).toBeGreaterThan(0);
});

it('counter-swings the arms and returns to the same stance after a complete trip',()=>{
  const rig=skeleton();
  const [l,r]=rig.limbs;
  const start=rig.bones.map(world);
  for(const t of [1.36,1.87,2.38,2.89]) {
    rig.pose(t);
    const stride=world(l.ankle).z-world(r.ankle).z;
    const swing=world(l.wrist).z-world(r.wrist).z;
    expect(stride*swing).toBeLessThan(-.02);
  }
  rig.pose(duration-1e-6);
  expect(rig.bones.every((b,i)=>world(b).distanceTo(start[i])<1e-4)).toBe(true);
});

it('does not stretch a leg to meet an unreachable target',()=>{
  expect(()=>bendLeg(new T.Vector3(),new T.Vector3(0,-1,0),0)).toThrow();
});
