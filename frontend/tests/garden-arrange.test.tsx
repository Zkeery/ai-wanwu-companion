import React,{useState} from 'react';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { plots } from '@/lib/garden-layout';
import { api } from '@/lib/api';
import type { LivingItem,LivingSpace } from '@/lib/contracts';
import type { startGarden } from '@/lib/garden-first-person';
import LivingScene from '@/components/living-scene';

vi.mock('@/components/season-settings',()=>({default:()=>null}));
vi.mock('@/components/space-decorations',()=>({default:()=>null}));
let hooks:Parameters<typeof startGarden>[2];
vi.mock('@/lib/garden-first-person',()=>({
  startGarden:(_:unknown,read:unknown,events:typeof hooks)=>{
    hooks=events;
    hooks.ready();
    return {stop:vi.fn(),dispose:vi.fn()};
  },
}));
const tree:LivingItem={id:'tree1',kind:'tree',...plots[0].coords,stored:false,growth_seconds:0,
  stage:'planted',care_remaining_seconds:0,growth_status:'needs_care'};
const base:LivingSpace={id:'shared',mode:'shared',scene_type:'home',companion_id:null,items:[],can_undo:false,observed_at:10,revision:7};
const button=(name:string)=>screen.getByRole('button',{name});
const click=(name:string)=>fireEvent.click(button(name));
function Home({initial=base}:{initial?:LivingSpace}) {
  const [space,setSpace]=useState(initial);
  return <LivingScene space={space} onChange={setSpace}/>;
}
beforeEach(()=>vi.stubGlobal('WebGL2RenderingContext',class {}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

it('previews from a clicked plot, saves only on confirmation and locates the same tree inside the yard',async()=>{
  const save=vi.spyOn(api.living,'action').mockResolvedValue({...base,revision:8,items:[tree],can_undo:true});
  render(<Home/>);
  fireEvent.click(await screen.findByRole('button',{name:'布置小院'}));
  click('放长椅');
  act(()=>hooks.plot(4));
  expect(screen.getByLabelText('摆放位置')).toHaveValue('4');
  click('取消');
  click('种树');
  expect(save).not.toHaveBeenCalled();
  click('确认种下');
  await screen.findByText('小树已放在窗前。');
  expect(save).toHaveBeenCalledExactlyOnceWith('shared',expect.any(String),7,{action:'place',kind:'tree',...plots[0].coords});
  click('回到小院');
  expect(screen.queryByRole('button',{name:'查看平面庭院'})).toBeNull();
  click('植物照料');
  click('定位小树 1');
  expect(screen.getByRole('region',{name:'布置写实小院'})).toHaveFocus();
  expect(screen.getByRole('region',{name:'小树成长详情'})).toBeVisible();
  expect(button('照料小树')).toBeEnabled();
  expect(save).toHaveBeenCalledTimes(1);
});

it('uses the current revision and same tree id for care, move, storage, restore and undo',async()=>{
  const stored={...tree,stored:true};
  const save=vi.spyOn(api.living,'action');
  const snapshot=(item:LivingItem,revision:number)=>({...base,items:[item],revision,can_undo:true});
  save.mockResolvedValueOnce(snapshot({...tree,growth_status:'growing'},8))
    .mockResolvedValueOnce(snapshot({...tree,...plots[2].coords},9))
    .mockResolvedValueOnce(snapshot(stored,10))
    .mockResolvedValueOnce(snapshot(tree,11))
    .mockResolvedValueOnce(snapshot(stored,12));
  render(<Home initial={snapshot(tree,7)}/>);
  await screen.findByRole('button',{name:'布置小院'});
  act(()=>hooks.plot(0));
  click('照料小树');
  await screen.findByText('已照料小树。');
  expect(button('照料小树')).toBeDisabled();
  click('换位置');
  act(()=>hooks.plot(2));
  click('确认位置');
  await screen.findByText('小树已放在东侧草坪。');
  act(()=>hooks.plot(2));
  click('收起来');
  await screen.findByText('已放入收纳。');
  fireEvent.change(screen.getByLabelText('从收纳中摆回'),{target:{value:tree.id}});
  click('确认位置');
  await screen.findByText('小树已放在窗前。');
  click('撤销上次布置');
  await screen.findByText('已撤销上次布置。');
  expect(save.mock.calls.map(c=>c.slice(2))).toEqual([
    [7,{action:'care',item_id:tree.id}],[8,{action:'move',item_id:tree.id,...plots[2].coords}],
    [9,{action:'store',item_id:tree.id}],[10,{action:'restore',item_id:tree.id,...plots[0].coords}],[11,{action:'undo'}],
  ]);
});

it('blocks duplicates after an uncertain write and does not show a false confirmation',async()=>{
  const save=vi.spyOn(api.living,'action').mockRejectedValue(new Error('连接中断'));
  const read=vi.spyOn(api.living,'space').mockRejectedValueOnce(new Error('离线')).mockResolvedValue(base);
  render(<Home/>);
  fireEvent.click(await screen.findByRole('button',{name:'布置小院'}));
  click('放长椅');
  click('确认摆放');
  await screen.findByRole('button',{name:'核对布置'});
  expect(button('确认摆放')).toBeDisabled();
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/长椅已放在/)).toBeNull();
  click('核对布置');
  await waitFor(()=>expect(button('确认摆放')).toBeEnabled());
  expect(read).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenCalledTimes(1);
});

it('blocks unsafe ground, cancels a drag without writing and confirms the chosen free coordinates',async()=>{
  const save=vi.spyOn(api.living,'action').mockResolvedValue({...base,revision:8,items:[{...tree,x:.6847,y:.1918}]});
  render(<Home/>);
  fireEvent.click(await screen.findByRole('button',{name:'布置小院'}));
  click('种树');
  act(()=>hooks.ground({x:-1,z:2}));
  expect(button('确认种下')).toBeDisabled();
  expect(screen.getByText(/留出通往正门/)).toBeVisible();
  act(()=>hooks.ground({x:2.2167,z:-3.0823}));
  expect(button('确认种下')).toBeEnabled();
  click('取消');
  expect(save).not.toHaveBeenCalled();
  click('种树');
  act(()=>hooks.ground({x:2.2167,z:-3.0823}));
  act(()=>hooks.plot(2));
  expect(screen.getByLabelText('摆放位置')).toHaveValue('2');
  act(()=>hooks.ground({x:2.2167,z:-3.0823}));
  click('确认种下');
  await screen.findByText('小树已放在自选位置。');
  expect(save).toHaveBeenCalledExactlyOnceWith('shared',expect.any(String),7,{action:'place',kind:'tree',x:.6847,y:.1918});
});

it('manages overflow items by id, shows stored progress and nudges before confirmation',async()=>{
  const items=Array.from({length:13},(_,i)=>({...tree,id:'t'+i,stored:i===12}));
  const save=vi.spyOn(api.living,'action').mockResolvedValue({...base,revision:8,items:items.map(i=>i.id==='t11'?{...i,stored:true}:i)});
  render(<Home initial={{...base,items}}/>);
  await screen.findByRole('button',{name:'布置小院'});
  click('植物照料');
  click('定位小树 13');
  expect(screen.getByText('收纳中，成长暂停')).toBeVisible();
  expect(screen.queryByRole('button',{name:'照料小树'})).toBeNull();
  click('摆出');
  click('向右移动');
  expect(screen.getByLabelText('摆放位置')).toHaveValue('');
  click('取消');
  expect(save).not.toHaveBeenCalled();
  const list=screen.getByLabelText('管理小院物件') as HTMLSelectElement;
  expect(list.options).toHaveLength(13);
  fireEvent.change(list,{target:{value:'t11'}});
  expect(screen.getByText(/小树 12 · 待照料 · 待选位置/)).toBeVisible();
  click('收起来');
  await screen.findByText('已放入收纳。');
  expect(save).toHaveBeenCalledExactlyOnceWith('shared',expect.any(String),7,{action:'store',item_id:'t11'});
});

it('keeps atmosphere controls, the visible rain and undo on the same revision chain',async()=>{
  const rain={...base,revision:8,can_undo:true,atmosphere:{rain:true,sound:true}};
  const save=vi.spyOn(api.living,'action').mockResolvedValueOnce(rain).mockResolvedValueOnce({...base,revision:9});
  render(<Home/>);
  await screen.findByRole('button',{name:'布置小院'});
  fireEvent.click(screen.getByText(/天气与雨声/));
  fireEvent.click(screen.getByText(/下点小雨/));
  expect(await screen.findByLabelText('庭院正在下小雨')).toBeVisible();
  expect(button('开启声音')).toBeVisible();
  click('布置小院');
  click('撤销上次布置');
  await screen.findByText('已撤销上次布置。');
  click('回到小院');
  expect(screen.queryByLabelText('庭院正在下小雨')).toBeNull();
  expect(save.mock.calls.map(c=>c.slice(2))).toEqual([[7,{action:'atmosphere',weather:'rain'}],[8,{action:'undo'}]]);
});
