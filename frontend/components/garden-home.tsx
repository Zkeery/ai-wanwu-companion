'use client';

import {ActivityMenu,Together,clearLeisure,type Arrangements} from './garden-activities';
import {labels,type Activity} from '@/lib/garden-activity-labels';
import type {Outing,Phase} from '@/lib/garden-activity';
import Image from 'next/image';
import { lazy, Suspense, useImperativeHandle, type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState, type Ref } from 'react';
import { Armchair, ArrowDown, ArrowUp, BookOpen, Coffee, Compass, CornerUpLeft, Map, Pause, Play, RotateCcw, RotateCw, Trees, Waves, X } from 'lucide-react';
import { withBasePath } from '@/lib/base-path';
import { rooms, roomIds, type Area, type Room } from '@/lib/garden-floor';
import type { Progress } from '@/lib/garden-interior';
import type { Walker } from '@/lib/garden-walk';
import type { PondPhase } from '@/lib/garden-pond-friends';
import type { GardenMoment } from '@/lib/stream';
import type { SpeechPose, Experience, Place, startGarden } from '@/lib/garden-first-person';
import { seasonNames, type Season } from '@/lib/seasons';
import { Modal, Loading } from './common';
import { residentsHere } from '@/lib/garden-residents';
import type { Character } from '@/lib/contracts';
import MahjongTile from './mahjong-tile';
import type {TableLine} from '@/lib/mahjong-voice';
import YardMahjong from './yard-mahjong';
import type {YardTable,TablePhase,Relay} from '@/lib/yard-mahjong';
import {activityCall} from '@/lib/yard-group';
import GardenCall from './garden-call';
import type {CallMoment,CallTarget,SceneFriend} from '@/lib/yard-call';
import CallDesk from './call-desk';
import GardenArrange from './garden-arrange';
import { yardLayout, type YardDraft, type YardEditor } from '@/lib/garden-layout';
import styles from './garden-home.module.css';

const ResidentChat=lazy(()=>import('./companion'));
const emptyResidents:Character[]=[];
type View = 'yard' | 'desk' | 'overview';
type Friend = SceneFriend;
const people = {
  xiaoq: { name: '小缺', greeting: '你来啦。我正想去池边透透气，一起吗？', answer: '好啊。今天想聊点什么，还是一起安静一会儿？' },
  tao: { name: '陶陶', greeting: '我在想，鱼会不会也在看我们？', answer: '那我们去池边看看吧。说不定它们比我们还好奇。' },
  coffee: { name: '咖啡杯', greeting: '今天过得怎么样？窗边还有个位置。', answer: '那就先把事情放一放吧。你听，外面的树叶在响。' },
};
const fixedFriends=(Object.keys(people) as Friend[]).map(id=>({id,name:people[id].name}));
const views = {
  yard: { title: '院子', icon: Trees, alt: '从院门望向石板路和房子，左边有一池睡莲' },
  desk: { title: '窗边', icon: Armchair, alt: '有台灯和笔记本的木书桌，咖啡杯在右边' },
  overview: { title: '平面图', icon: Map, alt: '暖灯下的家和前院，书桌在客厅窗边' },
};
const controls = [
  ['ArrowLeft', '向左转', RotateCcw], ['KeyW', '向前走', ArrowUp],
  ['KeyS', '往后退', ArrowDown], ['ArrowRight', '向右转', RotateCw],
] as const;
type Engine = ReturnType<typeof startGarden>;

export function GardenSeasonPreview({season}:{season:Season}) {
  return <figure className={styles.swatch} data-season={season}>
    <Image src={withBasePath('/garden-home/yard.png')} width={1536} height={1024}
      alt={seasonNames[season]+'的院子色调预览'} unoptimized/>
    <figcaption>室外色调预览 · 不改变布置和成长进度</figcaption>
  </figure>;
}

export type GardenHandle={inviteTable?:()=>void;locate:(id:string)=>void;focus:()=>void};
export default function GardenHome({ compact = false, deskPanel, notebookRef, editor,arrangements,season,children,ref,onFold,onChatChange,residents=emptyResidents }: {
  season?:Season|null; children?:ReactNode; ref?:Ref<GardenHandle>; onFold?:()=>void;
  editor?: YardEditor; arrangements?:Arrangements;
  residents?:Character[]; onChatChange?:()=>void;
  compact?: boolean; deskPanel?: HTMLElement | null; notebookRef?: Ref<HTMLButtonElement>;
}) {
  const present=useMemo(()=>residentsHere(residents),[residents]);
  const [chatId,setChatId]=useState<number|null>(null);
  const chatting=present.find(p=>p.id===chatId);
  if(chatId!==null && !chatting) setChatId(null);
  const [draft,setDraft]=useState<YardDraft|null>(null);
  const items=editor?.space.items;
  const layout=useMemo(()=>items?yardLayout(items):undefined,[items]);
  const yard=useMemo(()=>layout?{layout,draft}:undefined,[layout,draft]);
  const home=useRef<HTMLElement>(null);
  const [open,setOpen] = useState(()=>!compact || (typeof window!=='undefined' && window.location.hash==='#yard' && present.some(p=>p.biped)));
  useEffect(()=>{
    const section = home.current;
    if(!open || !section)return;
    const direct = window.location.hash==='#yard';
    // Only align a fresh entry. Preserve history scroll, in-page anchors and manual movement.
    const frame = requestAnimationFrame(()=>{
      const summary = section.querySelector('summary');
      const clipped = summary && summary.getBoundingClientRect().bottom > window.innerHeight - 64;
      if((direct && compact) || (!compact && !window.scrollY && (direct || !window.location.hash) && clipped)){
        section.scrollIntoView?.({block:'start',behavior:'instant'});
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[open,compact]);
  const [view,setView] = useState<View>('yard');
  const [area,setArea]=useState<Area>('yard');
  const [inviting,setInviting]=useState(false);
  const [arrivals,setArrivals]=useState<Outing['id'][]>([]);
  const [invitedSeats,setInvitedSeats]=useState<Outing['id'][]>();
  const [plan,setPlan]=useState<Outing>();
  const [phase,setPhase]=useState<Phase>('walking');
  const [activityError,setActivityError]=useState('');
  const serial=useRef(0);
  const occupied=inviting || !!plan;
  const [table,setTable]=useState<YardTable>();
  const [relay,setRelay]=useState<Relay>();
  const [tilePreview,inspectTile]=useState<string>();
  const [tableLine,announce]=useState<TableLine>();
  const [resultSlot,setResultSlot]=useState<HTMLDivElement|null>(null);
  const [tablePhase,setTablePhase]=useState<TablePhase>('walking');
  const [walking,setWalking]=useState<Area|null>(null);
  const [progress,setProgress]=useState<Progress>({});
  const [visit,setVisit]=useState<{room:Room; id:Walker|number}|null>(null);
  const room=area==='yard'?null:area;
  const activity=room && rooms[room];
  const walkers=present.filter(p=>p.biped);
  const partner=visit && (typeof visit.id==='number'?walkers.find(p=>p.id===visit.id)?.name:people[visit.id].name);
  const helper=visit?.room===room ? partner : null;
  const [travelError,setTravelError]=useState('');
  if(visit && !partner)setVisit(null);
  const step=(room && progress[room]) || {mine:false,shared:false};
  const [selected,setSelected] = useState<Friend | null>(null);
  const [answered,setAnswered] = useState(false);
  const [sitting,setSitting] = useState(false);
  const [guestId,setGuestId]=useState<number>();
  const [quiet,setQuiet]=useState(false);
  const [invitation,setInvitation]=useState<number>();
  const [accepted,setAccepted]=useState(false);
  function sentFromPond(){
    setAccepted(false);
    setInvitation(undefined);
    (onChatChange??editor?.refresh)?.();
  }
  const [showCalls,setShowCalls]=useState(false);
  const [choice,setChoice]=useState<CallTarget>();
  const [locked,setLocked]=useState<CallTarget>();
  const level=useRef<HTMLSpanElement>(null);
  const [speaker,setSpeaker]=useState<CallTarget>();
  const [onAir,setOnAir]=useState(false);
  const [tidying,setTidying]=useState(false);
  const [deskStep,setDeskStep]=useState<CallMoment['desk']>();
  const contacts=[...walkers,...fixedFriends];
  const connected=contacts.find(p=>p.id===locked);
  if(locked!==undefined && !connected){
    setLocked(undefined);setOnAir(false);setTidying(false);setDeskStep(undefined);
  }
  const voice=useRef<SpeechPose>({id:0,until:0,open:0,width:0});
  const speech=useRef<SpeechPose>({id:0,until:0,open:0,width:0});
  function speak(id:number,open=0,width=0,duration=2400) {
    Object.assign(speech.current,{id,open,width,until:performance.now()+duration});
  }
  function closeChat(){
    speech.current.until=0;
    setAccepted(false);
    setChatId(null);
  }
  const [pondRun,setPondRun]=useState(0);
  const [pondPhase,setPondPhase]=useState<PondPhase>('walking');
  const [pondPaused,setPondPaused]=useState(false);
  const onWay=sitting && (pondPhase==='walking' || pondPhase==='waiting');
  const tripText=pondPhase==='blocked'?'现在没有通往池边的空路，换个位置再试试。':
    pondPaused && onWay?'已停下，准备好再继续。':
    pondPhase==='walking'?'一起往池边走。':pondPhase==='waiting'?'到池边了，等伙伴们到齐。':
    pondPhase==='lowering'?'一起坐下。':null;
  function toPond(){
    engine.current?.stop();
    if(visit && typeof visit.id==='number')endVisit();
    setGuestId(undefined);
    setInvitation(undefined);
    setPondRun(n=>n+1);
    setPondPhase('walking');setPondPaused(false);setSitting(true);
  }
  const [nearby,setNearby] = useState<Walker | null>(null);
  const [manual,setManual] = useState<boolean | null>(null);
  const [reduced,setReduced] = useState(false);
  const [status,setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [failed,setFailed] = useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const engine=useRef<Engine | null>(null);
  const config=useRef<Experience>({paused:true, reduced:true, visible:false, progress, sitting:false, talking:null});
  const [inFrame,setInFrame]=useState(true);
  const paused=manual??reduced;
  const person=selected && people[selected];

  const seated=sitting && pondPhase==='seated' && status==='ready';
  const guest=seated && !selected ? present.find(p=>p.id===guestId && p.biped) : undefined;
  const rain=!!editor?.space.atmosphere?.rain;
  const companions=[...walkers,...fixedFriends.filter((p):p is {id:Walker;name:string}=>p.id!=='coffee')];
  const party=plan?[plan.id,...(plan.others??[])]:[];
  const group=party.flatMap(id=>companions.filter(p=>p.id===id));
  const complete=party.length===group.length;
  const phoneBook=plan?group:table?contacts.filter(p=>table.seats.some(id=>id===p.id)):contacts;
  const caller=connected ?? contacts.find(p=>p.id===selected) ?? guest ??
    phoneBook.find(p=>p.id===choice) ?? (view==='desk'?fixedFriends.find(p=>p.id==='coffee'):undefined) ?? phoneBook[0];
  const inviteLine=rain?'听着雨声，你想起了什么？':'你猜，鱼也在看我们吗？';
  const invited=!!guest && invitation===pondRun && !quiet;
  const moment:GardenMoment={place:seated || (plan?.kind==='observe' && phase==='active')?'pond':area,season,rain,done:!!room && step.mine && step.shared,extra:!!step.extra,invited:accepted};
  const deskPartner=walkers.find(p=>p.id===connected?.id);
  const sharedDesk=deskPartner && editor?.space.mode==='shared'
    ? {spaceId:editor.space.id,partner:deskPartner}:undefined;
  const callMoment:CallMoment={...moment,invited:accepted && guest?.id===caller?.id};
  if(relay)callMoment.mahjong=relay.broadcast.game?.status==='playing'?'watching':'ended';
  else if(table && tablePhase!=='blocked'){
    callMoment.mahjong=tablePhase==='walking'?'walking':table.snapshot.status!=='playing'?'ended':
      table.seats[0]==='me'?'playing':'watching';
  }else if(view!=='yard'){
    callMoment.focus=view;
    if(view==='desk' && tidying)callMoment.desk=deskStep;
  }else if(room && !seated){
    if(helper && visit?.id===caller?.id){
      callMoment.team=step.mine?step.shared?'together':'mine':step.shared?'theirs':'waiting';
    }else if(helper || step.shared || step.mine)callMoment.team='other';
  }
  const lastInvite=useRef(-Infinity);
  const inviteId=guest?.id;
  useEffect(()=>{
    if(seated && chatting)lastInvite.current=performance.now();
  },[seated,chatting]);
  useEffect(()=>{
    if(connected || !inviteId || quiet || chatting || !inFrame || invitation===pondRun || paused) return;
    const timer=setTimeout(()=>{
      if(document.hidden || performance.now()-lastInvite.current<60000)return;
      lastInvite.current=performance.now();
      setInvitation(pondRun);
      speak(inviteId);
    },3200);
    return ()=>clearTimeout(timer);
  },[connected,inviteId,quiet,chatting,inFrame,invitation,pondRun,paused]);
  function startChat(id:number) {
    if(connected || draft || chatting || selected || (sitting && guest?.id!==id) || !present.some(p=>p.id===id)) return;
    setAccepted(invited);

    engine.current?.stop();
    setChatId(id);
  }
  const chatFromScene=useEffectEvent((id:number)=>{if(!connected)startChat(id);});
  function design(next:YardDraft|null) {
    if(editor?.busy) return;
    engine.current?.stop();
    setDraft(next);
  }
  const pickPlot=useEffectEvent((slot:number)=>{
    if(!layout || editor?.busy) return;
    const item=layout.slots.get(slot);
    if(draft?.kind) {
      if(!item) setDraft({...draft,slot,point:undefined});
    } else if(item) design({id:item.id});
  });
  const pickGround=useEffectEvent((point:{x:number;z:number})=>{
    if(!draft?.kind || editor?.busy || editor?.uncertain) return;
    setDraft({...draft,slot:undefined,point});
  });
  function change(next:View) {
    if(next!=='desk' && sharedDesk)setDeskStep(undefined);
    closeChat();
    setDraft(null);
    engine.current?.stop();
    if(next!=='yard') setNearby(null);
    setView(next);
    setFailed(false);
    setSelected(null);
    setAnswered(false);
    setSitting(false);
  }
  function begin(kind:Activity,ids:Outing['id'][],bench?:Outing['bench']){
    if(kind==='mahjong'){inviteTable(ids);return;}
    if(view!=='yard'||status!=='ready'||walking||sitting||selected||chatting||draft||occupied)return;
    if(visit)endVisit();
    engine.current?.stop();
    setActivityError('');
    setPhase('walking');
    setArrivals([]);
    setPlan({kind,id:ids[0],others:ids.slice(1),bench,run:++serial.current,cue:0});
    home.current?.scrollIntoView?.({block:'start'});
  }
  const outingEvent=useEffectEvent((run:number,next:Phase,arrived:Outing['id'][]=[])=>{
    if(plan?.run!==run || (plan.leaving && next==='active'))return;
    setArrivals(arrived);
    if(next==='finished')setPlan(undefined);
    else setPhase(next);
  });
  async function finish(){
    if(!plan || plan.leaving)return;
    if(phase==='blocked' || status!=='ready' || !complete){setPlan(undefined);return;}
    if(arrangements?.world.leisure?.activity===plan.kind){
      if(!await arrangements.save(clearLeisure)){
        setActivityError('未能确认结束休闲。已退出同行，请刷新状态核对安排。');
        setPlan(undefined);
        return;
      }
    }
    setPlan({...plan,leaving:true,paused:false});
    setPhase('leaving');
  }
  function inviteTable(seats?:Outing['id'][]){
    if(view!=='yard'||room||status!=='ready'||walking||sitting||selected||chatting||draft||inviting)return;
    if(visit)endVisit();
    engine.current?.stop();
    setInvitedSeats(seats);
    setInviting(true);
    home.current?.scrollIntoView?.({block:'start'});
  }
  useImperativeHandle(ref,()=>({
    inviteTable,
    locate(id) {
      if(occupied || !editor || editor.busy || editor.uncertain || !editor.space.items.some(item=>item.id===id)) return;
      setOpen(true);
      change('yard');
      if(visit)endVisit();
      if(room) engine.current?.reset();
      setDraft({id});
    },
    focus() {
      const target=home.current?.querySelector<HTMLElement>('[aria-label="布置写实小院"]')??home.current;
      target?.focus({preventScroll:true});
      home.current?.scrollIntoView?.({block:'start',behavior:'instant'});
    },
  }));
  function choose(id:Friend | Place) {
    if(id==='desk'){ change('desk'); return; }
    if(id==='pool'){ change('yard'); toPond(); return; }
    change(id==='coffee'?'desk':'yard');
    setSelected(id);
  }
  function endVisit(){
    if(visit)engine.current?.invite(visit.id,null);
    setVisit(null);
  }
  function go(to:Area) {
    setTravelError('');
    if(visit && visit.room!==to && typeof visit.id==='number')endVisit();
    if(to==='yard' && visit && progress[visit.room]?.mine && progress[visit.room]?.shared) {
      if(engine.current?.invite(visit.id,null)) setVisit(null);
    }
    canvas.current?.focus({preventScroll:true});
    engine.current?.go(to);
  }
  function join(id:Walker|number,at=room) {
    if(!at) return;
    if(!engine.current?.invite(id,at)){
      setTravelError('暂时走不到这里，换个位置再试。');
      return;
    }
    setTravelError('');

    if(visit && visit.id!==id) engine.current?.invite(visit.id,null);
    setVisit({room:at,id});
    if(at!==room){
      setProgress(old=>({...old,[at]:{mine:false,shared:false}}));
      engine.current?.go(at);
    }
    canvas.current?.focus({preventScroll:true});
  }
  const arrived=useEffectEvent((at:Room,id:Walker|number)=>{
    if(visit?.room===at && visit.id===id){
      if(typeof id==='number')speak(id);
      setProgress(old=>({...old,[at]:{mine:!!old[at]?.mine,shared:true}}));
    }
  });
  const enterArea=useEffectEvent((next:Area)=>{
    if(visit && visit.room!==next && (typeof visit.id!=='number' || area===visit.room)) {
      engine.current?.invite(visit.id,null);
      setVisit(null);
    }
    setArea(next);
  });
  const selectFromScene = useEffectEvent((id:Walker|Place)=>{
    if(!onAir || id==='desk' || id==='pool')choose(id);
  });
  useEffect(()=>{
    const pref=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if(!pref) return;
    const update=()=>setReduced(pref.matches);
    update();
    pref.addEventListener?.('change',update);
    return ()=>pref.removeEventListener?.('change',update);
  },[]);
  const seatedRoster=useMemo(()=>table?.guests.length?[...present,...table.guests]:present,[present,table?.guests]);
  useEffect(()=>{
    config.current={outing:plan,tableLine:connected?undefined:tableLine,table:table??relay,inviting,working:typeof visit?.id==='number'?visit.room:undefined,speech:onAir && connected?voice.current:speech.current,residents:seatedRoster,yard,progress,paused:paused||inviting,reduced,sitting,pondRun,pondPaused,visible:view==='yard' && inFrame && (!chatting || seated),talking:selected==='coffee'?null:selected};
    if(!inFrame) engine.current?.stop();
  },[plan,table,tableLine,relay,inviting,seatedRoster,onAir,connected,present,chatting,seated,visit,yard,progress,paused,reduced,sitting,pondRun,pondPaused,view,inFrame,selected]);
  useEffect(()=>{
    const node=canvas.current;
    if(!open || !node) return;
    if(typeof WebGL2RenderingContext==='undefined') {
      const fallback=window.setTimeout(()=>setStatus('fallback'),0);
      return ()=>window.clearTimeout(fallback);
    }
    let closed=false;
    const observer=typeof IntersectionObserver!=='undefined' && new IntersectionObserver(([entry])=>setInFrame(entry.isIntersecting));
    if(observer) observer.observe(node);
    import('@/lib/garden-first-person').then(({startGarden})=>{
      if(closed) return;
      engine.current=startGarden(node,()=>config.current,{
        chat:id=>chatFromScene(id),
        plot:slot=>pickPlot(slot),
        ground:point=>pickGround(point),
        select: id=>selectFromScene(id),
        interact:at=>setProgress(old=>({...old,[at]:{...old[at],mine:true,shared:!!old[at]?.shared}})),
        area:next=>enterArea(next),
        walking:setWalking,table:setTablePhase,inspectTile,outing:outingEvent,
        pond:(phase,id)=>{
          setPondPhase(phase);setGuestId(id);
          if(phase==='blocked')closeChat();
        },
        arrived:(at,id)=>arrived(at,id),
        nearby:setNearby,
        ready:()=>setStatus('ready'),
        error:()=>setStatus('fallback'),
      });
    }).catch(()=>{ if(!closed) setStatus('fallback'); });
    return ()=>{
      closed=true;
      if(observer) observer.disconnect();
      engine.current?.dispose();
      engine.current=null;
    };
  },[open]);
  const reply=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(selected || sitting) reply.current?.scrollIntoView?.({block:'nearest'});
  },[selected,sitting]);
  function back() {
    change(view);
    if(view==='yard') canvas.current?.focus({preventScroll:true});
  }
  if(!open) return <div className={styles.fold}>
    <button type="button" onClick={()=>setOpen(true)}><Trees size={17}/>去午后小院</button>
  </div>;
  const outside=view==='yard', live=outside && status==='ready';
  const callParty=live && !relay && complete && caller && phoneBook.some(p=>p.id===caller.id)
    ?activityCall(phoneBook,callMoment,plan,phase,table,tablePhase):undefined;
  const speaking=onAir && callParty?.people.find(p=>p.id===speaker);
  const editing=outside && !!draft && !!editor && !!layout;
  const outdoors=outside && !room && !editing;
  const wet=outdoors && editor?.space.atmosphere?.rain;
  return <><section data-party={!!plan} data-table={inviting} ref={home} tabIndex={-1} data-season={season??'base'} className={styles.home} aria-label="午后小院" onKeyDown={e=>{
    if(e.key==='Escape' && !e.defaultPrevented) {
      if(plan && !chatting && !editor?.busy && !plan.leaving)void finish();
      else if(chatting && sitting) closeChat();
      else if(editing) design(null);
      else if(walking) engine.current?.stop();
      else if(selected || sitting) back();
      else if(!outside) change('yard');
    }
  }}>
    {plan?<div className={styles.bar}><strong>{room?rooms[room].name:'院子'} · 一起{labels[plan.kind]}</strong></div>:
    inviting ? <div className={styles.bar}><strong>院子 · 麻将桌</strong></div> : editing ? <div className={styles.designBar}>
      <strong><Trees size={17}/>布置小院</strong>
      <button type="button" disabled={editor.busy} onClick={()=>design(null)}>{draft.kind?'放弃预览并返回':'回到小院'}</button>
    </div> : <div className={styles.bar}>
      <div className={styles.views} role="group" aria-label="小院视角">
        {(Object.keys(views) as View[]).map(key=>{
          const Icon=views[key].icon;
          return <button key={key} type="button" aria-label={key==='yard' && room?'当前在'+rooms[room].name:undefined} aria-pressed={view===key} onClick={()=>change(key)}>
            <Icon size={16}/>{key==='yard' && room?rooms[room].name:key==='overview' && editor?'房屋总览':views[key].title}</button>;
        })}
      </div>
      {live && <button type="button" title="回到院门" aria-label="回到院门" onClick={()=>{back();engine.current?.reset();}}><Compass size={18}/></button>}
      {onWay?<button type="button" aria-label={pondPaused?'继续去池边':'暂停去池边'} onClick={()=>setPondPaused(!pondPaused)}>
        {pondPaused?<Play size={16}/>:<Pause size={16}/>}</button>:
      outside && <button type="button" aria-label={paused?'继续走动':'暂停走动'} title={paused?'继续走动':'暂停走动'} onClick={()=>setManual(!paused)}>
        {paused?<Play size={16}/>:<Pause size={16}/>}</button>}
      <button type="button" aria-label="收起小院" onClick={()=>{change('yard');setArea('yard');setVisit(null);setWalking(null);setStatus('loading');setLocked(undefined);setOnAir(false);setTidying(false);setDeskStep(undefined);onFold?.();setOpen(false);}}><X size={17}/></button>
    </div>}
    <div className={styles.stage} data-view={view} data-season={outdoors?season:undefined} aria-busy={outside && status==='loading'}>
      <canvas data-dark={plan?.kind==='sleep' && phase==='active' && !(plan.cue%2)}
        data-activity={plan?.kind} data-phase={plan?phase:undefined} data-placing={!!draft?.kind} ref={canvas} hidden={!outside || status==='fallback'} tabIndex={0} aria-label={plan?'和伙伴一起'+labels[plan.kind]:inviting?"小院麻将桌":editing?"布置小院，选择草地上的位置":"第一人称小院，点击地面行走，拖动转头，WASD 移动"}/>
      {inviting && tableLine && !connected && <span className={styles.speaker}>{tableLine.label} · {tableLine.text}</span>}
      {inviting && tilePreview && <span className={styles.tilePreview}><MahjongTile face={tilePreview}/>{tilePreview}</span>}
      {speaking && <span className={styles.speaker}>{speaking.name} 正在说话</span>}
      {!live && !failed && <Image key={view} src={withBasePath('/garden-home/'+view+'.png')}
        className={styles.plate} alt={views[view].alt} width={1536} height={1024} unoptimized loading="eager"
        draggable={false} onError={()=>setFailed(true)}/>}
      {!live && failed && <div className={styles.failure} role="alert">小院画面没有加载完整。
        <button type="button" onClick={()=>setFailed(false)}>重新加载</button></div>}
      {wet && <span className={styles.rain} role="img" aria-label="庭院正在下小雨"/>}
      {outdoors && (wet || season) && <span className={styles.climate}>{season && seasonNames[season]}{wet && (season?' · 小雨':'小雨')}</span>}
      {outside && status==='loading' && <span role="status" className={styles.notice}>正在走进院子…</span>}
      {outside && status==='fallback' && <span role="status" className={styles.notice}>{editing?'静态院景不显示物件，请用下方清单和方向按钮布置。':'当前显示静态院景，仍可聊天和去窗边。'}</span>}
      {live && !occupied && !editing && !sitting && !selected && <div className={styles.travel}>
        {walking ? <button key="stop" type="button" onPointerDown={e=>e.preventDefault()} onClick={()=>engine.current?.stop()}>
          停下 · 正去{walking==='yard'?'院子':rooms[walking].name}</button>
        : <button key="go" type="button" onClick={()=>go(room?'yard':'lounge')}>{room?'走回院子':'从正门进屋'}</button>}
      </div>}
        {live && !occupied && !editing && !room && !walking && !sitting && !selected && !onAir && nearby && <button className={styles.greeting} type="button" onClick={()=>choose(nearby)}>
          {people[nearby].name} · {nearby==='xiaoq'?'要去池边走走吗？':'你也在散步呀。'}
        </button>}
        {live && !occupied && !editing && !sitting && !selected && <div className={styles.pad} aria-label="走动控制">
        {controls.map(([key,label,Icon])=><button type="button" key={key} title={label} aria-label={label}
          onPointerDown={e=>{
            e.preventDefault();
            canvas.current?.focus({preventScroll:true});
            e.currentTarget.setPointerCapture(e.pointerId);
            engine.current?.tap(key);
            engine.current?.down(key);
          }}
          onLostPointerCapture={()=>engine.current?.up(key)}
          onPointerUp={()=>engine.current?.up(key)} onPointerCancel={()=>engine.current?.up(key)}
          onClick={e=>{ if(!e.detail) engine.current?.tap(key); }}>
          <Icon size={19}/></button>)}
      </div>}
      {view==='overview' && !failed && <>
        <button type="button" className={styles.path} onClick={()=>change('yard')}>{room?'回到现场':'进院子'}</button>
        <button type="button" className={styles.window} onClick={()=>change('desk')}>去窗边</button>
      </>}
      {view==='desk' && !failed && <>
        <button type="button" aria-label="和咖啡杯打招呼" disabled={onAir} className={styles.mug} onClick={()=>choose('coffee')}><span>咖啡杯</span></button>
        {!selected && !connected && deskPanel && <button type="button" className={styles.notebook} ref={notebookRef} onClick={()=>{
          deskPanel.focus({preventScroll:true});
          deskPanel.scrollIntoView?.({block:'center'});
        }}><BookOpen size={15}/>书桌活动</button>}
      </>}
    </div>
    {inviting && <div ref={setResultSlot}/>}
    {arrangements && <div className={styles.dock} hidden={editing||occupied}>
      {activityError && !plan && <p role="alert">{activityError}</p>}
      <ActivityMenu data={arrangements} people={companions} locked={connected?.id}
        layout={layout} live={live} inRoom={!!room} begin={begin}
        arrange={()=>{design({kind:'bench'});home.current?.scrollIntoView?.({block:'start'});}}
        unavailable={walking?'请先停下或等到达后再出发。':sitting?'请先从池边起身。':selected?'请先结束当前招呼。':chatting?'请先关闭对话。':''}/>
    </div>}
    {plan && <Together plan={plan} people={group} arrived={arrivals} phase={live && complete?phase:'blocked'}
      change={setPlan} chat={startChat}
      connected={!!connected} busy={!!editor?.busy} error={activityError} end={()=>void finish()}/>}
    {caller && (connected || ((live || view==='desk') && !editing && !chatting && (!sitting || seated))) &&
      <div className={styles.callBar} role="group" aria-label="和伙伴通话">
        {connected && <span ref={level} aria-hidden className={styles.callLevel}/>}
        <GardenCall key={caller.id} id={caller.id} moment={callMoment} party={callParty}
          tableMenu={inviting?{open:showCalls,change:setShowCalls}:undefined}
          name={caller.name}
          target={!connected && (!plan || group.length>1) && !selected && !guest
          ? <select aria-label="选择通话伙伴" value={caller.id} onChange={e=>{
              const value=e.target.value;
              setChoice(contacts.find(p=>String(p.id)===value)?.id);
            }}>
              {phoneBook.map(p=><option key={p.id} value={p.id}>{p.name}{contacts.some(q=>p!==q && p.name===q.name)?typeof p.id==='number'?' #'+p.id:' · 小院':''}</option>)}
            </select>
          : <strong>{caller.name}</strong>}
          onSpeaker={id=>{
            Object.assign(voice.current,{id:id??0,until:0,open:0,width:0});
            setSpeaker(id);
          }}
          onLock={active=>{
            setLocked(active?caller.id:undefined);
            if(active){setInvitation(undefined);setChoice(caller.id);}else {setOnAir(false);setTidying(false);setDeskStep(undefined);}
          }}
          onFocusScene={()=>{setSelected(null);canvas.current?.focus({preventScroll:true});}}
          onPhase={phase=>{
            Object.assign(voice.current,{id:caller.id,phase:phase??undefined,until:0,open:0,width:0});
            if(phase!=='speaking')setSpeaker(undefined);
            setOnAir(!!phase);
            if(!phase){setTidying(false);setDeskStep(undefined);}
          }}
          face={(open,width)=>{
            Object.assign(voice.current,{open,width,until:width?performance.now()+120:0});
            level.current?.style.setProperty('--level',String(open));
          }}
          typeInstead={()=>{
            if(inviting){setShowCalls(false);setInviting(false);setRelay(undefined);setTable(undefined);}
            if(typeof caller.id==='string'){if(!plan)choose(caller.id);return;}
            if(selected || draft || (sitting && guest?.id!==caller.id))back();
            setChatId(caller.id);
          }}/>
        {onAir && !occupied && !editing && (!tidying || view!=='desk') &&
          <button type="button" onClick={()=>{
            change('desk');setTidying(true);
            if(!sharedDesk)setDeskStep(old=>old??0);
          }}><BookOpen size={15}/>{tidying?'继续整理书桌':'一起整理书桌'}</button>}
      </div>}
    {onAir && connected && view==='desk' && tidying && <div className={styles.callDesk}>
      <CallDesk key={connected.id} name={connected.name} saved={sharedDesk} step={deskStep} onStep={setDeskStep}/>
    </div>}
    {inviting && <YardMahjong announce={announce} resultSlot={resultSlot} initial={invitedSeats} relay={setRelay} people={walkers} scope={editor?editor.space.owner_id+':'+editor.space.id:undefined}
      visible={live && (inFrame||tablePhase==='seated')} connected={!!connected} table={table} phase={live?tablePhase:'blocked'}
      publish={next=>{
        if(!next){setShowCalls(false);setInviting(false);setRelay(undefined);}
        if(next&&!table)setTablePhase('walking');
        if(next && (!table || next.closeUp!==table.closeUp)){
          home.current?.scrollIntoView?.({block:'start'});
        }
        setTable(next);
      }}/>}
    {live && !occupied && !editing && !room && !walking && !sitting && !selected && !chatting &&
      <div className={styles.line}><button type="button" className={styles.primary} onClick={()=>inviteTable()}>打麻将</button>
        {editor?.space.world?.leisure?.activity==='mahjong' && <span>住处已安排麻将，可以邀请伙伴入座。</span>}</div>}
    {editing && <GardenArrange live={live} editor={editor} layout={layout} draft={draft} choose={setDraft}/>}
    {live && !occupied && !editing && !sitting && !selected && <nav className={styles.routes} aria-label="走到房间">
      <span>走到</span>
      {roomIds.map(id=><button key={id} type="button" aria-pressed={area===id} onClick={()=>go(id)}>{rooms[id].name}</button>)}
    </nav>}
    {travelError && <p role="alert">{travelError}</p>}
    {live && !occupied && !editing && !room && !walking && !selected && !sitting && walkers.length>0 &&
      <details className={styles.plans}>
        <summary>约伙伴一起进屋</summary>
        {walkers.map(p=><div key={p.id} className={styles.line}>
          <strong>{p.name}</strong>
          <button type="button" onClick={()=>join(p.id,'kitchen')}>一起做早餐</button>
          <button type="button" onClick={()=>join(p.id,'lounge')}>一起看书</button>
        </div>)}
      </details>}
    {visit && typeof visit.id==='number' && !helper && !sitting && live && !editing &&
      <div className={styles.line}><span>和{partner}去{rooms[visit.room].name}</span>
        {!walking && <button type="button" onClick={()=>go(visit.room)}>继续同行</button>}
        <button type="button" onClick={endVisit}>取消分工</button>
      </div>}
    {live && !occupied && !editing && room && activity && !walking && !selected && <div className={styles.reply} aria-live="polite">
      <div><strong>{activity.activity}</strong><small>{helper?helper+' · 预设回应':'可以独自做，也可以和伙伴分工'}</small>
        <p>{step.shared && step.mine ? helper ? activity.finish : '完成啦。可以在这儿歇一会儿。'
          : helper ? paused && typeof visit?.id==='number' && !step.shared ? '伙伴已暂停，点上方继续走动。' : step.shared ? '我的部分好了，等你一起。' : '等我一下，'+activity.theirs+'。'
          : step.mine ? '你的部分做好了。要和谁一起完成？' : '点'+activity.object+'可以'+activity.mine+'。'}</p>
      </div>
      {!step.mine && <button type="button" onClick={()=>{
        go(room);setProgress({...progress,[room]:{...step,mine:true}});
      }}>{activity.mine}</button>}
      {!helper && !step.shared && <>
        {(['xiaoq','tao'] as const).map(id=><button type="button" key={id} onClick={()=>{go(room);join(id);}}>和{people[id].name}一起</button>)}
        {walkers.map(p=><button type="button" key={p.id} onClick={()=>{go(room);join(p.id);}}>和{p.name}一起</button>)}
        <button type="button" onClick={()=>{go(room);setProgress({...progress,[room]:{mine:true,shared:true}});}}>自己做完</button>
      </>}
      {step.mine && step.shared && (room==='lounge' || room==='kitchen') &&
        (step.extra?<p>{room==='lounge'?'书签夹好了。下次我们接着读。':'鸡蛋吐司做好了，趁热吃吧。'}</p>:
          <>
          {room==='lounge' && <p className={styles.reading}>《池边的信》<br/>“风把一片叶子送到池中央。鱼在背面写了个泡泡，托风把回信送回来。”</p>}
          <button type="button" onClick={()=>{
            if(typeof visit?.id==='number')speak(visit.id);
            setProgress({...progress,[room]:{...step,extra:true}});
          }}>{room==='lounge'?'读完这页，夹上书签':'煎蛋，放在吐司上'}</button></>)}
      {!connected && helper && typeof visit?.id==='number' && step.shared && step.mine &&
        <button type="button" onClick={()=>{if(typeof visit.id==='number') startChat(visit.id);}}>聊聊刚才的事</button>}
      {(step.mine || helper || step.shared) && <button type="button" onClick={()=>{
        if(helper && visit){engine.current?.invite(visit.id,null);setVisit(null);}
        setProgress({...progress,[room]:{mine:false,shared:false}});
      }}>{step.mine && step.shared?'再来一次':helper?'取消分工':'重新开始'}</button>}
    </div>}
    {outside && !occupied && !editing && !sitting && !selected && <div className={styles.line}>
        {live && <span>点地面行走 · 拖动转头 · 点画面后可用 WASD</span>}
      {!room && editor && <button type="button" className={styles.primary} disabled={editor.busy}
        onClick={()=>design({})}><Trees size={16}/>布置小院</button>}
      {live && !room && <button type="button" onClick={()=>choose('pool')}><Waves size={16}/>去池边坐坐</button>}
      <button type="button" onClick={()=>change('desk')}><Coffee size={16}/>去窗边</button>
    </div>}
    {!outside && !selected && <div className={styles.line}>
      <button type="button" onClick={()=>change('yard')}><CornerUpLeft size={16}/>{room?'回到'+rooms[room].name:'回到院子'}</button></div>}
    {!onAir && !occupied && !editing && !sitting && (!room || !outside) && <div className={styles.names} role="group" aria-label="小院伙伴">
      <span>打个招呼{visit && !room ? " · "+partner+"在"+rooms[visit.room].name : ""}</span>
      {(Object.keys(people) as Friend[]).filter(id=>id==='coffee' || (!room && visit?.id!==id)).map(id=><button type="button" key={id} aria-pressed={selected===id}
        onClick={()=>choose(id)}>{people[id].name}</button>)}
    </div>}
    {(person || sitting) && <div className={styles.reply} ref={reply} aria-live="polite">
      <div><strong>{person?.name ?? (invited || chatting?guest?.name:'池边')}</strong>{invited && <small>池边 · 预设开场</small>}{person && <small>预设对话</small>}
        <p>{invited ? inviteLine : sitting ? tripText ?? (person ? '我们就在这儿坐一会儿吧。' : '坐在池边，看一会儿鱼。')
          : live && room ? answered ? '好，我们一起走。' : '我也在'+rooms[room].name+'。要去别处走走吗？'
          : answered ? person?.answer : person?.greeting}</p></div>
      {guest && !chatting && !connected && <>
        <button type="button" onClick={()=>startChat(guest.id)}>{invited?'接话':'和'+guest.name+'聊聊'}</button>
        <button type="button" aria-pressed={quiet} onClick={()=>{setQuiet(!quiet);speech.current.until=0;}}>{quiet?'可以说话了':'安静看鱼'}</button>
      </>}
      {guest && chatting && <button type="button" onClick={closeChat}>收起对话</button>}
      {!sitting && !answered && <button type="button" onClick={()=>setAnswered(true)}>
        {selected==='coffee'?'今天有点累':!room && selected==='tao'?'我也想知道':'好啊'}</button>}
      {!sitting && live && !room && <button type="button" onClick={toPond}>一起去池边</button>}
      <button type="button" onClick={back}>{!sitting?'回头见':onWay?'取消同行':pondPhase==='blocked'?'返回院子':'起身'}</button>
    </div>}
    {chatting && guest?.id===chatId && <div className={styles.pondChat}>
      <Suspense fallback={<Loading/>}><ResidentChat key={chatting.id} id={chatting.id} inGarden moment={moment}
        onSpeaking={()=>speak(chatting.id)} onChatChange={sentFromPond}/></Suspense>
    </div>}
    {outside && !occupied && !editing && !selected && !sitting && !connected && present.length>0 &&
      <div className={styles.residents} role="group" aria-label="和在场伙伴聊天">
        <span>{live?'点伙伴聊天':'在这里聊天'}</span>
        {present.map(p=><button type="button" key={p.id} onClick={()=>startChat(p.id)}>
          {p.name}{present.some(other=>other.id!==p.id && other.name===p.name)?' #'+p.id:''}
        </button>)}
      </div>}
    {children && <div className={styles.services} hidden={editing||occupied}>
      {children}
    </div>}
  </section>
    {chatting && !sitting && <Modal title={`和${chatting.name}聊聊`} close={closeChat}>
      <div className={styles.chat}>
        <Suspense fallback={<Loading/>}><ResidentChat key={chatting.id} id={chatting.id} inGarden moment={moment} onChatChange={onChatChange ?? editor?.refresh}/></Suspense>
      </div>
    </Modal>}
  </>;
}
