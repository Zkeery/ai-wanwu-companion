import { useState } from 'react';
import { Archive, ArrowLeft, Check, Move, RotateCcw } from 'lucide-react';
import { availableSites, placement, placementIssue, previewSite, sparePosition, type YardCommand, type YardDraft, type YardEditor, type YardLayout } from '@/lib/garden-layout';
import TreeGrowthCard from './tree-growth';
import { kindMeta, sceneKinds } from '@/lib/living-ui';
import styles from './garden-home.module.css';

export default function GardenArrange({editor,layout,draft,choose,live}:{
  live:boolean; editor:YardEditor; layout:YardLayout; draft:YardDraft; choose:(next:YardDraft|null)=>void;
}) {
  const [note,setNote]=useState('');
  const {space,busy,uncertain,error}=editor;
  const locked=busy || uncertain;
  const placed=space.items.filter(i=>!i.stored);
  const positions=new Map(Array.from(layout.slots,([slot,i])=>[i.id,layout.sites[slot]]));
  const trees=space.items.filter(i=>i.kind==='tree');
  function label(i:typeof space.items[number]) {
    if(i.kind!=='tree') return kindMeta[i.kind]?.name??i.kind;
    const stage=i.stage==='mature'?'已长成':i.stored?'成长暂停':i.growth_status==='needs_care'?'待照料':'成长中';
    return '小树 '+(trees.indexOf(i)+1)+' · '+stage;
  }
  const free=availableSites(layout,draft.kind,draft.id);
  const issue=placementIssue(layout,draft);
  const stored=space.items.filter(item=>item.stored);
  const item=space.items.find(i=>i.id===draft.id);
  const selected=item && positions.get(item.id);
  const site=previewSite(draft);
  const command=placement(space,layout,draft);
  const name=draft.kind?kindMeta[draft.kind].name:'';
  const next=(state:YardDraft|null)=>{setNote('');choose(state);};
  function preview(kind:string,id?:string) {
    const shortcuts=availableSites(layout,kind,id);
    const preferred=kind==='bench'?1:0;
    const slot=shortcuts.includes(preferred)?preferred:shortcuts[0];
    const current=id?positions.get(id):undefined;
    const point=current?{x:current.x,z:current.z}:slot===undefined?sparePosition(layout,kind,id):undefined;
    next({kind,id,stage:space.items.find(i=>i.id===id)?.stage,slot:point?undefined:slot,point});
  }
  async function save(action:YardCommand,message:string) {
    if(locked) return;
    setNote('');
    if(await editor.save(action)) {
      choose(action.action==='care'?{id:action.item_id}:{});
      setNote(message);
    }
  }
  return <div className={styles.design} role="region" tabIndex={-1} aria-label="布置写实小院">
    {draft.kind ? <>
      <div className={styles.choices}>
        <strong>{name}预览</strong>
        <select aria-label="摆放位置" disabled={locked} value={draft.slot??''} onChange={e=>next({...draft,point:undefined,slot:Number(e.target.value)})}>
          {draft.slot===undefined && <option disabled value="">{draft.point?'自选位置':'点草地选位置'}</option>}
          {free.map(index=><option key={index} value={index}>{layout.sites[index].name}</option>)}
        </select>
        <button type="button" disabled={locked} onClick={()=>next(item && !item.stored?{id:draft.id}:{})}>取消</button>
        <button type="button" className={styles.primary} disabled={locked || !command} onClick={()=>{
          if(command && site) void save(command,name+'已放在'+site.name+'。');
        }}><Check size={16}/>{item?'确认位置':draft.kind==='tree'?'确认种下':'确认摆放'}</button>
      </div>
      {site && <div className={styles.choices} role="group" aria-label="移动物件">
        <span>微调位置</span>
        {([['左',-1,0,'←'],['上',0,-1,'↑'],['下',0,1,'↓'],['右',1,0,'→']] as const).map(([dir,x,z,icon])=>{
          const point={x:site.x+x*.12,z:site.z+z*.1};
          return <button type="button" disabled={locked || Math.abs(point.x)>6 || Math.abs(point.z)>5}
            key={dir} aria-label={'向'+dir+'移动'} onClick={()=>next({...draft,slot:undefined,point})}>{icon}</button>;
        })}
        {!live && <span>横向 {Math.round(site.coords.x*100)}% · 纵向 {Math.round(site.coords.y*100)}%</span>}
      </div>}
      <p role="status" className={issue?styles.invalid:undefined}>{issue || (live?'点浅绿色区域或拖动物件，白圈可快速定位。':'选择位置或用方向按钮微调。')+'确认后才保存。'}</p>
    </> : item && !item.stored ? <>
      <div className={styles.choices}>
        <button type="button" disabled={busy} onClick={()=>next({})}><ArrowLeft size={15}/>返回</button>
        <strong>{label(item)} · {selected?.name??'待选位置'}</strong>
        <button type="button" disabled={locked} onClick={()=>preview(item.kind,item.id)}><Move size={15}/>换位置</button>
        <button type="button" disabled={locked} onClick={()=>void save({action:'store',item_id:item.id},'已放入收纳。')}><Archive size={15}/>收起来</button>
      </div>
      {!selected && <p>这件物品还没有合适的空位，可以换位置或收起来。</p>}
      <TreeGrowthCard item={item} observedAt={space.observed_at} disabled={locked} refreshing={busy}
        careName="照料小树" onCare={()=>void save({action:'care',item_id:item.id},'已照料小树。')} onRefresh={editor.refresh}/>
    </> : <>
      <div className={styles.choices}>
        {sceneKinds.home.map(kind=><button type="button" disabled={locked} key={kind}
          onClick={()=>preview(kind)}>{kind==='tree'?'种树':kind==='bench'?'放长椅':kindMeta[kind].name}</button>)}
      </div>
      <p>已摆放 {placed.length} 件 · 收纳 {stored.length} 件{layout.overflow>0 && ' · '+layout.overflow+' 件待选位置，可在下方清单管理。'}</p>
      <div className={styles.choices}>
        {placed.length>0 && <select aria-label="管理小院物件" value="" disabled={locked} onChange={e=>next({id:e.target.value})}>
          <option value="">管理物件 · {placed.length} 件</option>
          {placed.map((obj,index)=><option key={obj.id} value={obj.id}>{index+1}. {label(obj)} · {positions.get(obj.id)?.name??'待选位置'}</option>)}
        </select>}
        {stored.length>0 && <select aria-label="从收纳中摆回" value="" disabled={locked} onChange={e=>{
          const obj=stored.find(o=>o.id===e.target.value);
          if(obj) preview(obj.kind,obj.id);
        }}>
          <option value="">摆回收纳 · {stored.length} 件</option>
          {stored.map((obj,i)=><option key={obj.id} value={obj.id}>{label(obj)} · {i+1}</option>)}
        </select>}
        {space.can_undo && <button type="button" disabled={locked} onClick={()=>void save({action:'undo'},'已撤销上次布置。')}><RotateCcw size={14}/>撤销上次布置</button>}
      </div>
    </>}
    {!draft.kind && (!item || item.stored) && stored.length>0 &&
      <details className={styles.storage} key={item?.id??'all'} open={!!item?.stored}>
        <summary>收纳区 · {stored.length} 件</summary>
        {stored.map(obj=><div key={obj.id}>
          <div className={styles.choices}><strong>{label(obj)}</strong>
            <button type="button" disabled={locked} onClick={()=>preview(obj.kind,obj.id)}>摆出</button></div>
          {obj.kind==='tree' && <details open={item?.id===obj.id}><summary>查看成长详情</summary>
            <TreeGrowthCard item={obj} observedAt={space.observed_at}/></details>}
        </div>)}
      </details>}
    {busy ? <p role="status">正在更新小院…</p> : (error || uncertain) ? <p role="alert">{error} 请核对后再操作。
      <button type="button" onClick={()=>void editor.refresh()}>核对布置</button></p>
      : note && <p role="status">{note}</p>}
  </div>;
}
