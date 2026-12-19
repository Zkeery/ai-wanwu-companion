import * as T from 'three';
import { expect,it,vi } from 'vitest';
import type { LivingItem, LivingSpace } from '@/lib/contracts';
import { availableSites, plots, yardLayout, placement, placementIssue, freeSite } from '@/lib/garden-layout';
import { gardenProps } from '@/lib/garden-props';
import { roomIds,rooms } from '@/lib/garden-floor';
import { sceneKinds } from '@/lib/living-ui';
import { accessible,clear,entrance,trail,waterside } from '@/lib/garden-view';
import { company } from '@/lib/garden-company';
import { walkers, walkingLanes } from '@/lib/garden-walk';

const plant=(id:string,slot=0,kind='tree'):LivingItem=>({
  id,kind,...plots[slot].coords,stored:false,growth_seconds:0,stage:kind==='tree'?'planted':null,
  care_remaining_seconds:0,growth_status:kind==='tree'?'needs_care':null,
});

it('maps legacy free placements without rewriting them and preserves overflow',()=>{
  const items=[{...plant('old'),x:.61,y:.16},plant('exact'),{...plant('held'),stored:true}];
  const before=JSON.stringify(items);
  const layout=yardLayout(items);
  expect(layout.slots.get(0)?.id).toBe('exact');
  expect(layout.slots.size).toBe(2);
  expect(JSON.stringify(items)).toBe(before);
  const full=yardLayout(Array.from({length:13},(_,i)=>plant(String(i))));
  expect(availableSites(full)).toEqual([]);
  expect(full.overflow).toBe(13-plots.length);
});

it('only saves legal open plots and preserves ids on moves and restores',()=>{
  const items=[plant('a'),{...plant('b',2,'bench'),stored:true}];
  const space={items} as LivingSpace,layout=yardLayout(items);
  for(const slot of [-1,0,99]) expect(placement(space,layout,{kind:'bench',slot})).toBeUndefined();
  expect(placement(space,layout,{kind:'bench',slot:1,id:'missing'})).toBeUndefined();
  expect(placement(space,layout,{kind:'palm',slot:1})).toBeUndefined();
  expect(placement(space,layout,{kind:'tree',slot:2,id:'a'})).toEqual({action:'move',item_id:'a',...plots[2].coords});
  expect(placement(space,layout,{kind:'bench',slot:1,id:'b'})).toEqual({action:'restore',item_id:'b',...plots[1].coords});
  expect(placement(space,layout,{kind:'bench',slot:1})).toEqual({action:'place',kind:'bench',...plots[1].coords});
});

it('protects both everyday walking lanes and the front door even with all benches',()=>{
  const {bounds}=yardLayout(plots.map((_,i)=>plant(String(i),i,'bench')));
  expect(accessible(waterside,bounds)).toBe(true);
  expect(clear(entrance(),rooms.lounge.seat,bounds)).toBe(true);
  for(const room of roomIds) expect(trail(entrance(),rooms[room].seat,undefined,bounds).length).toBeGreaterThan(0);
  let seed=131;
  const group=company(vi.fn(),()=>((seed=seed*16807%2147483647)/2147483647),(a,b,p)=>trail(a,b,p,bounds));
  for(let step=0;step<4600;step++) {
    group.update(entrance(),.05,false,null);
    for(const id of walkers) {
      const p=group.position(id);
      if(!accessible(p,bounds)) throw Error(JSON.stringify({step,p,id}));
    }
  }
  for(const id of walkers) {
    group.invite(id,'lounge');
    for(let i=0;i<240;i++){
      group.update(rooms.lounge.seat,.05,false,null);
      expect(accessible(group.position(id),bounds)).toBe(true);
    }
    expect(group.position(id).z).toBeLessThan(-5.7);
    group.invite(id,null);
  }
});

it('renders seven prop types, preserves tree growth in preview and releases owned resources',()=>{
  const scene=new T.Scene(),wood=new T.Texture();
  const props=gardenProps(scene,wood);
  const woodDispose=vi.spyOn(wood,'dispose');
  const layout=yardLayout(sceneKinds.home.map((kind,i)=>plant(String(i),i,kind)));
  props.update({layout,draft:null});
  expect(new Set(props.root.children.map(m=>m.userData.slot)).size).toBe(7);
  const first=props.root.children[0] as T.InstancedMesh;
  const release=vi.spyOn(first,'dispose');
  props.update({layout,draft:{kind:'tree',id:'0',slot:8,stage:'mature'}});
  expect(release).toHaveBeenCalledOnce();
  const plantParts=props.root.children.filter(m=>m.userData.slot===8);
  expect(plantParts.some(m=>new T.Box3().setFromObject(m).max.y>2)).toBe(true);
  props.dispose();
  expect(scene.children).toHaveLength(0);
  expect(woodDispose).not.toHaveBeenCalled();
});

it('round trips non-shortcut positions for all kinds and keeps the walking lanes open',()=>{
  const point={x:2.2167,z:-3.0823};
  for(const kind of sceneKinds.home) {
    const cmd=placement({items:[]} as unknown as LivingSpace,yardLayout([]),{kind,point});
    expect(cmd).toEqual({action:'place',kind,x:.6847,y:.1918});
    const item={...plant('a',0,kind),...freeSite(point).coords};
    const layout=yardLayout([item]);
    expect(layout.sites[plots.length]).toEqual(freeSite(point));
    for(const [a,b] of walkingLanes) expect(clear(a,b,layout.bounds)).toBe(true);
    expect(clear(entrance(),rooms.lounge.seat,layout.bounds)).toBe(true);
    const space={items:[item]} as LivingSpace;
    expect(placement(space,layout,{kind,point})).toBeUndefined();
    expect(placement(space,layout,{kind,point,id:'a'})).toMatchObject({action:'move',item_id:'a'});
    const stored={...item,stored:true};
    expect(placement({items:[stored]} as LivingSpace,yardLayout([stored]),{kind,point,id:'a'}))
      .toMatchObject({action:'restore',item_id:'a',x:.6847,y:.1918});
  }
});

it('rejects the gate, water, paths, invalid coordinates and occupied ground but allows an eleventh item on open grass',()=>{
  const items=plots.map((_,i)=>plant(String(i),i));
  const empty=yardLayout([]);
  const issues=[
    [0,3,'石板路'],[-4,0,'鱼池'],[3.21,-2.17,'小缺'],[-6,3,'草地'],[NaN,1,'草地'],
  ] as const;
  for(const [x,z,reason] of issues) {
    expect(placementIssue(empty,{kind:'tree',point:{x,z}})).toContain(reason);
  }
  const point={x:3.78,z:1.71};
  expect(placementIssue(empty,{kind:'tree',point})).toBe('');
  const full=yardLayout(items);
  expect(placementIssue(full,{kind:'tree',point})).toBe('');
  const expanded=yardLayout([...items,{...plant('eleven'),...freeSite(point).coords}]);
  expect(expanded.slots.size).toBe(11);
  expect(expanded.overflow).toBe(0);
  for(const [from,to] of walkingLanes) expect(clear(from,to,expanded.bounds)).toBe(true);
  expect(placementIssue(full,{kind:'tree',point,id:'0'})).toBe('');
  const nearby={...plant('a'),...freeSite(point).coords};
  expect(placementIssue(yardLayout([nearby]),{kind:'bench',point:{x:4.1,z:1.8}})).toContain('物件');
  expect(availableSites(yardLayout([nearby]),'bench')).toContain(7);
  const closer={...nearby,...freeSite({x:3.78,z:2.07}).coords};
  expect(availableSites(yardLayout([closer]),'bench')).not.toContain(7);
});

it('repositions the same mesh when dragging and disposes the placement mask',()=>{
  const props=gardenProps(new T.Scene(),new T.Texture());
  const layout=yardLayout([]);
  props.update({layout,draft:{kind:'bench',slot:1}});
  const moving=props.root.children.find(o=>o instanceof T.InstancedMesh)!;
  const mask=props.root.children.find(o=>o instanceof T.Mesh && o.material.map instanceof T.DataTexture) as T.Mesh<T.PlaneGeometry,T.MeshBasicMaterial>;
  const release=vi.spyOn(mask.material.map!,'dispose');
  props.update({layout,draft:{kind:'bench',point:{x:2.2167,z:-3.0823}}});
  expect(props.root.children).toContain(moving);
  expect(moving.position.x).toBeCloseTo(2.2167,3);
  expect(moving.position.z).toBeCloseTo(-3.0823,3);
  props.update({layout,draft:null});
  expect(props.root.children).toHaveLength(0);
  props.dispose();
  expect(release).toHaveBeenCalledOnce();
});
