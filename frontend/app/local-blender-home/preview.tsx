'use client';

import { useEffect, useRef, useState } from 'react';
import { createLivingWorld } from '@/lib/living-world-engine';
import { parseGathering, type Gathering } from '@/lib/gatherings';
import shape from '@/tests/fixtures/floor-live-restore-shape-20261025.json';
import styles from '@/components/shared-living-world-3d.module.css';

type World = ReturnType<typeof createLivingWorld>;
function sample(): Gathering {
  const group = parseGathering(structuredClone(shape.group));
  group.id = 'synthetic-blender-home-pilot';
  group.title = '小缺的家园';
  group.items = [];
  group.companions = [{ ...group.companions[0], id: 16, owner_id: group.me, name: '小缺',
    area: 'outdoor', activity: 'observe', x: .53, y: .56, leisure: undefined, courtyard_figure: 'ready' }];
  return group;
}

export default function BlenderHomePreview() {
  const host = useRef<HTMLDivElement>(null), labels = useRef<HTMLDivElement>(null), world = useRef<World | null>(null);
  const group = useRef<Gathering | null>(null);
  const [area, setArea] = useState('院子'), [error, setError] = useState(''), [walking, setWalking] = useState(false);
  const [ready, setReady] = useState(false);
  const [doorOpen, setDoorOpen] = useState(false), [roomOpen, setRoomOpen] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development' || !host.current || !labels.current) return;
    const data = sample(); group.current = data;
    try {
      const w = createLivingWorld(host.current, labels.current, data, id => { w.update(data, id); w.reset(); for(let i=0;i<3;i++)w.zoom(.85); }, (id, open, source) => {
        if (id === 'home-main-entry-door') {
          setDoorOpen(open);
          const current = world.current;
          if (open && source === 'manual' && current) { current.setHouseView('interior'); current.update(data, null, 'indoor'); setArea('客厅'); }
        }
        if (id === 'home-room-connection-door') setRoomOpen(open);
      }, { realistic: true, cartoonScene: true, localReferenceVilla: true, localRoomTransitions: true,
        localCompanionDoors: true, localLeisurePreview: true, localBlenderHome: true,
        onFloorVisitChange: visit => { if (host.current) host.current.dataset.sampleFloor = visit?.phase ?? 'idle'; } });
      world.current = w; w.setHouseView('exterior'); w.setMotion(false); w.zoom(1.32);
      queueMicrotask(() => setReady(true));
      return () => { world.current = null; w.dispose(); };
    } catch (e) { queueMicrotask(() => setError(String(e))); }
  }, []);
  function show(next: string) {
    const w = world.current, g = group.current; if (!w || !g) return;
    setArea(next); w.setUpperFloorView(false);
    if (next === '院子') { w.setHouseView('exterior'); w.update(g, null, 'overview'); w.reset(); w.zoom(1.32); }
    else { w.setHouseView('interior'); w.update(g, null, next === '客厅' ? 'indoor' : 'bedroom'); if (next === '二楼') w.setUpperFloorView(true); }
  }
  function walk(up: boolean) {
    const w = world.current; if (!w) return;
    const accepted = w.requestFloorVisit(16, up);
    if (!accepted) { setError('楼梯旅程未通过校验，保留原位置'); return; }
    setError(''); setWalking(true); w.setDoorOpen('home-main-entry-door', true); w.setDoorOpen('home-room-connection-door', true); w.setMotion(true);
  }
  function yardWalk() {
    const w = world.current, data = group.current; if (!w || !data) return;
    const visit = w.getFloorVisit(16);
    if (visit && visit.phase !== 'returned') { setError('请先让小缺返回一楼，再看庭院走动。'); return; }
    data.companions = data.companions.map(c => ({ ...c, activity: 'walk' }));
    show('院子'); w.update(data, null, 'overview'); w.setMotion(true); setWalking(true); setError('');
  }
  return <main style={{ maxWidth: 1360, margin: '0 auto', padding: '26px 28px 110px' }}>
    <header style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
      <div><p style={{ margin: 0, fontSize: 13, letterSpacing: 2, color: '#56745f' }}>万物伙伴 · 家庭庭院</p>
        <h1 style={{ margin: '6px 0', fontSize: 28 }}>小缺的暖色小屋</h1></div>
      <p style={{ fontSize: 13, color: '#607264', maxWidth: 400 }}>Blender 本地样板 · 合成布置＋小缺步行绑定<br />不连接线上数据，不调用 AI</p>
    </header>
    <div style={{ position: 'relative', borderRadius: 30, overflow: 'hidden', border: '1px solid #c7d8b9', boxShadow: '0 18px 55px #54725322' }}>
      <div className={styles.world} style={{ height: 'clamp(360px, 55vw, 790px)', borderRadius: 0 }}>
        <div ref={host} data-testid="blender-world" style={{ width: '100%', height: '100%' }} />
        <div ref={labels} className={styles.labels} />
      </div>
      {!ready && <p role="status" style={{ position: 'absolute', top: '40%', left: 20, right: 20, textAlign: 'center', color: '#526b59' }}>{error ? '立体预览未能启动，请查看下方提示。' : '正在打开家园预览…'}</p>}
      <div style={{ position: 'absolute', top: 18, left: 18, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {['院子', '客厅', '卧室', '二楼'].map(name => <button className="button" style={{ padding: '10px 18px', fontSize: 15 }} aria-pressed={area === name} key={name} onClick={() => show(name)}>{name}</button>)}
      </div>
      <div style={{ position: 'absolute', bottom: 18, left: 18, right: 18, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="button" onClick={() => { const w=world.current;if(!w)return;w.setDoorOpen('home-main-entry-door',!doorOpen);show('客厅'); }}>开门进客厅</button>
        <button className="button" onClick={() => world.current?.setDoorOpen('home-room-connection-door', !roomOpen)}>{roomOpen ? '关闭卧室门' : '打开卧室门'}</button>
        <button className="button" onClick={yardWalk}>庭院走动</button>
        <button className="button" onClick={() => walk(true)}>小缺上楼</button>
        <button className="button" onClick={() => walk(false)}>返回一楼</button>
        <button className="button" onClick={() => { show('院子');world.current?.update(group.current!,16);world.current?.reset();for(let i=0;i<3;i++)world.current?.zoom(.85); }}>伙伴特写</button>
        <button className="button" onClick={() => show('院子')}>看全景</button>
        <button className="button" onClick={() => {world.current?.setMotion(!walking);setWalking(!walking);}}>{walking ? '暂停' : '活动'}</button>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    <p style={{ margin: '22px 4px', color: '#526b59', fontSize: 14 }}>原始伙伴贴图保留 · 本地四足步行绑定 · 门和楼梯沿用现有实现</p>
  </main>;
}
