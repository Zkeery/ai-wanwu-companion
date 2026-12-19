import type { LivingItem, LivingSpace } from './contracts';
import { sceneKinds } from './living-ui';
import { barriers, clear, pool, waterside, type Point } from './garden-view';
import { walkingLanes } from './garden-walk';

// The centre path, fish pond, gates and shared walking lanes stay open.
// Keep the storage coordinates distinct from the metre coordinates.
export const plots = [
  { name:'窗前', x:1.18, z:-3.49 },
  { name:'池畔', x:-3.03, z:-3.42 },
  { name:'东侧草坪', x:4.66, z:.42 },
  { name:'花篱旁', x:3.24, z:-3.49 },
  { name:'西墙边', x:-5.07, z:-3.42 },
  { name:'东墙边', x:5.14, z:-3.49 },
  { name:'池边小径', x:-3.76, z:3.79 },
  { name:'草坪中央', x:2.67, z:2.68 },
  { name:'院门右侧', x:1.13, z:3.88 },
  { name:'树荫下', x:3.66, z:3.9 },
].map(p=>({...p,coords:{x:Math.round((p.x+6)*100/12)/100,y:Math.round((p.z+5)*10)/100}}));

export type YardDraft={id?:string; kind?:string; slot?:number; point?:Point; stage?:LivingItem['stage']};
export type YardCommand =
  | {action:'place';kind:string;x:number;y:number}
  | {action:'move'|'restore';item_id:string;x:number;y:number}
  | {action:'care'|'store';item_id:string}
  | {action:'undo'};
export type YardEditor={
  space:LivingSpace; busy:boolean; error:string; uncertain:boolean;
  save:(command:YardCommand)=>Promise<boolean>;
  refresh:()=>Promise<void>;
};

type Site = typeof plots[number];
type Occupancy = {slots:Map<number,LivingItem>;sites:Site[]};

// Quantize once in storage space. The preview uses the same position as a reload.
function siteAt({x,y}:Site['coords']):Site {
  const preset=plots.find(p=>p.coords.x===x && p.coords.y===y);
  return preset??{name:'自选位置',x:x*12-6,z:y*10-5,coords:{x,y}};
}
export function freeSite({x,z}:Point) {
  return siteAt({x:Math.round((x+6)*10000/12)/10000,y:Math.round((z+5)*1000)/10000});
}

function footprint({x,z}:Point,kind:string,padding=0) {
  const size=kind==='tree' ? .41 : .54;
  const w=(kind==='bench' ? .87 : kind==='pond' ? .73 : size)+padding;
  const d=(kind==='bench' ? .4 : kind==='pond' ? .68 : size)+padding;
  return {left:x-w,right:x+w,back:z-d,front:z+d};
}
type Box=ReturnType<typeof footprint>;
function overlaps(a:Box,b:Box) {
  return a.left<b.right && a.right>b.left && a.front>b.back && a.back<b.front;
}

export function blocked(layout:Occupancy,site:Site,kind:string,ignore?:string) {
  const {x,z}=site;
  if(!Number.isFinite(x+z) || x< -5.95 || x>5.95 || z< -4.24 || z>4.9)
    return '请把物件放在院内的草地上。';
  const box=footprint(site,kind);
  // The ten original anchors were chosen by hand, including spots near the boundary.
  if(!plots.includes(site)) {
    if(box.left< -6.38 || box.right>6.38 || box.back< -4.18 || box.front>4.98 ||
      (box.left< -5 && box.front>1.95) || (box.right>4.6 && box.front>3.45))
      return '离院墙或树干太近了，往草地里挪一点。';
    if(box.left<.13 && box.right> -1.87) return '请留出通往正门的石板路。';
    if(overlaps(box,{left:pool.x-pool.width/2-.18,right:pool.x+pool.width/2+.18,
      back:pool.z-pool.depth/2-.18,front:pool.z+pool.depth/2+.18}) ||
      overlaps(box,footprint(waterside,'tree'))) return '这里是鱼池和池边座位，换块草地吧。';
    const lane=[footprint(site,kind,.2)];
    if(walkingLanes.some(([a,b])=>!clear(a,b,lane))) return '小缺和陶陶会经过这里，请留条路。';
  }
  for(const [slot,item] of layout.slots) {
    if(item.id!==ignore && overlaps(box,footprint(layout.sites[slot],item.kind,.035)))
      return '这里已经有物件了，挪开一点再放。';
  }
  return '';
}

export function yardLayout(items:LivingItem[]) {
  const slots=new Map<number,LivingItem>(),sites=plots.slice();
  const layout={slots,sites};
  const placed=items.filter(i=>!i.stored && sceneKinds.home.includes(i.kind));
  const other:LivingItem[]=[],pending:LivingItem[]=[];
  // Keep previously saved shortcuts first, then exact safe coordinates.
  for(const item of placed) {
    const index=plots.indexOf(siteAt(item));
    if(index>=0 && !slots.has(index)) slots.set(index,item);
    else other.push(item);
  }
  for(const item of other) {
    const site=siteAt(item);
    if(blocked(layout,site,item.kind)) pending.push(item);
    else slots.set(sites.push(site)-1,item);
  }
  // Unsafe or coincident flat-view coordinates are projected only for display.
  for(const item of pending) {
    const nearest=availableSites(layout,item.kind).sort((a,b)=>{
      const distance=(i:number)=>Math.hypot(plots[i].coords.x-item.x,plots[i].coords.y-item.y);
      return distance(a)-distance(b);
    })[0];
    if(nearest!==undefined) slots.set(nearest,item);
  }
  const bounds=[...barriers];
  for(const [index,item] of slots) {
    if(item.kind!=='fireflies') bounds.push(footprint(sites[index],item.kind,item.kind==='bench'?.16:.1));
  }
  return {slots,sites,bounds,overflow:placed.length-slots.size};
}
export type YardLayout=ReturnType<typeof yardLayout>;
export type YardScene={ layout:YardLayout; draft:YardDraft|null };

export function availableSites(layout:Occupancy,kind='tree',ignore?:string) {
  return plots.flatMap((site,i)=>layout.slots.has(i) || blocked(layout,site,kind,ignore)?[]:[i]);
}

// If all shortcuts are occupied, also offer a safe starting point on the open lawn.
export function sparePosition(layout:YardLayout,kind:string,id?:string) {
  for(let row=0;row<42;row++) for(let column=0;column<59;column++) {
    const site=freeSite({x:column/5-5.8,z:row/5-3.8});
    if(!blocked(layout,site,kind,id)) return {x:site.x,z:site.z};
  }
}

export function previewSite({point,slot}:YardDraft) {
  return point?freeSite(point):slot===undefined?undefined:plots[slot];
}
export function placementIssue(layout:YardLayout,draft:YardDraft) {
  const site=previewSite(draft);
  if(!draft.kind || !site) return '当前找不到合适的位置，可先收起其他物件。';
  return blocked(layout,site,draft.kind,draft.id);
}
export function placement(space:LivingSpace,layout:YardLayout,draft:YardDraft):YardCommand|undefined {
  const {kind,id}=draft;
  const site=previewSite(draft);
  if(!kind || !sceneKinds.home.includes(kind) || !site || placementIssue(layout,draft)) return;
  const coords=site.coords;
  if(!id) return {action:'place',kind,...coords};
  const item=space.items.find(i=>i.id===id && i.kind===kind);
  if(item) return {action:item.stored?'restore':'move',item_id:id,...coords};
}
