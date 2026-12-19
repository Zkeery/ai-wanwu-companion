import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { accessible, distance, entrance, friendPoint, moveViewer, trail, walkTrail } from '@/lib/garden-view';
import { areaAt, roomIds, rooms, walls, furniture, porch, type Room } from '@/lib/garden-floor';
import type { startGarden } from '@/lib/garden-first-person';
import GardenHome from '@/components/garden-home';
import LivingScene from '@/components/living-scene';
import type { LivingSpace } from '@/lib/contracts';
import { advanceCall, advanceWalk, destinations, newWalk, planCall, pose, walkers } from '@/lib/garden-walk';
import { api } from '@/lib/api';
import { clearToken, setToken } from '@/lib/auth';

vi.mock('@/components/season-settings', () => ({ default: () => null }));
vi.mock('@/components/space-decorations', () => ({ default: () => null }));
vi.mock('@/components/life-journal', () => ({ default: () => null }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); clearToken(); });
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));

it('keeps both views clear and both walkers moving across a long seeded stroll', () => {
  const pair = newWalk();
  let seed = 29;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const visited = { xiaoq: new Set<number>(), tao: new Set<number>() };
  const frames = new Set<number>();
  let clearance = Infinity, idle = 0, longest = 0;
  for (let i = 0; i < 10000; i++) {
    advanceWalk(pair, .05, null, random);
    for (const id of walkers) {
      visited[id].add(pair[id].at);
      frames.add(pose(pair[id]).frame);
    }
    idle = walkers.every(id => pair[id].at === pair[id].to) ? idle + 1 : 0;
    longest = Math.max(longest, idle);
    for (const overview of [false, true]) {
      const a = pose(pair.xiaoq, overview), b = pose(pair.tao, overview);
      clearance = Math.min(clearance, Math.hypot(a.x - b.x, a.y - b.y) / (a.size + b.size));
    }
  }
  expect(clearance).toBeGreaterThan(.35);
  expect(longest).toBeLessThan(100);
  expect(frames.size).toBe(9);
  for (const id of walkers) expect(visited[id].size).toBeGreaterThanOrEqual(6);
});

it('holds one walker in place mid-step while the other continues, then releases it', () => {
  const pair = newWalk();
  for (let i = 0; i < 16; i++) advanceWalk(pair, .05, null, () => .1);
  const start = structuredClone(pair);
  for (let i = 0; i < 30; i++) advanceWalk(pair, .05, 'xiaoq', () => .1);
  expect(pair.xiaoq).toEqual(start.xiaoq);
  expect(pair.tao.progress).toBeGreaterThan(0);
  advanceWalk(pair, .05, null);
  expect(pair.xiaoq.progress).toBeGreaterThan(start.xiaoq.progress);
});

it('reaches every destination from reserved legs, including a passing maneuver at the gate', () => {
  const pair = newWalk();
  let yielded = false;
  for (const place of destinations) {
    for (const id of walkers) {
      for (let i = 0; i < 14; i++) advanceWalk(pair, .05, null, () => .32);
      const before = structuredClone(pair);
      const route = planCall(pair, id, place);
      expect(pair).toEqual(before);
      if (!route) throw Error('Missing route to ' + place.name);
      yielded ||= route.some(leg => leg.id !== id);
      let arrived = false, minDistance = Infinity, largestStep = 0;
      for (let i = 0; i < 800 && !arrived; i++) {
        const a = pose(pair[id]);
        arrived = advanceCall(pair, route, .05);
        const b = pose(pair[id]), c = pose(pair[id === 'xiaoq' ? 'tao' : 'xiaoq']);
        largestStep = Math.max(largestStep, Math.hypot(a.x - b.x, a.y - b.y));
        minDistance = Math.min(minDistance, Math.hypot(c.x - b.x, c.y - b.y) / (c.size + b.size));
      }
      expect(arrived).toBe(true);
      expect(pair[id].at).toBe(place.at);
      expect(minDistance).toBeGreaterThan(.35);
      expect(largestStep).toBeLessThan(16);
    }
  }
  expect(yielded).toBe(true);
});

it('moves relative to the first-person view, respects walls, water and people', () => {
  const eye=entrance();
  for(let i=0;i<120;i++) moveViewer(eye,0,1,.05,[]);
  expect(eye.z).toBeLessThan(-4);
  expect(accessible(eye)).toBe(true);
  const poolEdge={...entrance(),z:0,yaw:-Math.PI/2};
  for(let i=0;i<80;i++) moveViewer(poolEdge,0,1,.05,[]);
  expect(poolEdge.x).toBeLessThan(-1.8);
  expect(poolEdge.x).toBeGreaterThan(-2.1);
  const start=entrance(), friend={x:-.5,z:2};
  start.yaw=0;
  for(let i=0;i<40;i++) moveViewer(start,0,1,.05,[friend]);
  expect(distance(start,friend)).toBeGreaterThanOrEqual(.88);
  expect(distance(start,friend)).toBeLessThan(1.01);
  moveViewer(start,0,-1,1,[friend]);
  expect(distance(start,friend)).toBeLessThan(1.16);
});

it('starts in the yard and can return from the desk or location reference without an avatar', () => {
  render(<GardenHome />);
  expect(button('院子')).toHaveAttribute('aria-pressed','true');
  click('平面图');
  click('进院子');
  click('去窗边');
  expect(screen.queryByText('书桌活动')).toBeNull();
  click('回到院子');
  click('小缺');
  expect(screen.getByText(/我正想去池边/)).toBeVisible();
  click('好啊');
  expect(screen.getByText(/安静一会儿/)).toBeVisible();
  click('回头见');
  expect(screen.queryByText('预设对话')).toBeNull();
  click('陶陶');
  click('我也想知道');
  click('收起小院');
  click('去午后小院');
  expect(screen.queryByText('预设对话')).toBeNull();
});

it('links to the existing shared activity without initiating a second session', async () => {
  setToken('owner');
  const check = vi.spyOn(api.living, 'deskPair').mockResolvedValue({ lamp: 8, cup: 2, version: 'v1' });
  const base = { opening_line: '', image_path: null, status: 'ready' as const, created_at: '', persona: '' };
  const space: LivingSpace = { id: 'garden', scene_type: 'home', mode: 'shared', companion_id: '8',
    revision: 1, observed_at: 100, can_undo: false, items: [] };
  render(<LivingScene space={space} onChange={vi.fn()} companions={[
    { ...base, id: 8, name: '灯' }, { ...base, id: 2, name: '杯' },
  ]} />);
  click('窗边');
  const notebook = await screen.findByRole('button', { name: '书桌活动' });
  fireEvent.click(notebook);
  expect(screen.getByRole('region', { name: '书桌角' })).toHaveFocus();
  expect(button('听它们聊两句')).toBeVisible();
  expect(button('一起收拾')).toBeVisible();
  click('↑ 回到窗边');
  expect(notebook).toHaveFocus();
  expect(check).toHaveBeenCalledTimes(1);
  click('回到院子');
  click('布置小院');
  expect(screen.queryByText('书桌活动')).toBeNull();
});

it('keeps conversation local and removes animal-care and command actions', async () => {
  const request=vi.fn(),write=vi.spyOn(Storage.prototype,'setItem');
  vi.stubGlobal('fetch',request);
  render(<GardenHome />);
  expect(await screen.findByText(/静态院景/)).toBeVisible();
  for(const name of ['小缺','陶陶','咖啡杯']) {
    click(name);
    expect(screen.queryByText(/摸摸头|浇点水|暖暖手|招呼它|让它去玩/)).toBeNull();
    expect(screen.getByText('预设对话')).toBeVisible();
    fireEvent.keyDown(button('回头见'), {key:'Escape'});
    expect(screen.queryByText('预设对话')).toBeNull();
  }
  click('和咖啡杯打招呼');
  click('今天有点累');
  expect(screen.getByText(/树叶/)).toBeVisible();
  expect(request).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it('offers a nearby greeting without forcing a conversation and supports sitting alone or together', async () => {
  const dispose=vi.fn();
  let greet: (id:'xiaoq')=>void = () => {};
  let phase:(stage:'seated'|'waiting'|'blocked')=>void=()=>{};
  vi.stubGlobal('WebGL2RenderingContext', class {});
  vi.doMock('@/lib/garden-first-person',()=>({
    startGarden: (_:unknown,read:unknown,events:{ready:()=>void; nearby:typeof greet;pond:typeof phase})=>{
      phase=events.pond;
      greet=events.nearby;
      events.ready();
      return {dispose,stop:vi.fn()};
    }
  }));
  try {
    render(<GardenHome />);
    fireEvent.click(await screen.findByRole('button',{name:'去池边坐坐'}));
    expect(screen.getByText(/一起往池边走/)).toBeVisible();
    expect(screen.queryByRole('button',{name:'起身'})).toBeNull();
    click('暂停去池边');
    expect(screen.getByText(/已停下/)).toBeVisible();
    click('继续去池边');
    act(()=>phase('waiting'));
    expect(screen.getByText(/等伙伴们到齐/)).toBeVisible();
    act(()=>phase('seated'));
    expect(screen.getByText(/坐在池边/)).toBeVisible();
    expect(screen.queryByText('预设对话')).toBeNull();
    click('起身');
    act(()=>greet('xiaoq'));
    expect(button('去窗边')).toBeVisible();
    click('小缺 · 要去池边走走吗？');
    click('一起去池边');
    expect(button('取消同行')).toBeVisible();
    act(()=>phase('seated'));
    expect(screen.getByText(/我们就在这儿/)).toBeVisible();
    click('起身');
    click('收起小院');
    expect(dispose).toHaveBeenCalledTimes(1);
  } finally {
    vi.doUnmock('@/lib/garden-first-person');
  }
});

it('opens the selected identity in place, preserves the room and drops stale residents',async()=>{
  type Engine = Parameters<typeof startGarden>;
  let events!:Engine[2], read!:Engine[1];
  const stop=vi.fn(),dispose=vi.fn();
  const lamp={id:6,name:'星星',image_path:null,opening_line:'',persona:'',created_at:'',status:'ready' as const};
  const cup={...lamp,id:9};
  vi.stubGlobal('WebGL2RenderingContext',class {});
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  vi.doMock('@/components/companion',()=>({default:({id,inGarden}:{id:number;inGarden:boolean})=>
    <div>{inGarden?'在小院聊天':'详情'} #{id}</div>}));
  vi.doMock('@/lib/garden-first-person',()=>({
    startGarden:(_:unknown,config:Engine[1],hooks:Engine[2])=>{
      read=config;events=hooks;hooks.ready();return {stop,dispose};
    },
  }));
  try {
    const view=render(<GardenHome residents={[lamp,cup]}/>);
    await screen.findByRole('button',{name:'从正门进屋'});
    expect(read().residents?.map(p=>p.id)).toEqual([6,9]);
    act(()=>events.area('kitchen'));
    act(()=>events.chat(99));
    expect(screen.queryByRole('dialog')).toBeNull();
    act(()=>events.chat(9));
    expect(await screen.findByText('在小院聊天 #9')).toBeVisible();
    expect(read().visible).toBe(false);
    click('关闭');
    expect(read().visible).toBe(true);
    expect(button('当前在厨房')).toBeVisible();
    expect(dispose).not.toHaveBeenCalled();
    click('星星 #6');
    expect(await screen.findByText('在小院聊天 #6')).toBeVisible();
    view.rerender(<GardenHome residents={[cup]}/>);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(read().residents?.map(p=>p.id)).toEqual([9]);
    act(()=>events.chat(6));
    expect(screen.queryByRole('dialog')).toBeNull();
    view.unmount();
    expect(dispose).toHaveBeenCalledOnce();
  } finally {
    vi.doUnmock('@/lib/garden-first-person');
    vi.doUnmock('@/components/companion');
  }
});

it('honors reduced motion and allows retry after a missing plate', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<GardenHome compact />);
  click('去午后小院');
  click('继续走动');
  expect(button('暂停走动')).toBeVisible();
  click('平面图');
  fireEvent.error(screen.getByAltText(/暖灯下/));
  expect(screen.getByRole('alert')).toBeVisible();
  click('重新加载');
  expect(screen.getByAltText(/暖灯下/)).toBeVisible();
});

it('opens eligible shared and private homes with a single garden editor', () => {
  const base: LivingSpace = { id: 'garden', scene_type: 'home', mode: 'shared', companion_id: '1',
    revision: 1, observed_at: 100, can_undo: false, items: [] };
  const onChange = vi.fn();
  const scene = (fields: Partial<LivingSpace>, readOnly = false) =>
    <LivingScene space={{ ...base, ...fields }} readOnly={readOnly} onChange={onChange} />;
  const { rerender } = render(scene({}));
  expect(button('房屋总览')).toBeVisible();
  expect(button('布置小院')).toBeVisible();
  expect(screen.queryByRole('button',{name:'布置场景'})).toBeNull();
  rerender(scene({}, true));
  expect(screen.queryByLabelText('午后小院')).toBeNull();
  rerender(scene({ scene_type: 'forest' }));
  expect(screen.queryByLabelText('午后小院')).toBeNull();
  rerender(scene({ mode: 'private', resident_here: false }));
  expect(screen.queryByText('去午后小院')).toBeNull();
  rerender(scene({ mode: 'private', resident_here: true }));
  expect(screen.queryByText('去午后小院')).toBeNull();
  expect(screen.getAllByLabelText('午后小院')).toHaveLength(1);
  expect(button('布置小院')).toBeVisible();
  expect(screen.queryByRole('group',{name:'场景'})).toBeNull();
  click('陶陶');
  expect(button('我也想知道')).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
});

it('walks straight in and back, and slides along real walls instead of crossing furniture',()=>{
  const eye=entrance();
  const pair=newWalk();
  const people=walkers.map(id=>friendPoint(pair,id));
  for(let i=0;i<110;i++) moveViewer(eye,0,1,.05,people);
  expect(areaAt(eye)).toBe('lounge');
  for(let i=0;i<110;i++) moveViewer(eye,0,-1,.05,people);
  expect(areaAt(eye)).toBe('yard');
  expect(eye.z).toBeCloseTo(4.55);
  for(const [x,z] of [...walls,...Object.values(furniture)]) expect(accessible({x,z})).toBe(false);
  expect(trail(eye,{x:-4.19,z:-8.2})).toEqual([]);
  const other={...entrance(),x:2};
  for(let i=0;i<140;i++) moveViewer(other,0,1,.05,[]);
  expect(areaAt(other)).toBe('yard');
});

it('finds walkable routes between every pair of rooms and the yard for both people and guests',()=>{
  const pair=newWalk();
  const routes=[
    [entrance(),porch,...roomIds.map(id=>rooms[id].seat)],
    [...walkers.map(id=>friendPoint(pair,id)),...roomIds.map(id=>rooms[id].friend)],
  ];
  for(const points of routes) for(const start of points) for(const goal of points) {
    const eye={...start};
    const path=trail(eye,goal);
    expect(path.length,JSON.stringify({start,goal})).toBeGreaterThan(0);
    let blocked=false;
    while(path.length) {
      walkTrail(eye,path,.037);
      if(!accessible(eye)) blocked=true;
    }
    expect(blocked,JSON.stringify({start,goal})).toBe(false);
    expect(distance(eye,goal)).toBeLessThan(.001);
  }
});

it('lets both friends contribute on arrival, keeps progress by room and supports solo play',async()=>{
  let events!:Parameters<typeof startGarden>[2];
  const invite=vi.fn(()=>true);
  const go=vi.fn();
  vi.stubGlobal('WebGL2RenderingContext',class {});
  vi.doMock('@/lib/garden-first-person',()=>({
    startGarden:(_:unknown,read:unknown,hooks:typeof events)=>{
      events=hooks;hooks.ready();
      return {go,invite,stop:vi.fn(),dispose:vi.fn()};
    },
  }));
  try {
    render(<GardenHome/>);
    fireEvent.click(await screen.findByRole('button',{name:'从正门进屋'}));
    expect(go).toHaveBeenCalledWith('lounge');
    act(()=>events.walking('lounge'));
    const stop=button('停下 · 正去客厅');
    fireEvent.pointerDown(stop);
    act(()=>events.walking(null));
    expect(stop).not.toBeInTheDocument();
    expect(go).toHaveBeenCalledTimes(1);
    const enter=(id:Room)=>act(()=>events.area(id));
    for(const id of roomIds) {
      enter(id);
      const xiao=id==='lounge'||id==='bath';
      click(xiao?'和小缺一起':'和陶陶一起');
      expect(invite).toHaveBeenCalledWith(xiao?'xiaoq':'tao',id);
      click(rooms[id].mine);
      expect(screen.queryByText(rooms[id].finish)).toBeNull();
      act(()=>events.arrived(id,xiao?'xiaoq':'tao'));
      expect(screen.getByText(rooms[id].finish)).toBeVisible();
    }
    enter('lounge');
    click('再来一次');
    click('自己做完');
    expect(button('再来一次')).toBeVisible();
    click('走回院子');
    expect(go).toHaveBeenCalledWith('yard');
    expect(invite).toHaveBeenLastCalledWith('xiaoq',null);
  } finally {vi.doUnmock('@/lib/garden-first-person');}
});

it('greets a friend indoors without triggering a task, and releases an invitation on crossing a door',async()=>{
  let events!:Parameters<typeof startGarden>[2];
  const invite=vi.fn(()=>true);
  vi.stubGlobal('WebGL2RenderingContext',class {});
  vi.doMock('@/lib/garden-first-person',()=>({
    startGarden:(_:unknown,read:unknown,hooks:typeof events)=>{
      events=hooks;hooks.ready();
      return {go:vi.fn(),invite,stop:vi.fn(),dispose:vi.fn()};
    },
  }));
  try {
    render(<GardenHome/>);
    await screen.findByRole('button',{name:'从正门进屋'});
    act(()=>events.area('bedroom'));
    act(()=>events.select('tao'));
    expect(screen.getByText(/我也在卧室/)).toBeVisible();
    expect(screen.queryByRole('button',{name:'一起去池边'})).toBeNull();
    expect(invite).not.toHaveBeenCalled();
    click('回头见');
    click('和陶陶一起');
    click('铺好被子');
    act(()=>events.area('bath'));
    expect(invite).toHaveBeenLastCalledWith('tao',null);
    act(()=>events.arrived('bedroom','tao'));
    act(()=>events.area('bedroom'));
    expect(screen.getByText('你的部分做好了。要和谁一起完成？')).toBeVisible();
    expect(screen.queryByText(rooms.bedroom.finish)).toBeNull();
  } finally {vi.doUnmock('@/lib/garden-first-person');}
});

it('can manually walk a loop through all four doors, then step outside',()=>{
  const eye=entrance();
  function leg(side:number,forward:number,steps:number) {
    for(let i=0;i<steps;i++) moveViewer(eye,side,forward,.1/2.35,[]);
    return areaAt(eye);
  }
  expect(leg(0,1,128)).toBe('lounge');
  expect(leg(1,0,47)).toBe('kitchen');
  expect(leg(0,1,50)).toBe('bath');
  expect(leg(-1,0,47)).toBe('bedroom');
  expect(leg(0,-1,50)).toBe('lounge');
  expect(leg(0,-1,128)).toBe('yard');
  expect(distance(eye,entrance())).toBeLessThan(.001);
});

it('accepts only the seated guest, keeps the pond visible and checks voice permission before capture',async()=>{
  type Engine=Parameters<typeof startGarden>;
  let hooks!:Engine[2],read!:Engine[1];
  const capture=vi.fn();
  const net=vi.fn().mockResolvedValue(Response.json({available:false}));
  vi.stubGlobal('fetch',net);
  vi.stubGlobal('WebGL2RenderingContext',class {});
  const original=Object.getOwnPropertyDescriptor(navigator,'mediaDevices');
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:capture}});
  vi.doMock('@/lib/garden-first-person',()=>({
    startGarden:(_:unknown,get:Engine[1],events:Engine[2])=>{
      hooks=events;read=get;events.ready();return {dispose:vi.fn(),stop:vi.fn()};
    },
  }));
  vi.doMock('@/components/companion',()=>({default:()=> <div>留在原地聊天</div>}));
  const {readBiped}=await import('@/lib/biped-design');
  const {default:examples}=await import('@/app/local-biped/examples.json');
  const p={id:77,name:'小瓶',image_path:null,biped:readBiped(examples[0].design),status:'ready' as const,created_at:'',persona:'',opening_line:''};
  try{
    render(<GardenHome residents={[p,{...p,id:88}]} />);
    fireEvent.click(await screen.findByRole('button',{name:'去池边坐坐'}));
    act(()=>hooks.chat(77));
    expect(screen.queryByText('收起对话')).toBeNull();
    act(()=>hooks.pond('seated',77));
    act(()=>hooks.chat(88));
    expect(screen.queryByText('收起对话')).toBeNull();
    click('安静看鱼');
    expect(button('可以说话了')).toBeVisible();
    expect(net).not.toHaveBeenCalled();
    click('语音通话');
    await screen.findByText(/付费试跑暂未开放/);
    expect(capture).not.toHaveBeenCalled();
    expect(net).toHaveBeenCalledTimes(1);
    click('改用文字');
    expect(button('收起对话')).toBeVisible();
    expect(read().visible && read().sitting).toBe(true);
    click('收起对话');
    expect(read().sitting).toBe(true);
    act(()=>hooks.chat(77));
    expect(button('收起对话')).toBeVisible();
    click('起身');
    expect(read().sitting).toBe(false);
    expect(screen.queryByText('收起对话')).toBeNull();
  }finally{
    if(original)Object.defineProperty(navigator,'mediaDevices',original);
    else Reflect.deleteProperty(navigator,'mediaDevices');
    vi.doUnmock('@/lib/garden-first-person');vi.doUnmock('@/components/companion');
  }
});

it('keeps the same call and fresh location through four rooms, sitting and standing, then stops on departure',async()=>{
  type Engine=Parameters<typeof startGarden>;
  let events!:Engine[2],read!:Engine[1];
  vi.stubGlobal('WebGL2RenderingContext',class {});
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({available:true})));
  const finish=vi.fn(),start=vi.fn();
  const dial=vi.spyOn(await import('@/lib/yard-call'),'yardCall').mockReturnValue({start,finish,mute:vi.fn()});
  vi.doMock('@/lib/garden-first-person',()=>({startGarden:(_:unknown,get:Engine[1],hooks:Engine[2])=>{
    events=hooks;read=get;hooks.ready();return {dispose:vi.fn(),stop:vi.fn(),go:vi.fn()};
  }}));
  const {readBiped}=await import('@/lib/biped-design');
  const {default:examples}=await import('@/app/local-biped/examples.json');
  const p={id:77,name:'小瓶',image_path:null,biped:readBiped(examples[0].design),status:'ready' as const,created_at:'',persona:'',opening_line:''};
  const other={...p,id:88,name:'水杯'};
  try{
    const ui=render(<GardenHome residents={[p,other]}/>);
    fireEvent.change(await screen.findByLabelText('选择通话伙伴'),{target:{value:'88'}});
    click('语音通话');
    await screen.findByText('挂断');
    const args=dial.mock.calls[0];
    const location=args[1];
    if(typeof location!=='function')throw Error('missing live location');
    expect(args[0]).toBe(88);
    act(()=>args[6]?.('listening'));
    expect(read().speech?.id).toBe(88);
    expect(location().place).toBe('yard');
    for(const area of [...roomIds,'yard'] as const){
      act(()=>events.area(area));
      expect(location().place).toBe(area);
      expect(button('挂断')).toBeVisible();
      expect(read().talking).toBeNull();
      expect(read().visible).toBe(true);
    }
    click('去池边坐坐');
    act(()=>events.pond('seated',88));
    expect(location().place).toBe('pond');
    click('起身');
    expect(location().place).toBe('yard');
    expect(start).toHaveBeenCalledOnce();
    expect(finish).not.toHaveBeenCalled();
    ui.rerender(<GardenHome residents={[p]}/>);
    expect(finish).toHaveBeenCalledOnce();
    expect(dial).toHaveBeenCalledOnce();
  }finally{
    vi.doUnmock('@/lib/garden-first-person');
  }
});

it.each(['xiaoq','tao','coffee'] as const)('keeps the fixed friend %s on the line without borrowing a resident',async id=>{
  type Engine=Parameters<typeof startGarden>;
  let read!:Engine[1];
  vi.stubGlobal('WebGL2RenderingContext',class {});
  const net=vi.fn<typeof fetch>().mockResolvedValue(Response.json({available:true}));
  vi.stubGlobal('fetch',net);
  const finish=vi.fn(),start=vi.fn();
  const dial=vi.spyOn(await import('@/lib/yard-call'),'yardCall').mockReturnValue({start,finish,mute:vi.fn()});
  vi.doMock('@/lib/garden-first-person',()=>({startGarden:(_:unknown,get:Engine[1],hooks:Engine[2])=>{
    read=get;hooks.ready();return {dispose:vi.fn(),stop:vi.fn(),go:vi.fn()};
  }}));
  try{
    render(<GardenHome/>);
    await screen.findByLabelText('选择通话伙伴');
    if(id==='coffee')click('去窗边');
    else fireEvent.change(screen.getByLabelText('选择通话伙伴'),{target:{value:id}});
    click('语音通话');
    await screen.findByText('挂断');
    const args=dial.mock.calls[0];
    expect(args[0]).toBe(id);
    expect(String(net.mock.calls[0]?.[0])).toContain('/characters/'+id+'/yard-call');
    act(()=>{args[6]?.('speaking');args[3](.5,.7);});
    expect(read().speech).toMatchObject({id,open:.5,width:.7});
    if(id==='tao'){
      const moment=args[1];
      if(typeof moment!=='function')throw Error();
      click('一起整理书桌');
      expect(moment()).toMatchObject({focus:'desk',desk:0});
      click('散纸');click('文件夹');
      expect(moment().desk).toBe(1);
      click('回到院子');
      expect(moment().desk).toBeUndefined();
      click('继续整理书桌');click('书');click('桌角');
      expect(moment().desk).toBe(2);
      expect(net).toHaveBeenCalledOnce();
      click('回到院子');
    }
    if(id==='coffee')click('回到院子');
    else click('去窗边');
    expect(screen.queryByLabelText('选择通话伙伴')).toBeNull();
    expect(start).toHaveBeenCalledOnce();
    expect(finish).not.toHaveBeenCalled();
    click('回到预设对话');
    expect(finish).toHaveBeenCalledOnce();
    expect(await screen.findByText('预设对话')).toBeVisible();
  }finally{vi.doUnmock('@/lib/garden-first-person');}
});

it.each([true,false])('keeps one mocked call across mahjong, excludes hidden hands and table moves (playing=%s)',async human=>{
  type Engine=Parameters<typeof startGarden>;
  let read!:Engine[1],events!:Engine[2];
  vi.stubGlobal('WebGL2RenderingContext',class {});
  const net=vi.fn<typeof fetch>().mockResolvedValue(Response.json({available:true}));
  vi.stubGlobal('fetch',net);
  const finish=vi.fn(),start=vi.fn();
  const dial=vi.spyOn(await import('@/lib/yard-call'),'yardCall').mockReturnValue({start,finish,mute:vi.fn()});
  vi.doMock('@/lib/garden-first-person',()=>({startGarden:(_:unknown,get:Engine[1],hooks:Engine[2])=>{
    read=get;events=hooks;hooks.ready();return {dispose:vi.fn(),stop:vi.fn()};
  }}));
  try{
    render(<GardenHome/>);
    await screen.findByLabelText('选择通话伙伴');
    click('语音通话');await screen.findByText('挂断');
    const args=dial.mock.calls[0],moment=args[1];
    if(typeof moment!=='function')throw Error();
    act(()=>args[6]?.('speaking'));
    click('打麻将');
    if(!human)click('我旁观');
    click('快门（本地陪打）');
    if(!human)click('小钟（本地陪打）');
    click(human?'邀请并入座':'邀请并旁观');
    expect(moment().mahjong).toBe('walking');
    expect(read().table?.seats).toHaveLength(4);
    expect(screen.queryByLabelText('我的手牌')).toBeNull();
    act(()=>events.table?.('seated'));
    expect(moment().mahjong).toBe(human?'playing':'watching');
    expect(JSON.stringify(moment())).not.toMatch(/hand|seed|seats|score|tile|一万|快门/);
    expect(!!screen.queryByLabelText('我的手牌')).toBe(human);
    expect(screen.getByText('通话中，暂停报牌')).toBeDisabled();
    click('暂停牌局');expect(read().table?.paused).toBe(true);
    click('继续牌局');click('离桌');
    expect(moment().mahjong).toBeUndefined();
    expect(read().table).toBeUndefined();
    expect(screen.getByText('挂断')).toBeVisible();
    expect(dial).toHaveBeenCalledTimes(1);expect(finish).not.toHaveBeenCalled();
    expect(net).toHaveBeenCalledTimes(1);
  }finally{vi.doUnmock('@/lib/garden-first-person');}
});
