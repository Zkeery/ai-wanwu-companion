import {it,expect,vi} from 'vitest';
import {resumeRound,standIns,publicCall,type Seat} from '@/lib/yard-mahjong';
import {HOME_MAHJONG_GAME_TILES as tiles,type TableMove} from '@/lib/living-home-mahjong-game';
import {tableJourney} from '@/lib/garden-table';
import {company} from '@/lib/garden-company';
import {accessible,barriers,entrance} from '@/lib/garden-view';
import {existsSync} from 'node:fs';

const partners:Seat[]=['xiaoq','tao',-1,-2];
const seats:Seat[]=['me','xiaoq','tao',-1];
function round(rules:'sichuan'|'basic',seed=8,watch=false){
  return resumeRound({rules,seed,seats:watch?partners:seats,log:[]},partners);
}
it.each(['sichuan','basic'] as const)('can play, replay and spectate %s through settlement',rules=>{
  for(const watch of [false,true])for(const seed of [1,2,881]){
    const session=round(rules,seed,watch);
    const {game,record}=session;
    expect(game.getSnapshot().status).toBe('playing');
    while(game.getSnapshot().status==='playing' && record.log.length<600){
      const state=game.getSnapshot();
      const me=state.players[0],prompt=game.prompt();
      let move:TableMove|undefined;
      if(!watch && prompt){
        if(prompt.exchange){
          const group=['万','筒','条'].map(s=>me.hand.filter(t=>t.endsWith(s))).find(g=>g.length>=3)!;
          move={exchange:group.slice(0,3).map(t=>tiles.indexOf(t))};
        }else if(prompt.suits)move='条';
        else if(prompt.actions?.includes('win'))move='win';
        else if(prompt.kongs?.length)move={kong:prompt.kongs[0]};
        else if(prompt.discards){
          if(me.missingSuit && me.hand.some(t=>t.endsWith(me.missingSuit!)))
            expect(prompt.discards.every(t=>tiles[t].endsWith(me.missingSuit!))).toBe(true);
          move={discard:prompt.discards[0]};
        }else move=prompt.actions![0];
      }
      const {snapshot:s,event}=session.advance(move);
      if(event?.kind==='draw')expect(publicCall(event)).toBeUndefined();
      if(event && publicCall(event))expect(existsSync('./public/local-voices/mahjong-'+publicCall(event)+'.wav')).toBe(true);
      const count=s.players.reduce((sum,p)=>sum+p.hand.length+p.discards.length+p.melds.reduce((n,m)=>n+m.tiles.length,0),s.wallRemaining);
      expect(count).toBe(rules==='sichuan'?108:136);
      if(record.log.length===12)expect(resumeRound(structuredClone(record),partners).game.getSnapshot()).toEqual(s);
    }
    const final=game.getSnapshot();
    expect(final.phase).toBe('ended');
    expect(final.players.reduce((sum,p)=>sum+(p.score??0),0)).toBe(0);
    expect(resumeRound(JSON.parse(JSON.stringify(record)),partners).game.getSnapshot()).toEqual(final);
  }
});
it('rejects illegal moves, duplicate seats, stale partners, forged replay and hidden information',()=>{
  const session=round('sichuan');
  const before=session.game.getSnapshot();
  for(const move of [{exchange:[1,10,19]},{exchange:[0,0,0,0]},'pass','万',{discard:34}] as TableMove[])
    expect(()=>session.advance(move)).toThrow();
  expect(session.game.getSnapshot()).toBe(before);
  expect(session.record.log).toEqual([]);
  expect(()=>resumeRound({...session.record,seats:['me','tao','tao',-1]},partners)).toThrow();
  expect(()=>resumeRound(session.record,['xiaoq','tao'])).toThrow();
  expect(()=>resumeRound({...session.record,log:['kong']},partners)).toThrow();
  expect(()=>round('basic',8,true).advance('win')).toThrow();
});
it.each([seats,partners].map(ids=>({ids})))('walks from actual positions, sits, rises, and releases everyone',({ids})=>{
  const eye=entrance(),friends=company(vi.fn(),()=>.4);
  const release=vi.spyOn(friends,'leavePond');
  const guest=(id:number)=>({id,design:standIns.find(p=>p.id===id)!.biped!,pos:{x:-.55,z:id===-1?1:2},yaw:1});
  const trip=tableJourney(eye,friends,barriers,guest,ids)!;
  expect(trip).toBeTruthy();
  let frame=trip.update(0,false);
  expect(frame.seated).toBe(false);
  expect(eye).toEqual(entrance());
  for(let i=0;i<600 && !frame.seated;i++){
    frame=trip.update(.03,false);
    expect([eye,...frame.steps,...trip.places.values()].every(p=>accessible(p))).toBe(true);
  }
  expect(frame.seated).toBe(true);
  expect(frame.steps.every(s=>s.frame.seated===1)).toBe(true);
  expect([...trip.places.values()].every(a=>a.sit===1)).toBe(true);
  for(let i=0;i<30;i++)frame=trip.update(.03,true);
  expect(frame.finished).toBe(true);
  expect(frame.steps.every(s=>s.frame.seated===0)).toBe(true);
  trip.release();expect(release).toHaveBeenCalledTimes(2);
  expect(tableJourney(eye,friends,[...barriers,{left:-6,right:6,back:-5,front:4}],guest,ids)).toBeUndefined();
});
