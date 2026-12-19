'use client';

import {useEffect, useRef, useState} from 'react';
import {getToken} from '@/lib/auth';
import {deskApi, samePartner, type DeskState, type Partner} from '@/lib/desk-tidy';
import {DeskBoard} from './desk-tidy';
import styles from './desk-tidy.module.css';

type Step=DeskState['step'];
type Props={
  name:string;
  saved?:{spaceId:string; partner:Partner};
  step?:Step;
  onStep:(step?:Step)=>void;
};

// Private homes and fixed friends have no shared desk identity. Keep their
// progress in the mounted call only. Never bind them to a different resident.
export default function CallDesk({name,saved,step,onStep}:Props){
  const [session]=useState(getToken);
  const [selected,select]=useState<'散纸'|'书'|null>(null);
  const [hint,setHint]=useState('');
  const [busy,setBusy]=useState(!!saved);
  const [problem,setProblem]=useState('');
  const [reload,refresh]=useState(0);
  const revision=useRef<number|null>(null);
  const job=useRef<AbortController|null>(null);
  const space=saved?.spaceId,id=saved?.partner.id,created=saved?.partner.created_at;
  useEffect(()=>{
    if(!space || !id || !created)return;
    const request=new AbortController();
    job.current=request;
    const current=()=>!request.signal.aborted && getToken()===session;
    onStep(undefined);
    deskApi.read(space,request.signal).then(state=>{
      if(!current())return;
      if(state.partner && !samePartner(state.partner,{id,created_at:created})){
        setProblem('这张书桌已有另一位伙伴的进度。请到原书桌活动查看，进度没有改变。');
        return;
      }
      revision.current=state.revision;
      onStep(state.step);
    }).catch(()=>{if(current())setProblem('暂时无法核对进度，请重试。');})
      .finally(()=>{if(current()){job.current=null;setBusy(false);}});
    return ()=>{request.abort();job.current?.abort();};
  },[space,id,created,session,reload,onStep]);

  async function move(next:Step){
    if(job.current || getToken()!==session)return;
    select(null);setHint('');
    if(!saved){onStep(next);return;}
    if(revision.current===null || !session)return;
    const request=new AbortController();
    job.current=request;
    setBusy(true);
    try{
      const state=await deskApi.save(saved.spaceId,request.signal,next===1?'paper':next===2?'book':'restart',
        revision.current,next?saved.partner:null);
      if(request.signal.aborted || getToken()!==session)return;
      revision.current=state.revision;
      onStep(state.step);
    }catch{
      if(!request.signal.aborted && getToken()===session){
        onStep(undefined);
        setProblem('保存结果待核对，请重新读取进度。');
      }
    }finally{
      if(!request.signal.aborted){job.current=null;setBusy(false);}
    }
  }
  const done=step===2;
  return <section className={styles.task} aria-label="通话中整理书桌">
    <div className={styles.tip} role="status">
      <strong>和{name}整理书桌</strong>
      <b>{saved?'共同书桌 · 自动保存':'仅本通有效 · 不保存'}</b>
      <span>{busy?'正在核对进度…':problem || hint || (done?'桌面腾出来了！可以聊聊下一件想做的事。':
        selected?'接着点'+(selected==='书'?'桌角':'文件夹')+'。':step?'纸收好了，点书，再点桌角。':'点散纸，再点文件夹。')}</span>
    </div>
    {problem?<button type="button" className={styles.link} onClick={()=>{
      setProblem('');setBusy(true);refresh(n=>n+1);
    }}>重新核对</button>:step!==undefined && <>
      <DeskBoard selected={selected} placed={{散纸:step>0,书:done}} busy={busy}
        locked={done || busy} result={done?saved?'已记入生活记录':'两件都归位了':undefined}
        pick={item=>{
          if(!step && item==='书'){setHint('先收好散纸，再搬书。');return;}
          setHint('');select(item===selected?null:item);
        }}
        place={target=>{
          if(!selected){setHint('先选要收拾的物件。');return;}
          if(target!==(step?'桌角':'文件夹')){setHint(step?'书放在桌角。':'散纸放进文件夹。');return;}
          void move(step?2:1);
        }}/>
      {done && <button type="button" disabled={busy} className={styles.link}
        onClick={()=>void move(0)}>再整理一次</button>}
    </>}
  </section>;
}
