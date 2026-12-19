import React from 'react';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {OfflineYard} from '@/components/yard-trial-status';
import GardenCall from '@/components/garden-call';
import {yardCall} from '@/lib/yard-call';

vi.mock('@/lib/yard-call',async original=>({...await original<typeof import('@/lib/yard-call')>(),yardCall:vi.fn()}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.resetAllMocks();vi.restoreAllMocks();});

function show(onLock=vi.fn()){
  render(<GardenCall onLock={onLock} id={1} moment={{place:'pond',done:false,invited:false,rain:false}}
    face={vi.fn()} typeInstead={vi.fn()}/>);
  return screen.getByText('语音通话');
}

it.each(['used','available','disabled'])('checks once and dials directly only if available: %s',async mode=>{
  const fetch=vi.fn(async()=>Response.json({available:mode==='available',used:mode==='used'}));
  vi.stubGlobal('fetch',fetch);
  const start=vi.fn(),finish=vi.fn();
  vi.mocked(yardCall).mockImplementation((_,_moment,_status,_face,ended,wait)=>{
    finish.mockImplementation(()=>ended('已挂断'));
    start.mockImplementation(()=>{wait?.(4938);wait?.(1928);});
    return {start,finish,mute:vi.fn()};
  });
  const lock=vi.fn();
  const dial=show(lock);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByText(/点击即申请开麦/)).toBeTruthy();
  fireEvent.click(dial);fireEvent.click(dial);
  if(mode==='available'){
    const hangup=await screen.findByText('挂断');
    expect(start).toHaveBeenCalledOnce();
    expect(screen.queryByText(/从说完/)).toBeNull();
    fireEvent.click(hangup);
    expect(finish).toHaveBeenCalledOnce();
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(screen.getByText(/4.94、1.93 秒/)).toBeTruthy();
  }else{
    await screen.findByText(mode==='used'?/试跑已使用/:/暂未开放/);
    expect(lock).toHaveBeenLastCalledWith(false);
    expect(yardCall).not.toHaveBeenCalled();
  }
  expect(fetch).toHaveBeenCalledOnce();
  expect(screen.queryByText(/试听|同意并开启/)).toBeNull();
});

it.each(['cancel','hidden'])('does not start after a pending status check: %s',async mode=>{
  let resolve!:(response:Response)=>void;
  vi.stubGlobal('fetch',()=>new Promise<Response>(r=>{resolve=r;}));
  fireEvent.click(show());
  if(mode==='cancel')fireEvent.click(screen.getByText('取消'));
  else vi.spyOn(document,'hidden','get').mockReturnValue(true);
  await act(async()=>resolve(Response.json({available:true})));
  expect(yardCall).not.toHaveBeenCalled();
  expect(screen.getByText(mode==='cancel'?'语音通话':/已变化/)).toBeTruthy();
});

const groupScene={place:'yard',done:false,invited:false,rain:false} as const;
const groupView=(key?:string,cue=0)=><GardenCall id="tao" moment={groupScene} face={vi.fn()} typeInstead={vi.fn()}
  party={key?{key,people:[{id:'tao',name:'陶陶'},{id:7,name:'小方'}],
    moment:{...groupScene,activity:'tea',stage:'active',cue}}:undefined}/>;

it('only dials the selected group manually, follows activity cues and hangs up on exit',async()=>{
  const fetch=vi.fn(async()=>Response.json({available:true}));
  vi.stubGlobal('fetch',fetch);
  const start=vi.fn(),finish=vi.fn(),mute=vi.fn();
  vi.mocked(yardCall).mockImplementation((_,_moment,_status,_face,ended)=>{
    finish.mockImplementation(()=>ended('已挂断'));
    return {start,finish,mute};
  });
  const view=render(groupView('tea/1'));
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('一起语音'));
  await screen.findByText('挂断');
  expect(fetch).toHaveBeenCalledWith('/api/v1/characters/tao/yard-group-call/cast',expect.anything());
  expect(start).toHaveBeenCalledOnce();
  const args=vi.mocked(yardCall).mock.calls[0];
  expect(args[7]?.members).toEqual(['tao',7]);
  view.rerender(groupView('tea/1',2));
  expect(typeof args[1]==='function' && args[1]()).toMatchObject({activity:'tea',cue:2});
  act(()=>args[7]!.onSpeaker(7));
  expect(screen.getByText(/小方 正在说话/)).toBeTruthy();
  fireEvent.click(screen.getByText('静音'));
  expect(mute).toHaveBeenCalledWith(true);
  expect(finish).not.toHaveBeenCalled();
  view.rerender(groupView());
  expect(finish).toHaveBeenCalledOnce();
  expect(screen.queryByText('挂断')).toBeNull();
});

it('does not open the microphone if the activity changes before preflight completes',async()=>{
  let resolve!:(response:Response)=>void;
  vi.stubGlobal('fetch',()=>new Promise<Response>(r=>{resolve=r;}));
  const view=render(groupView('tea/1'));
  fireEvent.click(screen.getByText('一起语音'));
  view.rerender(groupView('tea/2'));
  await act(async()=>resolve(Response.json({available:true})));
  expect(yardCall).not.toHaveBeenCalled();
});

it('shows the roster on demand without dialing and clears it for the next outing',async()=>{
  const fetch=vi.fn(async()=>Response.json({voices:[
    {id:'tao',voice:'Cherry',style:'明快亲切'},{id:7,voice:'Serena',style:'温柔细腻'}]}));
  vi.stubGlobal('fetch',fetch);
  const view=render(groupView('tea/1'));
  expect(screen.getByText(/3.62 元/)).toBeTruthy();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('查看音色'));
  await screen.findByText(/陶陶 · Cherry.*小方 · Serena/);
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/characters/tao/yard-group-call/cast/voices',
    expect.objectContaining({method:'POST',body:'{"members":["tao",7]}'}));
  expect(yardCall).not.toHaveBeenCalled();
  view.rerender(groupView('tea/2'));
  expect(screen.queryByText(/陶陶 · Cherry/)).toBeNull();
});

it('shows the actual cast from the connected session, not a client prediction',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:true})));
  vi.mocked(yardCall).mockImplementation((...args)=>({
    start:async()=>args[8]?.([{id:'tao',voice:'Cherry',style:'明快亲切'},{id:7,voice:'Kai',style:'舒缓醇厚'}]),
    finish:vi.fn(),mute:vi.fn()
  }));
  render(groupView('tea/1'));
  fireEvent.click(screen.getByText('一起语音'));
  await screen.findByText(/陶陶 · Cherry.*小方 · Kai/);
});

it('offers text before dialing in a confirmed offline yard',()=>{
  const text=vi.fn(), fetch=vi.fn();
  vi.stubGlobal('fetch',fetch);
  render(<OfflineYard.Provider value><GardenCall id={1} moment={{place:'pond',done:false,invited:false,rain:false}}
    face={vi.fn()} typeInstead={text}/></OfflineYard.Provider>);
  expect(screen.queryByRole('button',{name:'语音通话'})).toBeNull();
  fireEvent.click(screen.getByText('改用文字'));
  expect(text).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  expect(yardCall).not.toHaveBeenCalled();
});

it('releases scene controls after an unsuccessful microphone start', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({available:true})));
  const lock = vi.fn();
  vi.mocked(yardCall).mockImplementation((_,_moment,_status,_face,ended) => ({
    start: async () => ended('未能接通，请检查麦克风权限和试跑额度。'),
    mute:vi.fn(), finish:vi.fn(),
  }));
  fireEvent.click(show(lock));
  await screen.findByText(/未能接通/);
  expect(lock).toHaveBeenLastCalledWith(false);
  expect(screen.getByText('改用文字')).toBeEnabled();
});

it('keeps the table compact and removes both the selector and stale group title when the trial is used',async()=>{
  const fetch=vi.fn(async()=>Response.json({available:false,used:true}));
  vi.stubGlobal('fetch',fetch);
  const menu=vi.fn();
  const view=(open:boolean)=>React.cloneElement(groupView('mahjong/1'),{
    tableMenu:{open,change:menu},target:<select aria-label="选择通话伙伴"><option>陶陶</option></select>,
  });
  const page=render(view(false));
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByText('通话选项'));
  expect(menu).toHaveBeenCalledWith(true);
  expect(fetch).not.toHaveBeenCalled();
  page.rerender(view(true));
  expect(screen.getByText('和陶陶、小方一起聊')).toBeVisible();
  expect(screen.getByRole('combobox').closest('label')).toHaveTextContent('单聊对象');
  fireEvent.click(screen.getByText('一起语音'));
  await screen.findByText(/试跑已使用/);
  expect(screen.queryByText(/一起语音|小方/)).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(yardCall).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('收起'));
  expect(menu).toHaveBeenLastCalledWith(false);
});
