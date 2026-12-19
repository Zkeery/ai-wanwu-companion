import * as T from 'three';

export const sides=[-1,1] as const;
export type Side=typeof sides[number];
export const size={thigh:.32,shin:.31,ankle:.105,stance:.147,upper:.226,forearm:.202};
const leg=size.thigh+size.shin;
const step=leg*.54;
const straight=6,turn=6;
const pause=.85,pace=.51,pivot=.39;
const walkTime=(straight+1)*pace,turnTime=(turn+1)*pivot;
const half=pause+walkTime+pause+turnTime;
export const duration=2*half;
const up=new T.Vector3(0,1,0);
const down=new T.Vector3(0,-1,0);
const local=(x:number,z:number,yaw:number)=>new T.Vector3(x,0,z).applyAxisAngle(up,yaw);
const smooth=(t:number)=>t*t*(3-2*t);

// Each leg advances between two explicit footprints. During the whole
// opposite step the support foot has the exact same pose in world space.
export function strideAt(seconds:number) {
  const t=seconds%duration;
  const returning=t>=half;
  const time=t%half;
  const advance=T.MathUtils.clamp((time-pause)/pace,0,straight+1);
  const turnPhase=T.MathUtils.clamp((time-2*pause-walkTime)/pivot,0,turn+1);
  const turning=turnPhase>0;
  const phase=turning?turnPhase:advance;
  const count=turning?turn:straight;
  const heading=returning?Math.PI:0;
  const origin=local(0,returning?straight*step:0,0);
  if(turning)origin.add(local(0,straight*step,heading));
  return footwork(phase,count,heading,step,turning?Math.PI/turn:0,origin);
}

// Same footprint solver for arbitrary straight segments and signed turns.
// Coordinates are relative to the route origin in model units.
export function footwork(phase:number,count:number,heading:number,length:number,angleStep:number,base=new T.Vector3(),gentle=false) {
  const turning=angleStep!==0;
  const index=Math.min(count,Math.floor(phase)),u=phase-index;
  const first:Side=turning?(angleStep>0?1:-1):-1;
  const swing=index%2===0?first:-first;
  // Integrate a constant speed with half-step ramps at either end.
  const progress=index===0?.5*u*u:index===count?count-.5*(1-u)**2:phase-.5;
  const center=base.clone().add(local(0,turning?0:progress*length,heading));
  const yaw=heading+progress*angleStep;
  const intensity=smooth(Math.min(1,phase,count+1-phase));
  const foot=(side:Side)=>{
    const active=side===swing;
    const start=Math.max(0,index-(active?1:0)),end=active?Math.min(index+1,count):start;
    const f=T.MathUtils.lerp(start,end,smooth(u));
    const angle=heading+f*angleStep;
    const lift=active?Math.sin(Math.PI*u)**2*(turning?Math.min(1,Math.abs(angleStep)*4):Math.min(1,length*5)):0;
    // Open the stance on the first turning step, close on the last.
    // Keep a planted boot at its existing radius until it lifts again.
    const width=(n:number)=>size.stance+(n>0 && n<count?(turning?.04:gentle?-.037:0):0);
    const radius=T.MathUtils.lerp(width(start),width(end),smooth(u));
    const pos=local(side*(radius+(turning?.018*lift:0)),0,angle);
    if(!turning) pos.add(local(0,(f-progress)*length,heading));
    pos.add(center);
    pos.y=size.ankle+lift*(turning?.071:gentle?.063:.102);
    const pitch=turning?0:lift*((gentle?.08:0)+(gentle?.26:.18)*Math.cos(Math.PI*u));
    return {pos,angle,pitch,planted:lift<1e-9};
  };
  const left=foot(-1),right=foot(1);
  // Transfer weight over the supporting leg without a lateral snap at rest.
  const shift=-swing*(gentle?.043:.031)*Math.sin(Math.PI*u)*intensity;
  const hips=center.clone().add(local(shift,0,yaw));
  const height=turning?.967:gentle?.952:.936;
  hips.y=size.ankle+leg*T.MathUtils.lerp(.993,height,intensity)+intensity*(gentle && !turning?.018:.013)*Math.sin(Math.PI*u)**2;
  const swingRatio=right.pos.clone().sub(left.pos).dot(local(0,1,yaw))/step;
  const action=phase>0 && phase<count+1?(turning?'转身':'行走'):'站稳';
  return {seated:0,hips,center,yaw,left,right,intensity,swingRatio,shift,action,turnDirection:Math.sign(angleStep)};
}

// Plant both ankles and lower the pelvis back over the stool. The same
// IK solves the whole transition in both directions, without scaling bones.
export function sitAt(yaw:number,amount:number){
  const pose=footwork(0,1,yaw,0,0);
  const t=smooth(T.MathUtils.clamp(amount,0,1));
  pose.seated=t;
  pose.hips.add(local(0,-size.thigh*t,yaw));
  pose.hips.y=T.MathUtils.lerp(pose.hips.y,size.shin+size.ankle,t);
  return pose;
}

// Fixed-length two-link IK. The pole is projected into the plane normal to
// the hip-ankle line so that a bent knee always points forward.
export function bendLeg(origin:T.Vector3,goal:T.Vector3,yaw:number) {
  const axis=goal.clone().sub(origin),d=axis.length();
  if(d>leg+1e-6 || d<=Math.abs(size.thigh-size.shin)) throw Error('落脚点超出腿长');
  axis.normalize();
  const pole=local(0,1,yaw);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const a=(size.thigh**2-size.shin**2+d*d)/(2*d);
  return origin.clone().addScaledVector(axis,a).addScaledVector(pole,Math.sqrt(Math.max(0,size.thigh**2-a*a)));
}

export function skeleton(style?:{perfume?:boolean;relax:number;reach:number; openness:number; swing:number; carry:number}) {
  const perfume=!!style?.perfume;
  const bones:T.Bone[]=[];
  function joint(parent:T.Bone|null,name:string,x=0,y=0,z=0) {
    const b=new T.Bone();
    b.name=name;b.position.set(x,y,z);
    parent?.add(b);bones.push(b);
    return b;
  }
  const root=joint(null,'pelvis');
  const chest=joint(root,'chest',0,perfume?.203:.14);
  const neck=joint(chest,'neck',0,.35);
  const head=joint(neck,'head',0,.269);
  const limbs=sides.map(side=>{
    const suffix=side===1?'L':'R';
    const hip=joint(root,'hip.'+suffix,side*size.stance);
    const knee=joint(hip,'knee.'+suffix,0,-size.thigh);
    const ankle=joint(knee,'ankle.'+suffix,0,-size.shin);
    const sole=joint(ankle,'sole.'+suffix,0,-size.ankle,.04);
    const shoulder=joint(chest,'shoulder.'+suffix,side*(style?.reach??.306),perfume?.264:.246);
    const elbow=joint(shoulder,'elbow.'+suffix,0,-size.upper);
    const wrist=joint(elbow,'wrist.'+suffix,0,-size.forearm);
    const palm=joint(wrist,'palm.'+suffix,0,-.068);
    return {hip,knee,ankle,sole,shoulder,elbow,wrist,palm,side};
  });
  function apply(state:ReturnType<typeof footwork>,time=0) {
    const {hips,yaw,swingRatio,shift,intensity,seated}=state;
    root.position.copy(hips);
    const twist=style?.carry??1;
    const lead=state.turnDirection*intensity;
    root.rotation.y=yaw-.072*swingRatio;
    chest.rotation.set(.045*intensity,(.072+.085*twist)*swingRatio+.072*lead,-.47*shift,'YXZ');
    neck.rotation.set(-.035*intensity,-.07*twist*swingRatio+.16*lead,.32*shift);
    // A greeting belongs to entry only. Route intensity drops to zero
    // between a turn and the first stride as well as at each stop.
    const hello=perfume?1-T.MathUtils.smoothstep(time,.42,1.38):0;
    if(perfume){
      neck.rotation.z+=.059*Math.sin(time*1.9)+.08*hello;
      neck.rotation.x+=.025*Math.sin(time*2.6)-.046*hello;
      neck.rotation.y+=.085*lead+.032*Math.sin(time*1.63);
      chest.rotation.z-=shift*.34;
    }
    chest.rotation.x+=(perfume?-.051:.048)*seated+.17*Math.sin(Math.PI*seated);
    neck.rotation.x+=.21*seated;
    for(const {hip,knee,ankle,shoulder,elbow,wrist,side} of limbs) {
      const foot=side===1?state.right:state.left;
      const origin=hip.position.clone().applyQuaternion(root.quaternion).add(hips);
      const mid=bendLeg(origin,foot.pos,(yaw+foot.angle)/2);
      const upper=new T.Quaternion().setFromUnitVectors(down,mid.clone().sub(origin).normalize());
      const lower=new T.Quaternion().setFromUnitVectors(down,foot.pos.clone().sub(mid).normalize());
      hip.quaternion.copy(root.quaternion).invert().multiply(upper);
      knee.quaternion.copy(upper).invert().multiply(lower);
      const flat=new T.Quaternion().setFromEuler(new T.Euler(foot.pitch,foot.angle,0,'YXZ'));
      ankle.quaternion.copy(lower).invert().multiply(flat);
      const swing=side*swingRatio;
      if(seated>0){
        shoulder.rotation.set(.15-.37*seated,0,side*(.16-.15*seated));
        elbow.rotation.set(-.43-.77*seated,0,-side*.39*seated);
        wrist.rotation.set(.076,-side*(.97+.25*seated),-side*.105);
        continue;
      }
      if(perfume){
        const walk=1-hello;
        shoulder.rotation.set((.15+.49*swing)*walk,0,side*(.91*hello+(.156+.017*Math.sin(2*time))*walk));
        elbow.rotation.set(-(.43-.13*swing)*walk,0,side*(1.39*hello+.085*walk));
        wrist.rotation.set(.076*walk,-side*.97*walk,-side*.105);
        continue;
      }
      const ease=(style?.relax??0)*(1-intensity);
      shoulder.rotation.set(.12+(style?.swing??.47)*swing,0,side*((style?.openness??.129)+.034*intensity+ease));
      elbow.rotation.set(-.24-.1*intensity+.08*swing,0,side*1.15*ease);
      wrist.rotation.set(.07+.054*swing,side*2.8*ease,-side*.09);
    }
    root.updateMatrixWorld(true);
    return state;
  }
  const pose=(seconds:number)=>apply(strideAt(seconds),seconds);
  pose(0);
  return {root,bones,limbs,chest,neck,head,pose,apply};
}
