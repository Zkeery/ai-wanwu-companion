import {useEffect,useRef,useState} from 'react';
import type {LivingWorldState} from '@/lib/contracts';
import type {YardLayout} from '@/lib/garden-layout';
import {labels,type Activity} from '@/lib/garden-activity-labels';
import type {Outing,Phase} from '@/lib/garden-activity';
import styles from './garden-home.module.css';

export type Arrangements={
  world:LivingWorldState; disabled:boolean;
  save:(command:Record<string,unknown>)=>Promise<boolean>;
};
type Contact={id:Outing['id'];name:string};
export const clearLeisure={action:'world_leisure',activity:null};
const leisure=['tea','television','bench','mahjong'];
const where={rest:'客厅沙发',sleep:'卧室',walk:'院子',observe:'鱼池',talk:'旁边聊聊',tea:'院里茶桌',television:'客厅沙发',bench:'长椅'};
const programs=['田园风景','趣味动画','乡村美食'];
const replies=['你来了。今天想聊点什么？','好呀，慢慢说，我在听。','那就一起安静一会儿吧。'];
export function ActivityMenu({data,people,locked,layout,live,unavailable,begin,arrange,inRoom}:{
  data:Arrangements;people:Contact[];locked?:string|number;layout?:YardLayout;live:boolean;
  unavailable:string;inRoom:boolean;begin:(kind:Activity,ids:Contact['id'][],bench?:Outing['bench'])=>void;
  arrange:()=>void;
}){
  const [choice,select]=useState<Contact['id'][]>();
  const [pending,setPending]=useState<Activity>();
  const submitting=useRef(false);
  const [seat,chooseSeat]=useState('');
  const [notice,show]=useState('');
  const {world,save,disabled}=data;
  const saved=world.leisure?.activity??world.activity;
  const benches=layout?[...layout.slots].filter(([,item])=>item.kind==='bench').map(([i,item])=>({
    point:layout.sites[i],id:'bench-'+item.id+'-0',
  })):[];
  const bench=benches.find(b=>b.id===(seat||world.leisure?.seat_id))??benches[0];
  const caller=people.find(p=>p.id===locked);
  const chosen=(choice??people.slice(0,1).map(p=>p.id)).filter(id=>people.some(p=>p.id===id));
  const ids=caller?[caller.id,...chosen.filter(id=>id!==locked)].slice(0,3):chosen;
  const selection=ids.join(',');
  const toggle=(id:Contact['id'])=>{
    show('');
    select(ids.includes(id)?ids.filter(i=>i!==id):[...ids,id]);
  };
  const reason=unavailable || (locked==='coffee'?'先结束窗边通话，再邀请同行伙伴。':'');
  // Recheck after an asynchronous save. A call or another scene control
  // may have taken over while the versioned command was in flight.
  const latest=useRef({begin,live,reason,selection});
  useEffect(()=>{latest.current={begin,live,reason,selection};});
  async function start(kind:Activity,resume=false){
    show('');
    if(kind==='mahjong' && inRoom){show('麻将桌在院里，请先走回院子。');return;}
    const chosen=resume?benches.find(b=>b.id===world.leisure?.seat_id):bench;
    if(kind==='bench' && !chosen){show('请先在院子里摆放一张长椅。');return;}
    const command=leisure.includes(kind)?{action:'world_leisure',activity:kind,station_version:1,
      ...(kind==='bench'?{seat_id:chosen?.id}:kind==='tea'?{seat_id:'tea-1'}:{})}
      :{action:'world_activity',activity:kind};
    if(submitting.current || !ids.length)return;
    if(!resume){
      submitting.current=true;
      setPending(kind);
      try{
        if(!await save(command)){show('安排未确认，暂时没有出发。');return;}
      }catch{show('保存失败，还没有出发，请重试。');return;}
      finally{submitting.current=false;setPending(undefined);}
    }
    const current=latest.current;
    if(!current.live || current.reason || current.selection!==selection){show('已保存安排。回到可行走的院子后，点继续一起出发。');return;}
    current.begin(kind,ids,chosen?.point);
  }
  const busy=disabled||!!pending;
  const cannotStart=busy || !!reason || !ids.length;
  return <details className={styles.activityMenu} onToggle={e=>{
    if(e.currentTarget.open){
      const section=e.currentTarget.closest('section');
      if(section && section.getBoundingClientRect().top<0)section.scrollIntoView?.({block:'start'});
      else e.currentTarget.scrollIntoView?.({block:'nearest'});
    }
  }}>
    <summary><strong>住处活动 · {labels[saved]}</strong><span>已选 {ids.length} / 3 位</span></summary>
    <div className={styles.pickRow}>
      <div role="group" aria-label="同行伙伴" className={styles.party}>
        {people.map(p=>{
          const selected=ids.includes(p.id);
          const label=p.name+(people.some(q=>q.id!==p.id && q.name===p.name)?' #'+p.id:'');
          return <button type="button" key={p.id} aria-pressed={selected} aria-label={'邀请'+label}
            disabled={busy || p.id===locked || (!selected && ids.length===3)} onClick={()=>toggle(p.id)}>
            {selected?'✓ ':''}{label}{p.id===locked?' · 通话中':''}</button>;
        })}
      </div>
      {benches.length>1 && <label>长椅 <select value={bench?.id} onChange={e=>chooseSeat(e.target.value)}>
        {benches.map(b=><option value={b.id} key={b.id}>{b.point.name}</option>)}</select></label>}
      <button type="button" disabled={cannotStart||!live} onClick={()=>void start(saved,true)}>继续{labels[saved]}</button>
    </div>
    <p role="status">{pending?'正在安排'+labels[pending]+'…':reason || (!live?'当前只能保存安排，进入可行走的院子后可继续。':
      !ids.length?'请先选一位同行伙伴。':ids.length===3?'已选满三位，取消勾选即可换人。':world.leisure?'可多选伙伴。「继续」会按已保存的安排从头开始。':'可多选伙伴，点活动一起出发。')}</p>
    <div className={styles.actions}>
      {(Object.keys(labels) as Activity[]).map(kind=><button type="button" key={kind} disabled={cannotStart}
        onClick={()=>void start(kind)}>{labels[kind]}</button>)}
      {world.leisure && <button type="button" disabled={busy}
        onClick={async()=>{if(await save(clearLeisure))show('已结束休闲，恢复之前的安排。');}}>结束休闲</button>}
    </div>
    {notice && <div role="status">{notice}
      {notice.includes('摆放') && live && !inRoom && !disabled && <button type="button" onClick={arrange}>去布置长椅</button>}
    </div>}
  </details>;
}

export function Together({plan,people,arrived,phase,change,chat,end,busy,error,connected}:{
  plan:Outing;people:Contact[];arrived:Contact['id'][];phase:Phase;change:(next:Outing)=>void;chat:(id:number)=>void;end:()=>void;
  busy:boolean;error:string;connected:boolean;
}){
  const {kind,cue,paused}=plan;
  const active=phase==='active',fixed=people.filter(p=>typeof p.id==='string');
  const name=people.map(p=>p.name).join('、');
  const waiting=people.filter(p=>!arrived.includes(p.id)).map(p=>p.name);
  const progress=people.length>1?(waiting.length?' · '+arrived.length+'/'+people.length+' 已到，'+waiting.join('、')+'在路上':' · 伙伴已到齐'):'';
  const extra=people.length===3?(kind==='bench'?'已加座。':kind==='sleep'?'已铺好床边睡垫。':''):'';
  const action={
    rest:cue%2?'调暗灯光':'打开落地灯', sleep:cue%2?'关灯':'开灯', walk:paused?'继续散步':'停下来看看',
    observe:cue%2?'抬头看看':'凑近看鱼', talk:'',tea:['我来倒茶','一起碰杯','喝一口','再添些茶'][cue%4],television:'换台',bench:cue%2?'看看伙伴':'看看院子',
  }[kind];
  const line={
    rest:'靠着沙发，歇一会儿。',sleep:cue%2?'床头灯亮着。':'灯暗了，晚安。',walk:paused?'在这里歇一歇。':'沿着院里的小路走一圈。',
    observe:cue%2?'鱼游到睡莲下面了。':'一起看看水面。',talk:fixed.length?fixed.map(p=>p.name).join('、')+' · 预设回应 · '+replies[cue]:'想说点什么？',
    tea:['桌上已摆好 '+(people.length+1)+' 只杯子。','茶倒好了。','碰个杯吧。','慢慢喝，不着急。'][cue%4],television:'正在看 · '+programs[cue%3],bench:'并肩坐一会儿。',
  }[kind];
  return <div className={styles.together}>
    <div role="status"><strong>{name} · {labels[kind]}</strong> {phase==='blocked'?'没能到达，请检查位置和通路。':
      plan.leaving?'正在离开…':paused?'停在这里等你。':active?line+extra:'一起去'+where[kind]+'…'+progress}</div>
    <div className={styles.arrange}>
      {(active || phase==='walking') && !plan.leaving && <>
        {active && action && kind!=='walk' && <button type="button" onClick={()=>change({...plan,cue:kind==='tea' && cue===3?1:cue+1})}>{action}</button>}
        {(kind==='walk'||!active) && <button type="button" onClick={()=>change({...plan,paused:!paused})}>{kind==='walk'?action:paused?'继续同行':'暂停同行'}</button>}
        {active && kind==='talk' && fixed.length>0 && [1,2].map(i=><button type="button" key={i}
          onClick={()=>change({...plan,cue:i})}>{i===1?'今天有件开心的事':'有点累了'}</button>)}
        {active && !connected && people.map(({id,name})=>typeof id==='number' &&
          <button key={id} type="button" onClick={()=>chat(id)}>和{name}聊聊</button>)}
      </>}
      <button type="button" disabled={busy||!!plan.leaving} onClick={end}>{phase==='blocked'?'返回':!active?'取消同行':
        kind==='sleep'?'起床':leisure.includes(kind)?'结束休闲':kind==='rest'?'起身':'结束'+labels[kind]}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
