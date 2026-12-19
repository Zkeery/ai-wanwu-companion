'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {useMahjongVoices} from './use-mahjong-voices';
import {mahjongVoice,settlementCue} from '@/lib/mahjong-voice';
import {getToken} from '@/lib/auth';
import {gatherings,type Gathering} from '@/lib/gatherings';
import {useSharedMahjong} from '@/lib/use-shared-mahjong';
import {withBasePath} from '@/lib/base-path';
import SharedMahjongPanel from './shared-mahjong-panel';
import styles from './yard-mahjong.module.css';

import {redactSharedMahjongSnapshot,type SharedMahjongSnapshot} from '@/lib/shared-mahjong';
import type {Resident} from '@/lib/garden-residents';
import {publicCall,type Relay} from '@/lib/yard-mahjong';

type Projection={relay?:(state?:Relay)=>void;people:Resident[];quiet:boolean;blocked:boolean};
function ProjectionView({relay,group,snapshot,people,quiet,blocked}:Projection & {group:Gathering;snapshot:SharedMahjongSnapshot}){
  const game=snapshot.game!;
  const [silent,mute]=useState(false);
  const seatKey=game.players.slice().sort((a,b)=>a.seat_id.localeCompare(b.seat_id)).map(p=>p.character_id).join(',');
  const seats=useMemo(()=>seatKey.split(',').map(Number),[seatKey]);
  const owned=group.companions.filter(p=>p.owner_id===group.me).map(p=>p.id).sort((a,b)=>a-b).join(',');
  const voiceFor=useMahjongVoices(seats,owned);
  const known=people.map(p=>p.id).join(',');
  const labels=useMemo(()=>new Map(seats.flatMap(id=>{
    if(known.split(',').includes(String(id)))return [];
    return [[id,group.companions.find(p=>p.id===id)?.name??'伙伴 '+id] as const];
  })),[group,known,seats]);
  useEffect(()=>{
    relay?.({seats,labels,paused:false,broadcast:redactSharedMahjongSnapshot(snapshot)});
  },[relay,seats,labels,snapshot]);
  useEffect(()=>()=>relay?.(),[relay]);
  const event=game.last_event;
  const last=useRef(event?.seq??0);
  const previousStatus=useRef(game.status);
  const speaker=useRef<ReturnType<typeof mahjongVoice>|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(silent || quiet)return;
    const sound=mahjongVoice(()=>{},()=>setFailed(true));
    speaker.current=sound;
    const hide=()=>{if(document.hidden)sound.stop();};
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      document.removeEventListener('visibilitychange',hide);
      speaker.current=null;sound.stop();
    };
  },[silent,quiet]);
  useEffect(()=>{
    if(!event || last.current>=event.seq)return;
    last.current=event.seq;
    if(silent||quiet||document.hidden||event.kind==='exhausted')return;
    const clip=publicCall({id:event.seq,actorId:event.character_id,kind:event.kind,tile:event.tile?.face??null,
      text:event.text,afterKong:event.after_kong,robbedKong:event.robbed_kong});
    if(!clip)return;
    const id=event.character_id;
    speaker.current?.say({label:'牌桌',speaker:id,voice:voiceFor(id),text:event.text,clip});
  },[event,silent,quiet,voiceFor]);
  useEffect(()=>{
    const ended=previousStatus.current==='playing' && game.status==='ended';
    previousStatus.current=game.status;
    if(!ended||silent||quiet||document.hidden)return;
    speaker.current?.say(settlementCue(game.settlement?.reason??(event?.kind==='exhausted'?'wall-exhausted':'won')));
  },[game.status,game.settlement,event,silent,quiet]);
  return <div className={styles.row}>
    {failed && !silent && !quiet && <span role="alert">当前无法报牌，请检查浏览器声音权限。</span>}
    {blocked?<p>桌边暂时无法通行，请在下方查看同步牌面。</p>:<p>同步共同牌局。没有本院模型的伙伴以座位名牌显示。</p>}
    <button type="button" disabled={quiet} onClick={()=>{setFailed(false);mute(!silent);}}>{quiet?'通话中，暂停报牌':silent?'开启报牌':'关闭报牌'}</button>
  </div>;
}

function Members({group,session,visible,change,...projection}:Projection & {group:Gathering;session:string;visible:boolean;change:(g:Gathering)=>void}){
  const own=group.companions.filter(p=>p.owner_id===group.me);
  const [busy,setBusy]=useState(false);
  const [issue,warn]=useState('');
  const enabled=!!group.mahjong_available&&!group.closed&&group.scene_type==='home';
  const state=useSharedMahjong({gatheringId:group.id,ownedCharacterIds:own.map(p=>p.id),session,enabled:enabled&&visible});
  async function seat(character:number,leave:boolean){
    if(!visible||busy||!enabled||getToken()!==session||!own.some(p=>p.id===character))return;
    if(leave && !confirm('离席会中断正在进行的共同牌局，确定离席？'))return;
    setBusy(true);warn('');
    try{
      const next=await gatherings.command(group,{action:'leisure',character_id:character,
        activity:leave?null:'mahjong',seat_id:null,station_version:1},crypto.randomUUID());
      if(getToken()===session){change(next);await state.refresh();}
    }catch{warn('未确认座位变化，请重新读取共同住处核对。');}
    finally{setBusy(false);}
  }
  if(!enabled)return <p>该住处暂未开放共同麻将。</p>;
  return <>
    <p>由四位住处伙伴参局，按原规则自动打牌。你可以旁观，或查看自己伙伴的手牌。座位和积分由共同住处保存。</p>
    <div className={styles.row}>{own.map(p=>{
      const seated=p.leisure?.activity==='mahjong';
      return <button type="button" key={p.id} disabled={!visible||busy||state.busy||!!issue}
        onClick={()=>void seat(p.id,seated)}>{seated?'让'+p.name+'离席':'邀请'+p.name+'入座'}</button>;
    })}</div>
    {issue && <p role="alert">{issue}</p>}
    {state.snapshot?.game && state.snapshot.game.status!=='interrupted' && <ProjectionView key={state.snapshot.game.game_id}
      {...projection} group={group} snapshot={state.snapshot}/>}
    <SharedMahjongPanel gathering={group} state={state} suspended={!visible||busy||!!issue}/>
  </>;
}
export default function SharedYardTable({visible,...projection}:Projection & {visible:boolean}){
  const [session]=useState(getToken);
  const [list,setList]=useState<Awaited<ReturnType<typeof gatherings.list>>>();
  const [id,select]=useState('');
  const [group,change]=useState<Gathering>();
  const [issue,warn]=useState('');
  const [version,reload]=useState(0);
  useEffect(()=>{
    if(!session)return;
    let active=true;
    const valid=()=>active && session===getToken();
    const failed=()=>{if(valid())warn('无法读取共同住处。');};
    if(id)void gatherings.read(id).then(g=>{if(valid())change(g);},failed);
    else void gatherings.list().then(all=>{if(valid())setList(all.filter(g=>g.scene_type==='home'));},failed);
    return ()=>{active=false;};
  },[session,id,version]);
  function refresh(next:string){
    change(undefined);warn('');select(next);reload(x=>x+1);
  }
  return <>
    <div className={styles.row}>
      {list?.map(g=><button type="button" key={g.id} aria-pressed={id===g.id} onClick={()=>refresh(g.id)}>{g.title}</button>)}
      <button type="button" onClick={()=>refresh(id)}>重新读取共同住处</button>
      <a href={withBasePath('/gatherings')} target="_blank" rel="noopener">管理共同住处</a>
    </div>
    {issue && <p role="alert">{issue}</p>}
    {!list?.length && !issue && <p>{list?'还没有共同家庭庭院。可以先在本机桌邀请伙伴。':'正在读取共同住处…'}</p>}
    {session && group && group.id===id && <Members {...projection} key={version} session={session} group={group} visible={visible} change={change}/>}
  </>;
}
