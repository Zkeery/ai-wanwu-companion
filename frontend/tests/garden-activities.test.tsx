import React from 'react';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import type {startGarden} from '@/lib/garden-first-person';
import GardenHome from '@/components/garden-home';
import {ActivityMenu,type Arrangements} from '@/components/garden-activities';
import type {LivingItem} from '@/lib/contracts';
import {plots,yardLayout} from '@/lib/garden-layout';

afterEach(()=>{vi.doUnmock('@/lib/garden-first-person');vi.unstubAllGlobals();});
const world={activity:'rest' as const,area:'indoor' as const,leisure:{activity:'television' as const,station_version:1 as const,seat_id:'television-0'}};
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));

it('resumes a saved programme without writing, changes channel and clears only leisure on exit',async()=>{
  type Engine=Parameters<typeof startGarden>;
  let read!:Engine[1],events!:Engine[2];
  vi.stubGlobal('WebGL2RenderingContext',class {});
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:false})));
  vi.doMock('@/lib/garden-first-person',()=>({startGarden:(_:unknown,get:Engine[1],hooks:Engine[2])=>{
    read=get;events=hooks;hooks.ready();return {dispose:vi.fn(),stop:vi.fn()};
  }}));
  const save=vi.fn(async()=>true);
  render(<GardenHome arrangements={{world,disabled:false,save}}/>);
  await screen.findByLabelText('选择通话伙伴');
  fireEvent.click(screen.getByText('住处活动 · 看电视'));
  expect(read().outing).toBeUndefined();
  expect(screen.getByText(/按已保存的安排从头开始/)).toBeVisible();
  click('继续看电视');
  const plan=read().outing!;
  expect(plan.kind).toBe('television');
  expect(save).not.toHaveBeenCalled();
  expect(screen.queryByText('换台')).toBeNull();
  act(()=>events.outing?.(plan.run+1,'active'));
  expect(screen.queryByText('换台')).toBeNull();
  act(()=>events.outing?.(plan.run,'active'));
  click('换台');
  expect(read().outing?.cue).toBe(1);
  await act(async()=>click('结束休闲'));
  expect(save).toHaveBeenCalledExactlyOnceWith({action:'world_leisure',activity:null});
  expect(read().outing?.leaving).toBe(true);
  act(()=>events.outing?.(plan.run,'finished'));
  expect(read().outing).toBeUndefined();
  expect(screen.getByLabelText('走动控制')).toBeVisible();
});
function menu(save:Arrangements['save'],items:LivingItem[]=[]){
  const begin=vi.fn(),arrange=vi.fn();
  render(<ActivityMenu data={{world,disabled:false,save}} layout={yardLayout(items)}
    people={[{id:2,name:'同行者'},{id:'tao',name:'陶陶'}]} live unavailable="" begin={begin} arrange={arrange} inRoom={false}/>);
  fireEvent.click(screen.getByText('住处活动 · 看电视'));
  return {begin,arrange};
}
it('requires a real bench and refuses to launch after a failed save',async()=>{
  const save=vi.fn(async()=>false);
  const {begin,arrange}=menu(save);
  click('坐长椅');click('去布置长椅');
  expect(arrange).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
  click('睡觉');
  await screen.findByText('安排未确认，暂时没有出发。');
  expect(begin).not.toHaveBeenCalled();
});
it('assigns the selected companion to the existing bench at its real placement',async()=>{
  const save=vi.fn(async()=>true);
  const {begin}=menu(save,[{id:'abc-3',kind:'bench',...plots[7].coords,stored:false} as LivingItem]);
  click('邀请陶陶');click('邀请同行者');
  click('坐长椅');
  await waitFor(()=>expect(begin).toHaveBeenCalledWith('bench',['tao'],plots[7]));
  expect(save).toHaveBeenCalledExactlyOnceWith({action:'world_leisure',activity:'bench',station_version:1,seat_id:'bench-abc-3-0'});
});

it('keeps a call participant and prevents duplicate submissions or stale launches when peers leave',async()=>{
  let resolve!:(ok:boolean)=>void;
  const save=vi.fn(()=>new Promise<boolean>(r=>{resolve=r;}));
  const begin=vi.fn();
  const people=[{id:1,name:'甲'},{id:2,name:'乙'}, {id:'xiaoq' as const,name:'小缺'},{id:'tao' as const,name:'陶陶'}];
  const props={data:{world,disabled:false,save},people,locked:1,begin,arrange:vi.fn(),inRoom:false,live:true,unavailable:''};
  const view=render(<ActivityMenu {...props}/>);
  fireEvent.click(screen.getByText('住处活动 · 看电视'));
  expect(screen.getByLabelText('邀请甲')).toBeDisabled();
  click('邀请小缺');click('邀请陶陶');
  expect(screen.getByLabelText('邀请乙')).toBeDisabled();
  click('喝茶');click('喝茶');
  expect(save).toHaveBeenCalledOnce();
  expect(screen.getByText('正在安排喝茶…')).toBeVisible();
  view.rerender(<ActivityMenu {...props} people={people.slice(0,3)}/>);
  await act(async()=>resolve(true));
  expect(begin).not.toHaveBeenCalled();
});
it('sends one original command for three, tracks arrivals, and retains choices on exit',async()=>{
  type Engine=Parameters<typeof startGarden>;
  let read!:Engine[1],events!:Engine[2];
  vi.stubGlobal('WebGL2RenderingContext',class {});
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:false})));
  vi.doMock('@/lib/garden-first-person',()=>({startGarden:(_:unknown,get:Engine[1],hooks:Engine[2])=>{
    read=get;events=hooks;hooks.ready();return {dispose:vi.fn(),stop:vi.fn()};
  }}));
  const save=vi.fn(async()=>true);
  const {readBiped}=await import('@/lib/biped-design');
  const examples=(await import('@/app/local-biped/examples.json')).default;
  const person={id:14,name:'小方',status:'ready',biped:readBiped(examples[0].design)} as import('@/lib/contracts').Character;
  render(<GardenHome residents={[person]} arrangements={{world,disabled:false,save}}/>);
  await screen.findByLabelText('选择通话伙伴');
  fireEvent.click(screen.getByText('住处活动 · 看电视'));
  click('邀请小缺');click('邀请陶陶');
  await act(async()=>click('看电视'));
  const trip=read().outing!;
  expect(screen.getByText('一起语音')).toBeVisible();
  expect(trip).toMatchObject({id:14,others:['xiaoq','tao']});
  expect(save).toHaveBeenCalledExactlyOnceWith({action:'world_leisure',activity:'television',station_version:1});
  act(()=>events.outing?.(trip.run,'walking',[14,'xiaoq']));
  expect(screen.getByText(/2\/3 已到，陶陶在路上/)).toBeVisible();
  expect(screen.queryByText('换台')).toBeNull();
  act(()=>events.outing?.(trip.run,'active',[14,'xiaoq','tao']));
  expect(screen.getByText('和小方聊聊')).toBeVisible();
  await act(async()=>click('结束休闲'));
  act(()=>events.outing?.(trip.run,'finished'));
  expect(screen.queryByText('一起语音')).toBeNull();
  expect(screen.getByLabelText('邀请陶陶')).toHaveAttribute('aria-pressed','true');
});

it('routes the speaking face to the audible group member while walking and drinking tea',async()=>{
  type Engine=Parameters<typeof startGarden>;
  let read!:Engine[1],events!:Engine[2];
  vi.stubGlobal('WebGL2RenderingContext',class {});
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:true})));
  vi.doMock('@/lib/garden-first-person',()=>({startGarden:(_:unknown,get:Engine[1],hooks:Engine[2])=>{
    read=get;events=hooks;hooks.ready();return {dispose:vi.fn(),stop:vi.fn()};
  }}));
  const finish=vi.fn(),start=vi.fn();
  const dial=vi.spyOn(await import('@/lib/yard-call'),'yardCall').mockImplementation((_,_loc,_msg,_face,end)=>{
    finish.mockImplementation(()=>end('已结束'));
    return {start,finish,mute:vi.fn()};
  });
  try{
    render(<GardenHome residents={[]} arrangements={{world,disabled:false,save:vi.fn(async()=>true)}}/>);
    await screen.findByLabelText('选择通话伙伴');
    fireEvent.click(screen.getByText('住处活动 · 看电视'));
    click('邀请陶陶');
    await act(async()=>click('喝茶'));
    expect(dial).not.toHaveBeenCalled();
    click('一起语音');
    await screen.findByText('挂断');
    const args=dial.mock.calls[0],loc=args[1],playback=args[7]!;
    expect(playback.members).toEqual(['xiaoq','tao']);
    expect(typeof loc==='function' && loc()).toMatchObject({activity:'tea',stage:'walking'});
    act(()=>{args[6]?.('speaking');playback.onSpeaker('tao');args[3](.62,.4);});
    expect(read().speech).toMatchObject({id:'tao',open:.62});
    act(()=>events.outing?.(read().outing!.run,'active',['xiaoq','tao']));
    click('我来倒茶');
    expect(typeof loc==='function' && loc()).toMatchObject({activity:'tea',stage:'active',cue:1});
    act(()=>{playback.onSpeaker('xiaoq');args[3](.41,.29);});
    expect(read().speech).toMatchObject({id:'xiaoq',open:.41});
    expect(start).toHaveBeenCalledOnce();
    await act(async()=>click('结束休闲'));
    expect(finish).toHaveBeenCalledOnce();
  }finally{dial.mockRestore();}
});
