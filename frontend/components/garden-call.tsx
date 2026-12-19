'use client';

import {OfflineYard} from './yard-trial-status';
import {type ReactNode,useContext,useLayoutEffect,useEffect, useRef, useState} from 'react';
import {Phone,PhoneOff} from 'lucide-react';
import {request} from '@/lib/api';
import {getToken} from '@/lib/auth';
import {object} from '@/lib/contracts';
import {callPath,yardCall,readVoices,type CallVoice,type CallPhase,type CallTarget} from '@/lib/yard-call';
import type {CallMoment} from '@/lib/yard-call';
import type {CallParty} from '@/lib/yard-group';
import styles from './garden-home.module.css';

function VoiceList({id,party}:{id:CallTarget;party?:CallParty}){
  const [rows,setRows]=useState<CallVoice[]>([]);
  const [hint,setHint]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function load(){
    if(pending.current)return;
    if(rows.length){setRows([]);return;}
    const controller=new AbortController();
    const account=getToken();
    pending.current=controller;
    const ids=party?.people.map(p=>p.id)??[id];
    setHint('正在查看…');
    try{
      const result=object(await request(callPath(id,!!party)+'/voices',{
        method:'POST',signal:controller.signal,body:party?JSON.stringify({members:ids}):undefined,
      }));
      if(controller.signal.aborted || getToken()!==account)return;
      setRows(readVoices(result.voices,ids));
      setHint('');
    }catch{
      if(!controller.signal.aborted)setHint('暂时无法查看音色，请稍后再试。');
    }finally{pending.current=null;}
  }
  return <>
    <button type="button" aria-expanded={!!rows.length} onClick={()=>void load()}>
      {rows.length?'收起音色':'查看音色'}
    </button>
    {hint && <small role="status">{hint}</small>}
    {!!rows.length && <p role="status">{rows.map(row=>{
      const name=party?.people.find(p=>p.id===row.id)?.name;
      return (name?name+' · ':'')+row.voice+'（'+row.style+'）';
    }).join('　')}</p>}
  </>;
}

export default function GardenCall({id,moment,face,typeInstead,onLock,onPhase,onFocusScene,party,onSpeaker,name,target,tableMenu}:{
  name?:string;target?:ReactNode;tableMenu?:{open:boolean;change:(value:boolean)=>void};
  party?:CallParty;onSpeaker?:(speaker?:CallTarget)=>void;
  onLock?:(locked:boolean)=>void;onPhase?:(phase:CallPhase|null)=>void;onFocusScene?:()=>void;
  id:CallTarget;moment:CallMoment;face:(open:number,width:number)=>void;typeInstead:()=>void;
}){
  const [state,setState]=useState<'closed'|'checking'|'active'|'ended'>('closed');
  const offline = useContext(OfflineYard);
  const [message,setMessage]=useState('');
  const [muted,setMuted]=useState(false);
  const [times,setTimes]=useState<number[]>([]);
  const location=useRef({moment,party});
  const groupKey=useRef<string|undefined>(undefined);
  const [voices,setVoices]=useState<CallVoice[]>([]);
  const [groupNames,setGroupNames]=useState('');
  const names=party?.people.map(p=>p.name).join('、');
  const call=useRef<ReturnType<typeof yardCall>|null>(null);
  const checking=useRef<AbortController|null>(null);
  useEffect(()=>()=>{checking.current?.abort();call.current?.finish();},[]);
  useLayoutEffect(()=>{
    location.current={moment,party};
    if(groupKey.current && groupKey.current!==party?.key){
      groupKey.current=undefined;
      checking.current?.abort();
      checking.current=null;
      call.current?.finish('同行活动或成员已变化，已结束多人语音。');
      onLock?.(false);
      setState('ended');
      setMessage('同行活动或成员已变化，已结束多人语音。');
    }
  },[moment,party,onLock]);
  async function connect(group?:CallParty){
    if(call.current || checking.current)return;
    const controller=new AbortController(),account=getToken();
    checking.current=controller;onLock?.(true);
    groupKey.current=group?.key;setVoices([]);
    setGroupNames(group && names?names:'');
    setMessage('正在接通…');setState('checking');setTimes([]);setMuted(false);
    try{
      const result=object(await request(callPath(id,!!group),{signal:controller.signal}));
      if(controller.signal.aborted)return;
      if(document.hidden || getToken()!==account){
        setMessage('页面或登录状态已变化，未开启麦克风。');
        setState('ended');
        return;
      }
      if(result.available!==true){
        setMessage(result.used===true?
          (tableMenu?'通话试跑已使用，未开启麦克风。报牌不受影响。':'本次试跑已使用，未开启麦克风。'):
          '付费试跑暂未开放，未开启麦克风。');
        setState('ended');
        return;
      }
      setState('active');
      const waits:number[]=[];
      const playback=group && {
        members:group.people.map(p=>p.id),
        onSpeaker:(speaker?:CallTarget)=>{
          onSpeaker?.(speaker);
          const person=group.people.find(p=>p.id===speaker);
          setMessage(person?person.name+' 正在说话 · 可以插话':'在听');
        },
      };
      call.current=yardCall(id,()=>{
        if(!group)return location.current.moment;
        if(location.current.party?.key!==group.key)throw Error('activity changed');
        return location.current.party.moment;
      },setMessage,face,reason=>{
        groupKey.current=undefined;
        onPhase?.(null);onLock?.(false);
        call.current=null;setMessage(reason);setTimes(waits);setState('ended');
      },ms=>waits.push(ms),phase=>onPhase?.(phase),playback,setVoices);
      onFocusScene?.();
      void call.current.start();
    }catch{
      if(!controller.signal.aborted){
        setMessage('无法核对通话授权，未开启麦克风。');
        setState('ended');
      }
    }finally{
      if(checking.current===controller){
        checking.current=null;
        if(!call.current){groupKey.current=undefined;onLock?.(false);}
      }
    }
  }
  function close(){
    groupKey.current=undefined;checking.current?.abort();checking.current=null;
    call.current?.finish();onLock?.(false);setState('closed');tableMenu?.change(false);
  }
  // Production does not mount the local paid call trial or its voice lookup routes.
  if(process.env.NODE_ENV==='production' && process.env.NEXT_PUBLIC_YARD_TRIAL!=='true'){
    return <div className={styles.phone}>
      <small>此站暂未开放实时通话。</small>
      {typeof id==='number' && <button type="button" onClick={typeInstead}>改用文字</button>}
    </div>;
  }
  const menu=tableMenu && <button type="button" className={styles.toggleCalls}
    aria-expanded={tableMenu.open} onClick={()=>tableMenu.change(!tableMenu.open)}>
    <Phone size={15}/>{tableMenu.open?'收起通话选项':'通话选项'}
  </button>;
  if(state==='closed' && tableMenu && !tableMenu.open)return <div className={styles.phone}>
    {menu}<small>听报牌不用开麦</small>
  </div>;
  if(state==='closed' && offline)return <div className={styles.phone}>
    {menu}{target && <label>选择伙伴 {target}</label>}
    <small>离线体验未开放{party?'多人语音和单独通话':'语音通话'}，不会开启麦克风。</small>
    <VoiceList key={party?.key??id} id={id} party={party}/>
    {typeof id==='number' && <button type="button" onClick={typeInstead}>改用文字</button>}
  </div>;
  if(state==='closed')return <div className={styles.phone}>
    {menu}
    {party && <div className={styles.dialRow}>
      <span>和{names}一起聊</span>
      <button type="button" onClick={()=>void connect(party)}><Phone size={15}/>一起语音</button>
    </div>}
    <div className={styles.dialRow}>
      {target && <label>{party?'单聊对象':'通话对象'}{target}</label>}
      <button type="button" onClick={()=>void connect()}><Phone size={15}/>{party?'单独通话':'语音通话'}</button>
    </div>
    <VoiceList key={party?.key??id} id={id} party={party}/>
    <small>通话按钮点击即申请开麦 · 单人和多人共用 1 通 · 90 秒、最多 3 轮 · 预留上限 3.62 元</small>
    <details><summary>通话与隐私</summary>
      {party && <p>一起语音会向 Qwen 提供上述伙伴的设定和当前活动。结束活动或成员变化会挂断，未加入的伙伴不会参与。</p>}
      <p>限 1 通。接通后自动收音，切到其他标签页或挂断会结束本次机会。每轮最多一次文字请求，每位发言伙伴各用一条合成连接，全程最多 3 次文字请求和 9 条合成连接。查看音色不开麦、不合成。</p>
      <p>根据原始性格和物品特征匹配声音，优先沿用兼容的已存音色。同行音色相同时临时区分，不改原设置。</p>
      <p>原声在本机识别。转写、伙伴设定和场景发给 Qwen（maas-api.antdigital.com），回复文字发给百炼（dashscope.aliyuncs.com）。通话不写入聊天记录，服务方留存待核实。</p>
    </details>
  </div>;
  return <div className={styles.phone}>
    {state!=='ended' && !voices.length && <small>{groupNames?'一起语音 · '+groupNames:name}</small>}
    {state==='active' && !!voices.length && <small>{voices.map(row=>{
      const name=groupNames && party?.people.find(p=>p.id===row.id)?.name;
      return name?name+' · '+row.voice:row.voice+' · '+row.style;
    }).join('　')}</small>}
    <strong role="status">{state==='active' && muted?'麦克风已静音 · ':''}{message}</strong>
    {state==='active'?<>
      <button type="button" aria-pressed={muted} onClick={()=>{call.current?.mute(!muted);setMuted(!muted);onFocusScene?.();}}>{muted?'取消静音':'静音'}</button>
      <button type="button" onClick={()=>call.current?.finish()}><PhoneOff size={16}/>挂断</button>
    </>:<>
      {times.length>0 && <p>从说完到开始播放约 {times.map(ms=>(ms/1000).toFixed(2)).join('、')} 秒</p>}
      <button type="button" onClick={close}>{state==='checking'?'取消':'收起'}</button>
    </>}
    {(!groupNames || typeof id==='number') && (!tableMenu || state==='active') && <button type="button" onClick={()=>{close();typeInstead();}}>{typeof id==='number'?(groupNames && name?'和'+name+'文字聊天':'改用文字'):'回到预设对话'}</button>}
  </div>;
}
