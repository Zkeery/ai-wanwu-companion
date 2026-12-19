import type { Point, Viewpoint } from './garden-view';

export const rooms = {
  lounge: { name:'客厅', object:'茶几', activity:'灯下读书', mine:'翻开书', theirs:'我来开落地灯', finish:'这页的插画真好看。我们慢慢读吧。',
    seat:{x:-1.52,z:-8.2,yaw:-Math.PI/2,pitch:-.23}, friend:{x:-4.26,z:-7.06} },
  kitchen: { name:'厨房', object:'岛台', activity:'准备早餐', mine:'摆好吐司', theirs:'我来倒两杯橙汁', finish:'早餐好啦。靠窗的位子留给你。',
    seat:{x:2.04,z:-8.2,yaw:Math.PI/2,pitch:-.2}, friend:{x:4.58,z:-6.77} },
  bedroom: { name:'卧室', object:'床铺', activity:'整理床铺', mine:'铺好被子', theirs:'我来摆正枕头', finish:'床铺好了。今晚可以早一点休息。',
    seat:{x:-1.52,z:-13.2,yaw:-Math.PI/2,pitch:-.2}, friend:{x:-4.04,z:-11.58} },
  bath: { name:'卫生间', object:'洗手台', activity:'收拾洗手台', mine:'摆好洗手液', theirs:'我来叠好毛巾', finish:'台面清爽多了，毛巾也放在顺手的地方了。',
    seat:{x:2.3,z:-13.2,yaw:Math.PI/2,pitch:-.19}, friend:{x:4.96,z:-12.09} },
} as const;
export type Room = keyof typeof rooms;
export type Area = Room | 'yard';
export const roomIds = Object.keys(rooms) as Room[];
export const porch: Viewpoint = { x:-1,z:-3.32,yaw:Math.PI,pitch:-.16 };
export const front = -5.7;
export const doors = [
  {x:-1,z:front,across:true}, {x:-1,z:-10.7,across:true}, {x:3.7,z:-10.7,across:true},
  {x:1,z:-8.2,across:false}, {x:1,z:-13.2,across:false},
];
export function areaAt({x,z}:Point):Area {
  if(z>=front) return 'yard';
  if(z>-10.7) return x<1?'lounge':'kitchen';
  return x<1?'bedroom':'bath';
}

// Centre and footprint, in metres. Each opening is 1.64 m before trim.
export type Footprint = readonly [x:number,z:number,width:number,depth:number];
export const walls:Footprint[] = [
  [-6.7,-10.78,.16,9.84],[6.7,-10.78,.16,9.84],[0,-15.7,13.55,.16],
  [-4.26,-5.82,4.88,.16],[3.26,-5.82,6.88,.16],
  [-4.26,-10.7,4.88,.16],[1.35,-10.7,3.06,.16],[5.61,-10.7,2.18,.16],
  [1,-6.62,.16,1.52],[1,-10.7,.16,3.36],[1,-14.86,.16,1.68],
];
export const furniture = {
  sofa:[-5.9,-8.2,1.27,3.14], table:[-4.19,-8.2,1.08,1.52],
  lamp:[-5.94,-6.37,.55,.55], shelf:[-4,-10.34,2.9,.55],
  counter:[6.17,-8.26,.86,4.68], island:[4.9,-8.25,.85,1.52],
  bed:[-5.29,-13.24,2.52,2.02], bedside:[-6.04,-14.83,.77,.75],
  wardrobe:[-2.75,-15.22,2.15,.78], vanity:[6.1,-12.44,.94,2.74],
  bath:[5.61,-15.02,1.93,1.01], toilet:[1.88,-15.07,.83,1.03],
} as const satisfies Record<string,Footprint>;
// Expanded rectangles give the camera shoulder clearance.
export const obstacles = [...walls,...Object.values(furniture)].map(([x,z,w,d])=>({
  left:x-w/2-.27, right:x+w/2+.27, back:z-d/2-.27, front:z+d/2+.27,
}));
