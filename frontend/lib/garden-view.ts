import { obstacles } from './garden-floor';
import { pose, type Walker, type newWalk } from './garden-walk';

export type Point = { x: number; z: number };
export type Viewpoint = Point & { yaw: number; pitch: number };
export const entrance = (): Viewpoint => ({ x: -1, z: 4.55, yaw: 0, pitch: -.135 });
export const waterside: Viewpoint = { x: -2.95, z: 2.95, yaw: .23, pitch: -.36 };
export const pool = { x: -3.98, z: -.26, width: 3.3, depth: 4.02 };
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export function friendPoint(pair: ReturnType<typeof newWalk>, id: Walker) {
  return yardPoint(pose(pair[id]));
}
export function yardPoint(p:{x:number;y:number}) {
  return { x: (p.x - 616) / 145, z: (p.y - 818) / 60 };
}

export const barriers=[
  ...obstacles,
  {left:-8,right:-1.54,back:-5.7,front:-4.24},
  {left:-.46,right:8,back:-5.7,front:-4.24},
  {left:-8,right:-5.95,back:-5.7,front:6},
  {left:5.95,right:8,back:-5.7,front:6},
  {left:-8,right:-5,back:1.95,front:6},
  {left:4.6,right:8,back:3.45,front:6},
  {left:pool.x-pool.width/2-.32,right:pool.x+pool.width/2+.32,
    back:pool.z-pool.depth/2-.32,front:pool.z+pool.depth/2+.32},
];

export function accessible({x,z}:Point,bounds=barriers) {
  return Math.abs(x)<6.35 && z<=5 && z>=-15.34 &&
    !bounds.some(b=>x>=b.left && x<=b.right && z>=b.back && z<=b.front);
}

// Resolve each axis separately so a diagonal step can slide along a wall.
export function moveViewer(eye: Viewpoint, side: number, forward: number, dt: number, others: Point[], bounds=barriers) {
  const stride = 2.35 * Math.min(dt, .06) / Math.max(1, Math.hypot(side, forward));
  const s = Math.sin(eye.yaw), c = Math.cos(eye.yaw);
  const canStep = (p: Point) => accessible(p,bounds) &&
    others.every(o => distance(p, o) >= Math.min(.88, distance(eye, o)));
  const x = eye.x + (s * forward + c * side) * stride;
  const z = eye.z + (s * side - c * forward) * stride;
  if (canStep({ x, z: eye.z })) eye.x = x;
  if (canStep({ x: eye.x, z })) eye.z = z;
}

export const directions = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

// Test the whole segment against each rectangle. Sampling can miss a door corner.
export function clear(a:Point,b:Point,bounds=barriers) {
  const dx=b.x-a.x, dz=b.z-a.z;
  return !bounds.some(r=>{
    if(!dx && (a.x<r.left || a.x>r.right)) return false;
    if(!dz && (a.z<r.back || a.z>r.front)) return false;
    const enterX=dx?((dx>0?r.left:r.right)-a.x)/dx:0;
    const exitX=dx?((dx>0?r.right:r.left)-a.x)/dx:1;
    const enterZ=dz?((dz>0?r.back:r.front)-a.z)/dz:0;
    const exitZ=dz?((dz>0?r.front:r.back)-a.z)/dz:1;
    return Math.max(0,enterX,enterZ)<=Math.min(1,exitX,exitZ);
  });
}

// Search only on a new request. Shorten the grid route to unobstructed segments.
export function trail(from:Point,to:Point,avoid?:Point,bounds=barriers):Point[] {
  if(!accessible(to,bounds)) return [];
  // A temporary passing space for a stationary companion, only on a blocked route.
  const radius=avoid?Math.min(.94,distance(from,avoid)-.001):0;
  const open=(a:Point,b:Point)=>{
    if(avoid) {
      const dx=b.x-a.x,dz=b.z-a.z;
      const t=clamp(((avoid.x-a.x)*dx+(avoid.z-a.z)*dz)/(dx*dx+dz*dz || 1),0,1);
      if(Math.hypot(a.x+t*dx-avoid.x,a.z+t*dz-avoid.z)<radius) return false;
    }
    return clear(a,b,bounds);
  };
  if(open(from,to)) return [to];
  type Node = Point & { parent?:Node };
  const queue:Node[]=[{x:from.x,z:from.z}];
  const seen=new Set<number>([0]);
  for(let i=0;i<queue.length;i++) {
    const node=queue[i];
    if(distance(node,to)<.36 && open(node,to)) {
      const path=[to];
      let next:Node=node;
      while(next.parent) {
        if(!open(next.parent,path[0])) path.unshift({x:next.x,z:next.z});
        next=next.parent;
      }
      return path;
    }
    for(const [dx,dz] of [[0,1],[0,-1],[1,0],[-1,0]]) {
      const x=node.x+dx*.2,z=node.z+dz*.2;
      const key=Math.round((x-from.x)*5)*128+Math.round((z-from.z)*5);
      if(seen.has(key)) continue;
      seen.add(key);
      if(accessible({x,z},bounds) && open(node,{x,z})) queue.push({x,z,parent:node});
    }
  }
  return [];
}

export function walkTrail(p:Point,path:Point[],step:number) {
  const next=path[0];
  if(!next) return;
  const d=distance(p,next);
  if(d<=step) {
    p.x=next.x; p.z=next.z;
    path.shift();
  } else {
    p.x+=(next.x-p.x)*step/d;
    p.z+=(next.z-p.z)*step/d;
  }
}
