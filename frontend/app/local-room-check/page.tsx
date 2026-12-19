'use client';
// Local acceptance fixture only; untracked and excluded from release archives.
import { useEffect, useRef, useState } from 'react';
import { createLivingWorld } from '@/lib/living-world-engine';
import { createVillaFloorLife } from '@/lib/living-villa-floor-life';
import { VILLA_STAIR_BOTTOM } from '@/lib/living-villa-stair-visit';
import { parseGathering } from '@/lib/gatherings';
import { parseFloor } from '@/lib/villa-floor-sync';
import shape from '@/tests/fixtures/floor-live-restore-shape-20261025.json';
import styles from '@/components/shared-living-world-3d.module.css';

type World = ReturnType<typeof createLivingWorld>;
export default function RoomCheck() {
  const host = useRef<HTMLDivElement>(null), labels = useRef<HTMLDivElement>(null), world = useRef<World | null>(null);
  const [error, setError] = useState(''), [area, setArea] = useState('卧室');
  const group = useRef(parseGathering(structuredClone(shape.group)));
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development' || !host.current || !labels.current) return;
    const g = group.current;
    g.companions = g.companions.map(c => ({ ...c, name: c.id === 4 ? '白可可' : c.id === 2 ? '叶叶' : '紫绒小束' }));
    const w = createLivingWorld(host.current, labels.current, g, id => w.update(g, id), undefined, {
      realistic: true, cartoonScene: true, persistentWorld: true, localReferenceVilla: true, localRoomTransitions: true,
      localCompanionDoors: true, localLeisurePreview: true, localNaturalWorld: true, localNaturalLeisure: true,
    });
    world.current = w;
    try {
      const command = parseFloor({ ...shape.floor, seq: 1, applied: 0, commands: [{ seq: 1, id: 4, activity: 'sleep' }] });
      if (!w.applyServerFloor(command)) throw Error('本地上楼计划未通过校验');
      const checkpoint = w.exportServerFloor().checkpoint;
      const simulation = createVillaFloorLife();
      if (!simulation.restore(checkpoint, id => {
        const state = checkpoint.states.find(s => s.id === id);
        return state ? { radius: state.radius, plan: state.homePlan } : null;
      })) throw Error('本地检查点未通过校验');
      for (let n = 0; n < 5000 && simulation.snapshot(4)?.phase !== 'upper'; n++) {
        if (simulation.snapshot(4)?.phase === 'approach') simulation.board(4, VILLA_STAIR_BOTTOM, Math.PI);
        simulation.step(.1, true, () => true);
      }
      if (simulation.snapshot(4)?.phase !== 'upper') throw Error('本地二楼姿态未就绪');
      if (!w.applyServerFloor({ ...command, applied: 1, commands: [], checkpoint: simulation.export() })) throw Error('二楼姿态恢复失败');
      w.setMotion(false); w.setDoorOpen('home-main-entry-door', true); w.setDoorOpen('home-room-connection-door', true);
      w.update(g, null, 'bedroom'); w.setHouseView('interior');
    } catch (e) { setError(String(e)); }
    return () => { world.current = null; w.dispose(); };
  }, []);
  function show(next: '卧室' | '客厅' | '二楼' | '庭院') {
    const w = world.current; if (!w) return;
    setArea(next); w.setUpperFloorView(false);
    if (next === '庭院') { w.update(group.current, null, 'overview'); w.setHouseView('exterior'); }
    else { w.setHouseView('interior'); w.update(group.current, null, next === '客厅' ? 'indoor' : 'bedroom'); if (next === '二楼') w.setUpperFloorView(true); }
  }
  return <main style={{ maxWidth: 1180, margin: '32px auto', padding: '0 24px' }}>
    <h1>家庭庭院：室内剖面本地验收</h1>
    <p>合成数据 · 白可可在二楼睡觉 · 不连接线上数据，不调用 AI</p>
    <div role="group" aria-label="本地查看楼层" style={{ display: 'flex', gap: 12, margin: '20px 0' }}>
      {(['庭院', '客厅', '卧室', '二楼'] as const).map(name => <button className="button" aria-pressed={area === name} key={name} onClick={() => show(name)}>{name}</button>)}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className={styles.world} style={{ position: 'relative', height: 650, overflow: 'hidden', borderRadius: 28 }}>
      <div ref={host} style={{ width: '100%', height: '100%' }} />
      <div ref={labels} className={styles.labels} />
    </div>
    <p>一楼保持实体结构；二楼人物、地板和上端栏杆随楼层一起显示。人物保存的位置、活动与通行碰撞不改。</p>
  </main>;
}
