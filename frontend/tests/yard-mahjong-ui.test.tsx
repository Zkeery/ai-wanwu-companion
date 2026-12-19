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
function Panel({scope='owner:yard',relay=vi.fn()}){
  const [table,setTable]=useState<YardTable>();
  return <YardMahjong scope={scope} relay={relay} people={[]} visible connected={false} phase={table?'seated':'walking'}
    table={table} publish={setTable}/>;
}
function click(label:string){fireEvent.click(screen.getByRole('button',{name:label}));}
it('persists only an explicit deal, restores the exact hand, isolates homes and refuses stale writes',async()=>{
  setToken('fake');
  const panel=render(<Panel/>);
  expect(localStorage.getItem(key)).toBeNull();
  click('快门（本地陪打）');click('邀请并入座');
  const hand=screen.getByLabelText('我的手牌').textContent;
  await waitFor(()=>expect(localStorage.getItem(key)).toBeTruthy());
  const saved=localStorage.getItem(key)!;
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
it('projects only public server data in seat order and only offers seats for owned participants',async()=>{
  setToken('fake');
  const data=sharedMahjongFixture();data.game!.can_advance=false;
  const g=parseGathering({id:mahjongGroupId,title:'一起住',scene_type:'home',revision:1,me:'owner',is_manager:true,
    mahjong_available:true,closed:false,members:[{id:'owner',name:'甲',manager:true}],
    companions:[1,2,3,4].map(id=>({id,name:'成员'+id,owner_id:id===1?'owner':'other',activity:'observe',x:.5,y:.5})),
    items:[],votes:[],events:[],stories:[],story_enabled:false,goal:null,season:{current_season:null}});
  vi.spyOn(gatherings,'list').mockResolvedValue([{...g,member_count:2}]);
  vi.spyOn(gatherings,'read').mockResolvedValue(g);
  const write=vi.spyOn(gatherings,'command').mockResolvedValue(g);
  vi.spyOn(sharedMahjongApi,'read').mockResolvedValue(data);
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
