import {createHomeMahjongGame,HOME_MAHJONG_GAME_TILES as tiles,type TableMove,type HomeMahjongGameEvent,type HomeMahjongGameSnapshot} from './living-home-mahjong-game';
import type {Resident} from './garden-residents';
import type {Walker} from './garden-walk';

export type Seat=Walker|number|'me';
export type Rules='sichuan'|'basic';
export type TablePhase='walking'|'seated'|'blocked'|'leaving';
export type YardTable={playedIndex?:number; fast?:boolean; closeUp?:boolean; seats:Seat[]; guests:Resident[]; snapshot:HomeMahjongGameSnapshot; paused:boolean};
export const standIns:Resident[]=[
  {id:-1,name:'快门（本地陪打）',image_path:null,biped:{version:1,form:'camera',body:'#287d80',accent:'#e2a15e',variant:199,material:'satin',pattern:'plain',shape:'natural'}},
  {id:-2,name:'小钟（本地陪打）',image_path:null,biped:{version:1,form:'clock',body:'#a85832',accent:'#ffcf68',variant:38,material:'wood',pattern:'plain',shape:'round'}}
];
type Round={rules:Rules;seats:Seat[];seed:number;log:(TableMove|null)[]};
export function newRound(rules:Rules,seats:Seat[]):Round {
  return {rules,seats,seed:crypto.getRandomValues(new Uint32Array(1))[0],log:[]};
}
// Local only. A seed and validated decisions reproduce state without duplicating
// scoring logic or storing a second mutable copy of the wall and hands.
export function resumeRound(record:Round,available:Seat[]){
  const {rules,seats,seed,log}=record;
  if(!['sichuan','basic'].includes(rules)||!Number.isInteger(seed)||seed<0||seed>0xffffffff||
    !Array.isArray(log)||log.length>600||!Array.isArray(seats)||seats.length!==4||
    new Set(seats).size!==4)throw Error('本机牌局格式无效');
  if(!seats.every((id,i)=>id==='me'?i===0:available.includes(id)))throw Error('原来同桌的伙伴还没到齐，已保留上局');
  let state=seed;
  const game=createHomeMahjongGame({rules,random:()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)});
  game.step({elapsed:0,enabled:true,moving:true,actors:seats.map((_,i)=>({actorId:i+1,seatId:'mahjong-'+i}))});
  const human=seats[0]==='me';
  for(const move of log){
    if(!human && move!==null)throw Error('旁观局不能出牌');
    game.next(move??undefined);
  }
  const guests=standIns.filter(p=>seats.includes(p.id));
  return {human,seats,guests,game,record,advance(move?:TableMove){
    if(!human && move!==undefined)throw Error('旁观局不能出牌');
    const step=game.next(move);
    log.push(move??null);
    return step;
  }};
}
export function publicCall(event:HomeMahjongGameEvent|null){
  if(!event || event.kind==='draw')return;
  if(event.kind==='win')return event.robbedKong?'rob-kong-win':event.afterKong?'kong-draw-win':event.text==='自摸'?'self-draw':'hu';
  if(event.kind!=='discard')return event.kind;
  const i=tiles.indexOf(event.tile??'');
  if(i<0)return;
  return i<27?['wan','tong','tiao'][Math.floor(i/9)]+'-'+(i%9+1):['east','south','west','north','red','green','white'][i-27];
}

// A remote seat without a matching garden model gets a name card, never a
// stand-in. Only the server's public projection may reach the shared view.
export type Relay={
  seats:number[]; labels:Map<number,string>; paused:false;
  broadcast:import('./shared-mahjong').PublicSharedMahjongSnapshot;
};
export type SceneTable=YardTable|Relay;
