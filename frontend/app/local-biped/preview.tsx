'use client';

import { useEffect, useRef, useState } from 'react';
import { studio } from '@/lib/biped-studio';
import { readBiped } from '@/lib/biped-design';
import examples from './examples.json';
import styles from './studio.module.css';

const angles=[['正面',0],['左侧',Math.PI/2],['背面',Math.PI],['右侧',-Math.PI/2],['斜侧',.52]] as const;

export default function Preview(){
  const [index,choose]=useState(0);
  const sample=examples[index];
  const canvas=useRef<HTMLCanvasElement>(null);
  const stage=useRef<ReturnType<typeof studio>|null>(null);
  const [action,setAction]=useState('准备中');
  const [view,setView]=useState('斜侧');
  const [playing,setPlaying]=useState(false);
  const [bones,setBones]=useState(false);
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      try {
        const design=readBiped(sample.design);
        if(!design)throw Error('无效造型');
        stage.current=studio(canvas.current!,setAction,design);
      }
      catch {setAction('预览启动失败，请检查 WebGL 2 后刷新');}
    });
    return ()=>{cancelAnimationFrame(frame);stage.current?.dispose();stage.current=null;};
  },[sample]);
  return <main className={styles.shell}>
    <header><div><small>万物伙伴　/　三维伙伴预览</small><h1>{sample.name} · {sample.features}</h1></div>
      <span>{action}</span></header>
    <div className={styles.tools} role="group" aria-label="选择物品">
      {examples.map(({name},i)=><button type="button" key={name} aria-pressed={i===index}
        onClick={()=>{
          if(index===i)return;
          setAction('准备中');setView('斜侧');setPlaying(false);setBones(false);choose(i);
        }}>{name}</button>)}
    </div>
    <canvas ref={canvas} aria-label={sample.name+'双足三维预览'}/>
    <fieldset className={styles.tools} disabled={action==='准备中'||action.includes('失败')}>
      <div>{angles.map(([label,angle])=><button type="button" key={label} aria-pressed={view===label}
        onClick={()=>{stage.current?.view(angle);setView(label);setPlaying(false);}}>{label}</button>)}</div>
      <div>
        <button type="button" aria-pressed={bones} onClick={()=>{stage.current?.bones(!bones);setBones(!bones);}}>骨架</button>
        <button type="button" onClick={()=>{stage.current?.run(true,true);setPlaying(true);}}>重播</button>
        <button type="button" className={styles.play} onClick={()=>{stage.current?.run(!playing);setPlaying(!playing);}}>
          {playing?'暂停':action==='已暂停'?'继续':'开始走动'}</button>
      </div>
    </fieldset>
    <p>选角度看站姿，再开始走动。伙伴沿小院的路线算法往返，停稳后换脚转身。样本取自本地生成规则，未读取个人相册。</p>
  </main>;
}
