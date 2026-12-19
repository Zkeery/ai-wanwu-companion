import React,{useState} from 'react';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import YardMahjong from '@/components/yard-mahjong';
import {clearToken,setToken} from '@/lib/auth';
import {gatherings,parseGathering} from '@/lib/gatherings';
import {sharedMahjongApi} from '@/lib/shared-mahjong';
import type {YardTable} from '@/lib/yard-mahjong';
import {sharedMahjongFixture,mahjongGroupId} from './shared-mahjong-fixtures';

const key='yard-mahjong-v1:owner:yard';
afterEach(()=>{clearToken();localStorage.removeItem(key);vi.restoreAllMocks();});
function Panel({scope='owner:yard',relay=vi.fn(),connected=false}){
  const [table,setTable]=useState<YardTable>();
  return <YardMahjong scope={scope} relay={relay} people={[]} visible connected={connected} phase={table?'seated':'walking'}
    table={table} publish={setTable}/>;
}
function click(label:string){fireEvent.click(screen.getByRole('button',{name:label}));}
it('uses recorded companion voices on a resumed spectator table and yields to an active call',async()=>{
  setToken('fake');
  localStorage.setItem(key,JSON.stringify({rules:'sichuan',seats:[-1,-2,'xiaoq','tao'],seed:16,log:[]}));
  const heard:string[]=[];
  let finishClip:(()=>void)|undefined;
  vi.spyOn(HTMLMediaElement.prototype,'play').mockImplementation(async function(this:HTMLMediaElement){
    finishClip=()=>this.dispatchEvent(new Event('ended'));
    heard.push(new URL(this.src).pathname.split('/').at(-2)!);
  });
  const pause=vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
  const panel=render(<Panel/>);
  const resume=await screen.findByText(/继续上局/);
  vi.useFakeTimers();
  try{
    fireEvent.click(resume);
    await act(async()=>{});
    expect(screen.getByText('四川血战 · 旁观')).toBeVisible();
    const tick=()=>act(()=>{
      finishClip?.();
      vi.advanceTimersByTime(1200);
    });
    for(let i=0;i<45 && new Set(heard).size<4;i++)tick();
    expect(new Set(heard)).toEqual(new Set(['Moon','Ryan','Ethan','Cherry']));
    const before=heard.length;
    const stopped=pause.mock.calls.length;
    panel.rerender(<Panel connected/>);
    expect(screen.getByText('通话中，暂停报牌')).toBeDisabled();
    expect(pause.mock.calls.length).toBeGreaterThan(stopped);
    for(let i=0;i<10;i++)tick();
    expect(heard).toHaveLength(before);
    panel.rerender(<Panel/>);
    for(let i=0;i<10 && heard.length===before;i++)tick();
    expect(heard.length).toBeGreaterThan(before);
  }finally{vi.useRealTimers();}
});
it('persists only an explicit deal, restores the exact hand, isolates homes and refuses stale writes',async()=>{
  setToken('fake');
  const panel=render(<Panel/>);
  expect(localStorage.getItem(key)).toBeNull();
  click('快门（本地陪打）');click('邀请并入座');
  const hand=screen.getByLabelText('我的手牌').textContent;
  await waitFor(()=>expect(localStorage.getItem(key)).toBeTruthy());
  const saved=localStorage.getItem(key)!;
  expect(screen.queryByText('看出牌、组合和积分明细')).toBeNull();
  expect(screen.getByLabelText('我的手牌').querySelectorAll('canvas')).toHaveLength(14);
  click('桌面近看');click('回到我的座位');
  expect(localStorage.getItem(key)).toBe(saved);
  expect(Object.keys(JSON.parse(saved)).sort()).toEqual(['log','rules','seats','seed']);
  expect(saved).not.toMatch(/手牌|fake|voice|mahjong-0/);
  panel.unmount();
  const other=render(<Panel scope="owner:other"/>);
  await act(async()=>{});
  expect(screen.queryByText(/继续上局/)).toBeNull();
  other.unmount();
  render(<Panel/>);
  fireEvent.click(await screen.findByText(/继续上局/));
  expect(screen.getByLabelText('我的手牌').textContent).toBe(hand);
  await act(async()=>{});
  localStorage.setItem(key,'changed-by-another-window');
  act(()=>window.dispatchEvent(new StorageEvent('storage',{key})));
  expect(screen.queryByLabelText('我的手牌')).toBeNull();
  expect(localStorage.getItem(key)).toBe('changed-by-another-window');
});
it('does not silently repair, replace or auto-resume a broken local save',async()=>{
  setToken('fake');localStorage.setItem(key,'bad');
  render(<Panel/>);
  fireEvent.click(await screen.findByText(/继续上局/));
  expect(screen.getByRole('alert')).toHaveTextContent('原记录已保留');
  expect(localStorage.getItem(key)).toBe('bad');
});
function sharedTable(){
  setToken('fake');
  const data=sharedMahjongFixture();data.game!.can_advance=false;
  const g=parseGathering({id:mahjongGroupId,title:'一起住',scene_type:'home',revision:1,me:'owner',is_manager:true,
    mahjong_available:true,closed:false,members:[{id:'owner',name:'甲',manager:true}],
    companions:[1,2,3,4].map(id=>({id,name:'成员'+id,owner_id:id===1?'owner':'other',activity:'observe',x:.5,y:.5})),
    items:[],votes:[],events:[],stories:[],story_enabled:false,goal:null,season:{current_season:null}});
  vi.spyOn(gatherings,'list').mockResolvedValue([{...g,member_count:2}]);
  vi.spyOn(gatherings,'read').mockResolvedValue(g);
  const write=vi.spyOn(gatherings,'command').mockResolvedValue(g);
  const read=vi.spyOn(sharedMahjongApi,'read').mockResolvedValue(data);
  return {data,g,write,read};
}
it('announces a shared end once even when the final event sequence did not change',async()=>{
  const {data,read}=sharedTable();
  const sources:string[]=[];
  vi.spyOn(HTMLMediaElement.prototype,'play').mockImplementation(async function(this:HTMLMediaElement){
    sources.push(this.src);
  });
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
  render(<Panel/>);
  click('共同住处牌桌');
  fireEvent.click(await screen.findByText('一起住'));
  await screen.findByText('查看我的手牌');
  expect(sources).toHaveLength(0);
  const finished=structuredClone(data);
  Object.assign(finished.game!,{status:'ended',phase:'ended',revision:2,
    settlement:{reason:'three-winners',ready_character_ids:[],flower_pig_character_ids:[]}});
  read.mockResolvedValue(finished);
  click('核对牌局');
  await waitFor(()=>expect(sources).toHaveLength(1));
  expect(sources[0]).toContain('mahjong-three-winners.wav');
  read.mockResolvedValue(structuredClone(finished));
  click('核对牌局');
  await act(async()=>{});
  expect(sources).toHaveLength(1);
  click('关闭报牌');
});
it('projects only public server data in seat order and only offers seats for owned participants',async()=>{
  const {g,write}=sharedTable();
  const relay=vi.fn();
  render(<Panel relay={relay}/>);
  click('共同住处牌桌');
  fireEvent.click(await screen.findByText('一起住'));
  await screen.findByText('查看我的手牌');
  await waitFor(()=>expect(relay).toHaveBeenCalled());
  const projection=relay.mock.lastCall![0];
  expect(projection.seats).toEqual([1,2,3,4]);
  expect(projection.broadcast.game).not.toHaveProperty('own_hands');
  expect(screen.queryByText('一万')).toBeNull();
  expect(screen.queryByText('邀请成员2入座')).toBeNull();
  expect(write).not.toHaveBeenCalled();
  click('邀请成员1入座');
  await waitFor(()=>expect(write).toHaveBeenCalledWith(g,{action:'leisure',character_id:1,activity:'mahjong',seat_id:null,station_version:1},expect.any(String)));
  expect(localStorage.getItem(key)).toBeNull();
});

it.each([
  ['sichuan',16,161,'三家已胡',true],
  ['sichuan',5,247,'牌墙已摸完',false],
  ['basic',1,134,'胡牌了',true],
] as const)('explains %s at seed %i and only redeals with consent',async(rules,seed,steps,reason,human)=>{
  setToken('fake');
  const seats=[human?'me':-2,'xiaoq','tao',-1];
  const saved=JSON.stringify({seats,rules,seed,log:Array(steps).fill(null)});
  localStorage.setItem(key,saved);
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<Panel/>);
  fireEvent.click(await screen.findByText(/继续上局/));
  expect(screen.getByRole('status')).toHaveTextContent(reason);
  if(seed===16)expect(screen.getByText(/余 21 张/)).toBeVisible();
  expect(document.querySelector('[data-turn=true]')).toBeNull();
  await act(async()=>{});
  const prior=JSON.parse(localStorage.getItem(key)!);
  click('再来一局');
  expect(screen.getByText('本局结束')).toBeVisible();
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(prior);
  click('再来一局');
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({seats,rules,log:[]});
  expect(screen.queryByText('本局结束')).toBeNull();
  expect(!!screen.queryByLabelText('我的手牌')).toBe(human);
  expect(!!screen.queryByText('托管')).toBe(human);
  if(seed===16)expect(screen.getByText('选三张同花色的牌')).toBeVisible();
  click('保存并离桌');
});

it('retains the result when a different tab has already changed the local save',async()=>{
  setToken('fake');
  localStorage.setItem(key,JSON.stringify({rules:'sichuan',seats:['me','xiaoq','tao',-1],seed:16,log:Array(161).fill(null)}));
  vi.spyOn(window,'confirm').mockReturnValue(true);
  render(<Panel/>);
  fireEvent.click(await screen.findByText(/继续上局/));
  await act(async()=>{});
  localStorage.setItem(key,'a newer record');
  click('再来一局');
  expect(localStorage.getItem(key)).toBe('a newer record');
  expect(screen.queryByText('本局结束')).toBeNull();
});

it('keeps a restored result quiet without advancing or changing the save',async()=>{
  setToken('fake');
  const saved=JSON.stringify({rules:'sichuan',seats:['me','xiaoq','tao',-1],seed:16,log:Array(161).fill(null)});
  localStorage.setItem(key,saved);
  const play=vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue();
  render(<Panel/>);
  fireEvent.click(await screen.findByText(/继续上局/));
  await act(async()=>{});
  expect(play).not.toHaveBeenCalled();
  expect(screen.queryByText('听结算')).toBeNull();
  fireEvent.click(screen.getByText('关闭报牌'));
  fireEvent.click(screen.getByText('开启报牌'));
  expect(play).not.toHaveBeenCalled();
  expect(screen.getByText(/余 21 张/)).toBeVisible();
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(JSON.parse(saved));
});

it.each([
  ['sichuan',16,159,'three-winners'],
  ['sichuan',5,246,'wall-exhausted'],
  ['basic',1,133,'won'],
] as const)('automatically plays the %s result once at seed %i',async(rules,seed,steps,result)=>{
  setToken('fake');
  const seats=[-2,'xiaoq','tao',-1];
  localStorage.setItem(key,JSON.stringify({rules,seats,seed,log:Array(steps).fill(null)}));
  const heard:HTMLMediaElement[]=[];
  const play=vi.spyOn(HTMLMediaElement.prototype,'play').mockImplementation(async function(this:HTMLMediaElement){
    heard.push(this);
  });
  const pause=vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
  render(<Panel/>);
  const resume=await screen.findByText(/继续上局/);
  vi.useFakeTimers();
  try{
    fireEvent.click(resume);
    await act(async()=>{});
    expect(play).not.toHaveBeenCalled();
    act(()=>{vi.advanceTimersByTime(1200);});
    // Blood battle emits the last win one step before it finalizes the result.
    if(result==='three-winners')act(()=>{vi.advanceTimersByTime(1200);});
    expect(screen.getByText('本局结束')).toBeVisible();
    expect(screen.queryByText('听结算')).toBeNull();
    expect(play).toHaveBeenCalledOnce();
    if(result!=='wall-exhausted'){
      expect(heard[0].src).toContain('/mahjong-calls/qwen/');
      act(()=>{heard[0].dispatchEvent(new Event('ended'));});
    }
    const last=heard.at(-1)!;
    expect(last.src).toContain('/local-voices/mahjong-'+result+'.wav');
    click('关闭报牌');
    expect(pause.mock.contexts.at(-1)).toBe(last);
    click('开启报牌');
    act(()=>{vi.advanceTimersByTime(5000);});
    expect(play).toHaveBeenCalledTimes(result==='wall-exhausted'?1:2);
    expect(JSON.parse(localStorage.getItem(key)!).log).toHaveLength(steps+(result==='three-winners'?2:1));
  }finally{vi.useRealTimers();}
});
