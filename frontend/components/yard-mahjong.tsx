'use client';
import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {AUTH_CHANGED,getToken} from '@/lib/auth';
import {useMahjongVoices} from './use-mahjong-voices';
import {mahjongVoice,settlementCue,type TableLine,type Cue} from '@/lib/mahjong-voice';
import {HOME_MAHJONG_GAME_TILES as tiles,type TableMove} from '@/lib/living-home-mahjong-game';
import {newRound,publicCall,resumeRound,standIns,type Rules,type Seat,type TablePhase,type YardTable,type Relay} from '@/lib/yard-mahjong';
import type {Resident} from '@/lib/garden-residents';
import MahjongTile from './mahjong-tile';
import SharedYardTable from './shared-yard-table';
import styles from './yard-mahjong.module.css';

type Props={
  announce?:(line?:TableLine)=>void;initial?:Seat[]; resultSlot?:HTMLElement|null;
  relay?:(state?:Relay)=>void; people:Resident[]; scope?:string; visible:boolean; connected:boolean;
  phase:TablePhase; table?:YardTable; publish:(table?:YardTable)=>void;
};
const captions={exchange:'换三张',dingque:'定缺',draw:'摸牌',hold:'理牌',discard:'出牌',claim:'应牌',win:'胡牌',ended:'本局结束'};
const actions={pass:'过',win:'胡',chow:'吃',pung:'碰',kong:'杠'};
const names={xiaoq:'小缺',tao:'陶陶',me:'我'};
const stops={walking:'一起走到桌边，等大家坐好再发牌。',blocked:'空地或通道不足，或有伙伴离开了。请返回院子，检查布置和伙伴后再试。',seated:'已入座',leaving:'起身中'};
export default function YardMahjong({announce,initial,resultSlot,relay,people,scope,visible,connected,phase,table,publish}:Props){
  const key=scope?'yard-mahjong-v1:'+scope:undefined;
  const options:Seat[]=['xiaoq','tao',...people.map(p=>p.id),...standIns.map(p=>p.id)];
  const name=(id:Seat)=>typeof id==='number'?[...people,...standIns].find(p=>p.id===id)?.name??'伙伴已离开':names[id];
  const [chosen,choose]=useState<Seat[]>(()=>[...new Set([...(initial??[]),...options])].filter(id=>options.includes(id) && (typeof id!=='number'||id>0)).slice(0,3));
  const [human,setHuman]=useState(true);
  const [rules,setRules]=useState<Rules>('sichuan');
  const [auto,setAuto]=useState(false);
  const [shared,setShared]=useState(false);
  const [saved,setSaved]=useState<string|null>(null);
  const [issue,warn]=useState('');
  const [silent,mute]=useState(false);
  const [fast,speed]=useState(false);
  const [picked,pick]=useState<number[]>([]);
  const sound=useRef<ReturnType<typeof mahjongVoice>|null>(null);
  const [missed,setMissed]=useState<Cue>();
  const active=useRef<ReturnType<typeof resumeRound>|null>(null);
  const owner=useRef<string|null>(null),previous=useRef<string|null>(null);
  const [prompt,ask]=useState<ReturnType<ReturnType<typeof resumeRound>['game']['prompt']>>(null);
  const count=human?3:4;
  const selected=chosen.filter(id=>options.includes(id));
  const playing=table?.seats[0]==='me';
  const snapshot=table?.snapshot;
  const seated=phase==='seated';
  const paused=!visible||!seated||table?.paused;
  const end=snapshot && snapshot.status!=='playing';
  const manual=playing&&!auto&&!end&&prompt;
  const seatName=(actor:number)=>name(table!.seats[actor-1]);
  const quiet=connected||silent||paused;
  function stopSound(){sound.current?.stop();sound.current=null;}
  function play(cue:Cue){
    if(quiet || document.hidden)return;
    setMissed(undefined);
    sound.current??=mahjongVoice(line=>announce?.(line),setMissed);
    sound.current.say(cue);
  }
  useEffect(()=>{if(quiet)stopSound();return stopSound;},[quiet]);
  function close(){
    stopSound();active.current?.game.dispose();active.current=null;
    setMissed(undefined);publish();ask(null);pick([]);setAuto(false);
  }
  function save(session=active.current){
    if(!session)return false;
    if(!key)return true;
    try{
      if(!owner.current || owner.current!==getToken() || localStorage.getItem(key)!==previous.current){
        close();warn('账号或另一页的牌局已变化，已停止。请重新打开牌桌。');return false;
      }
      const next=JSON.stringify(session.record);
      localStorage.setItem(key,next);
      previous.current=next;setSaved(next);return true;
    }catch{
      warn(session===active.current?'本机存储不可用，这局可能无法续打。':'本机存储不可用，未另开一局。');
      return false;
    }
  }
  const invalidate=useEffectEvent(()=>{
    close();setShared(false);setSaved(null);warn('账号或牌局已变化，请重新打开牌桌。');
  });
  const onSeated=useEffectEvent(()=>{if(seated && table)save();});
  const seats=table?.seats;
  const voiceFor=useMahjongVoices(seats);
  useEffect(()=>{
    if(!seated||!seats)return;
    let mounted=true;
    queueMicrotask(()=>{if(mounted)onSeated();});
    return ()=>{mounted=false;};
  },[seated,seats]);
  useEffect(()=>{
    owner.current=getToken();
    function changed(e:Event){
      if(getToken()!==owner.current || (e instanceof StorageEvent && (!e.key || e.key===key)))invalidate();
    }
    if(key && owner.current){
      try{previous.current=localStorage.getItem(key);const value=previous.current;queueMicrotask(()=>setSaved(value));}
      catch{queueMicrotask(()=>warn('浏览器未开放本机存储。'));}
    }
    const hide=()=>{if(document.hidden)stopSound();};
    document.addEventListener('visibilitychange',hide);
    window.addEventListener(AUTH_CHANGED,changed);window.addEventListener('storage',changed);
    return ()=>{
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener(AUTH_CHANGED,changed);window.removeEventListener('storage',changed);
    };
  },[key]);
  function launch(resume=false){
    if(key && (!owner.current || getToken()!==owner.current)){warn('请重新进入自己的小院。');return;}
    if(!resume && saved && !window.confirm('入座后将替换这个小院上一次的本机牌局，确定另开一局？'))return;
    try{
      const record=resume?JSON.parse(saved!):newRound(rules,human?['me',...selected]:selected);
      const session=resumeRound(record,options);
      active.current=session;warn('');ask(session.game.prompt());setAuto(false);
      publish({seats:session.seats,guests:session.guests,snapshot:session.game.getSnapshot(),paused:false});
    }catch(e){warn(e instanceof Error && e.message.includes('同桌')?e.message:'上局无法读取，原记录已保留。');}
  }
  function again(){
    const previousGame=active.current;
    if(!table || !seated || !end || !previousGame || previousGame.game.getSnapshot()!==snapshot)return;
    if(key && !window.confirm('和原来的牌友再来一局？本机只保留最近一局，确认后会替换本局记录。'))return;
    try{
      // Reuse this seating arrangement. A new seats array would restart the walk to the table.
      const next=resumeRound(newRound(previousGame.record.rules,table.seats),options);
      if(!save(next)){next.game.dispose();return;}
      stopSound();previousGame.game.dispose();active.current=next;
      warn('');setMissed(undefined);pick([]);ask(next.game.prompt());setAuto(false);
      publish({...table,snapshot:next.game.getSnapshot(),paused:false});
    }catch{warn('未能另开一局，请检查同桌伙伴和本机存储。');}
  }
  function advance(move?:TableMove,playedIndex?:number){
    if(!active.current||!table||paused||end||document.hidden)return;
    const session=active.current;
    if(session.game.getSnapshot()!==snapshot)return;
    const result=session.advance(move);
    pick([]);ask(session.game.prompt());
    publish({...table,snapshot:result.snapshot,playedIndex,fast});save();
    const event=result.event,clip=publicCall(event);
    if(!active.current || quiet)return;
    if(clip && event && event.kind!=='exhausted'){
      const speaker=table.seats[event.actorId-1];
      play({clip,text:event.text,speaker,voice:voiceFor(speaker),label:seatName(event.actorId)});
    }
    // Only a newly played move can announce a result. Restoring the save stays silent.
    const {status,settlement}=result.snapshot;
    if(status==='exhausted')play(settlementCue('wall-exhausted'));
    else if(status==='won')play(settlementCue(settlement?.reason??'won'));
  }
  const advanceClock=useEffectEvent(()=>advance());
  useEffect(()=>{
    if(!snapshot||paused||end||manual)return;
    const action=snapshot.phase==='discard'||snapshot.phase==='hold';
    const delay=action?(fast?780:1190):fast?290:460;
    const timer=setInterval(()=>{if(!document.hidden)advanceClock();},delay);
    return ()=>clearInterval(timer);
  },[snapshot,paused,end,manual,fast]);

  if(!table || !snapshot)return <section className={styles.panel} aria-label="约一桌麻将">
    <div className={styles.row}>
      <strong>小院麻将</strong>
      {key && <button type="button" onClick={()=>setShared(!shared)}>{shared?'回本机桌':'共同住处牌桌'}</button>}
      <button type="button" onClick={()=>publish()}>收起</button>
    </div>
    {issue && <p role="alert">{issue}</p>}
    {shared?<SharedYardTable visible={visible} relay={relay} people={people} quiet={connected} blocked={phase==='blocked'}/>:<>
      {saved && <button type="button" className={styles.go} onClick={()=>launch(true)}>继续上局 / 查看结算</button>}
      <div className={styles.row}>
        <button type="button" aria-pressed={human} onClick={()=>{setHuman(true);choose(selected.slice(0,3));}}>我也打</button>
        <button type="button" aria-pressed={!human} onClick={()=>setHuman(false)}>我旁观</button>
        <select aria-label="麻将规则" value={rules} onChange={e=>setRules(e.target.value as Rules)}>
          <option value="sichuan">四川血战 · 108 张</option><option value="basic">基础麻将 · 136 张</option>
        </select>
      </div>
      <p>邀请 {selected.length} / {count} 位伙伴 · {human?'你坐第一席，自己选牌。':'四位伙伴自己打，只展示公开牌面。'}</p>
      <div className={styles.row}>{options.map(id=><button key={id} type="button" aria-pressed={chosen.includes(id)}
        disabled={selected.length>=count&&!chosen.includes(id)}
        onClick={()=>choose(chosen.includes(id)?selected.filter(x=>x!==id):[...selected,id])}>{chosen.includes(id)?'✓ ':''}{name(id)}</button>)}</div>
      <p>{key?'只在本浏览器保存最近一局。':'本次体验不保存。'}本地陪打不加入住处，也不能通话。积分不涉及金钱。</p>
      <button type="button" className={styles.go} disabled={selected.length!==count}
        onClick={()=>launch()}>{human?'邀请并入座':'邀请并旁观'}</button>
    </>}
  </section>;
  const {lastEvent:e,players,turnActorId:turn,phase:stage,settlement}=snapshot;
  const hand=players[0].hand;
  const hint=manual && (manual.exchange?'选三张同花色的牌':manual.suits?'选择要定缺的花色':manual.discards?'轮到你了，点一张牌打出':'要接这张牌吗？');
  const finished=seated && end;
  const panel=<section className={styles.panel} aria-label="小院麻将桌">
    {finished && <div className={styles.finish} role="status">
      <div><strong>本局结束</strong>
        <p>{settlement?.reason==='three-winners'?'三家已胡，血战到此结束。':
          snapshot.status==='exhausted'?'牌墙已摸完。':e?.kind==='win'?seatName(e.actorId)+'胡牌了。':'本局已结算。'}</p>
      </div>
      <div className={styles.row}>
        <button type="button" className={styles.go} onClick={again}>再来一局</button>
        <button type="button" onClick={close}>结束离桌</button>
      </div>
    </div>}
    <div className={styles.row}>
      <strong>{snapshot.rules==='sichuan'?'四川血战':'基础麻将'} · {playing?'参局':'旁观'}</strong>
      {seated && <button type="button" aria-pressed={!!table.closeUp} onClick={()=>publish({...table,closeUp:!table.closeUp})}>
        {table.closeUp?(playing?'回到我的座位':'回到旁观视角'):'桌面近看'}
      </button>}
      {seated && !end && <button type="button" onClick={()=>publish({...table,paused:!table.paused})}>{table.paused?'继续牌局':'暂停牌局'}</button>}
      {!finished && <button type="button" onClick={close}>{seated?(key?'保存并离桌':'离桌'):'返回院子'}</button>}
    </div>
    {issue && <p role="alert">{issue}</p>}
    {!seated?<p role="status">{stops[phase]}</p>:<>
      {!end && <p role="status" className={styles.event}>
        {e?.kind==='discard' && e.tile && <MahjongTile face={e.tile}/>}
        {captions[stage]} · 余 {snapshot.wallRemaining} 张　{e && (e.kind==='exhausted'?'流局':seatName(e.actorId)+(e.kind==='draw'?'摸牌':' · '+e.text))}</p>}
      <div className={styles.scores}>
        {players.map(p=><span key={p.actorId} data-turn={!end && turn===p.actorId}>{seatName(p.actorId)} {p.won?'已胡':p.missingSuit?'缺'+p.missingSuit:''} {p.score!==undefined?p.score+'分':''}</span>)}
      </div>
      {playing && !end && <>
        <strong>{table.paused?'已暂停':auto?'正在托管':hint||'等待其他伙伴'}</strong>
        <div className={styles.hand} role="group" aria-label="我的手牌">
          {hand.map((face,i)=>{
            const exchange=manual && manual.exchange;
            const enabled=manual && (exchange?(picked.includes(i)||picked.length<3&&(!picked.length||hand[picked[0]][1]===face[1])):manual.discards?.includes(tiles.indexOf(face)));
            return <button type="button" key={i} aria-label={face} data-suit={face[1]} disabled={!!paused||!enabled} aria-pressed={picked.includes(i)}
              onClick={()=>exchange?pick(picked.includes(i)?picked.filter(x=>x!==i):[...picked,i]):advance({discard:tiles.indexOf(face)},i)}><MahjongTile face={face}/></button>;
          })}
        </div>
        {manual && <div className={styles.row}>
          {manual.exchange && <button type="button" disabled={!!paused||picked.length!==3}
            onClick={()=>advance({exchange:picked.map(i=>tiles.indexOf(hand[i]))})}>换三张</button>}
          {manual.suits?.map(s=><button type="button" key={s} disabled={!!paused} onClick={()=>advance(s)}>缺{s}</button>)}
          {manual.kongs?.map(t=><button type="button" key={t} disabled={!!paused} onClick={()=>advance({kong:t})}>杠{tiles[t]}</button>)}
          {manual.actions?.map(a=><button type="button" key={a} disabled={!!paused} onClick={()=>advance(a)}>{actions[a]}</button>)}
        </div>}
      </>}
      {settlement && <p>余 {snapshot.wallRemaining} 张 · 听牌 {settlement.readyActorIds.map(seatName).join('、')||'无'} · 花猪 {settlement.flowerPigActorIds.map(seatName).join('、')||'无'}</p>}
      <div className={styles.row}>
        {playing && !end && <button type="button" aria-pressed={auto} onClick={()=>{setAuto(!auto);pick([]);}}>{auto?'自己打':'托管'}</button>}
        {!end && <button type="button" aria-pressed={fast} onClick={()=>speed(!fast)}>{fast?'恢复常速':'加快牌局'}</button>}
        <button type="button" disabled={connected} aria-pressed={!silent&&!connected} onClick={()=>{setMissed(undefined);mute(!silent);}}>{connected?'通话中，暂停报牌':silent?'开启报牌':'关闭报牌'}</button>
      </div>
      {missed && !quiet && <p role="alert">这句没有播出来。<button type="button" onClick={()=>play(missed)}>{missed.summary?'重试结算播报':'重听报牌'}</button></p>}
    </>}
  </section>;
  return finished && resultSlot?createPortal(panel,resultSlot):panel;
}
