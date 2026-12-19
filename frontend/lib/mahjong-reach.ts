import {MathUtils,Vector3} from 'three';

// Local coordinates of the seated player, with the table in front (-Z).
const ease=(t:number,start:number,end:number)=>MathUtils.smoothstep(t,start,end);
export const wallPosition=(index:number)=>{
  const side=Math.floor(index/2)%4,along=(Math.floor(index/8)-5)*.043;
  return new Vector3(along,.445+(index%2)*.035,.302).applyAxisAngle(up,-side*Math.PI/2);
};
const up=new Vector3(0,1,0);
export type TileTravel={from:Vector3;to:Vector3;draw:boolean;side:number;sourceSide?:number};
export function takeFromWall(wall:number[],side:number){
  // Backs have no identity or private value. Pick the nearest exposed top tile.
  let best=Infinity,slot=-1;
  wall.forEach((index,i)=>{
    if(index%2===0 && wall.includes(index+1))return;
    const p=wallPosition(index).applyAxisAngle(up,side*Math.PI/2);
    const cost=(Math.floor(index/2)%4===side?0:1)+Math.hypot(p.x,p.z-.55);
    if(cost<best){slot=i;best=cost;}
  });
  return slot<0?undefined:wall.splice(slot,1)[0];
}
export function travelPose({from,to,side,draw}:TileTravel,t:number){
  const start=from.clone().applyAxisAngle(up,side*Math.PI/2);
  const end=to.clone().applyAxisAngle(up,side*Math.PI/2);
  const hand=(draw && Math.abs(end.x)>.08?end.x:start.x)<0?-1:1;
  const drop=draw?end:new Vector3(hand*.095,.446,.234);
  // Close on a stationary tile, clear the wall, then release only on felt.
  const carry=ease(t,.29,.60);
  const point=start.clone().lerp(drop,carry);
  const arc=Math.sin(carry*Math.PI);
  point.y+=.101*arc;
  point.x+=hand*.017*arc;
  const grip=ease(t,.18,.29)*(1-ease(t,.60,.71));
  const amount=ease(t,0,.22)*(1-ease(t,.69,1));
  const palm=point.clone();
  palm.y+=.065*(1-grip);
  if(!draw && t>.60){
    const slide=MathUtils.clamp((t-.60)/.24,0,1);
    point.lerp(end,slide*(2-slide));
  }
  return {point:point.applyAxisAngle(up,-side*Math.PI/2),palm,hand,grip,amount,side,
    weight:ease(t,.085,.235)*(1-ease(t,.67,.84)),carry};
}

// When a player's own wall is empty, the neighbour by the remaining stack
// passes the anonymous back along the felt. Only the drawer sees the face.
export function tablePose(path:TileTravel,t:number){
  const {sourceSide,side}=path;
  if(!path.draw || sourceSide===undefined || sourceSide===side)return travelPose(path,t);
  const send=new Vector3(0,.446,.235).applyAxisAngle(up,-sourceSide*Math.PI/2);
  const receive=new Vector3(0,.446,.235).applyAxisAngle(up,-side*Math.PI/2);
  // Go around the central river of discards rather than through it.
  const pass=ease(t,.276,.60);
  const turn=((side-sourceSide+5)%4)-1;
  const angle=-(sourceSide+turn*pass)*Math.PI/2;
  const lane=new Vector3(Math.sin(angle),0,Math.cos(angle));
  lane.multiplyScalar(.235/Math.max(Math.abs(lane.x),Math.abs(lane.z)));
  lane.y=.446;
  if(t<.46){
    const pose=travelPose({...path,to:send,side:sourceSide},t/.46);
    if(t>.276)pose.point.copy(lane);
    return pose;
  }
  const pose=travelPose({...path,from:receive},(t-.46)/.54);
  if(t<.60)pose.point.copy(lane);
  return pose;
}

export type HandPose=ReturnType<typeof travelPose>;

// Two fixed-length arm bones. The elbow bends outwards, away from the table.
export function armBend(shoulder:Vector3,wrist:Vector3,side:number){
  const upper=.222,fore=.212;
  const axis=wrist.clone().sub(shoulder),d=MathUtils.clamp(axis.length(),.04,upper+fore-.0001);
  axis.normalize();
  const pole=new Vector3(side,-.32,.7);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along=(upper**2-fore**2+d*d)/(2*d);
  const elbow=shoulder.clone().addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(upper**2-along**2));
  return {elbow,end:shoulder.clone().addScaledVector(axis,d)};
}
