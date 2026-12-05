import { describe, expect, it } from 'vitest';
import { createRoamRig } from '@/lib/living-roam-rig';

const bounds = { minX: -5, maxX: 5, minZ: -4, maxZ: 4 };
const wall = [{ minX: -0.4, maxX: 0.4, minZ: -0.4, maxZ: 0.4 }];

describe('courtyard roam rig', () => {
  it('dollies from a high view to the path and can be skipped', () => {
    const rig = createRoamRig(bounds, 'full');
    const first = rig.step(0.2, new Set(), [{ id: 3, name: '小缺', x: 0, z: 1, yaw: 0, preferred: true }], bounds, []);
    expect(first.intro).toBe(true);
    expect(first.camera.y).toBeGreaterThan(4);
    expect(first.player.z).toBeGreaterThan(1);
    rig.skipIntro();
    const settled = rig.step(0.016, new Set(), [{ id: 3, name: '小缺', x: 0, z: 1, yaw: 0 }], bounds, []);
    expect(settled.intro).toBe(false);
    expect(settled.camera.y).toBeLessThan(4);
    expect(settled.quality).toBe('full');
  });

  it('walks with WASD, stops at the yard edge and at solid obstacles, and notices a nearby companion', () => {
    const rig = createRoamRig(bounds, 'reduced');
    rig.skipIntro();
    rig.step(0.016, new Set(), [{ id: 3, name: '小缺', x: 0, z: 0, yaw: 0 }], bounds, wall);
    let frame = rig.step(0.5, new Set(['w']), [{ id: 3, name: '小缺', x: 0, z: 0, yaw: 0 }], bounds, wall);
    for (let step = 0; step < 40; step++) frame = rig.step(0.05, new Set(['w']), [{ id: 3, name: '小缺', x: 0, z: 0, yaw: 0 }], bounds, wall);
    expect(frame.player.z).toBeLessThan(1.75);
    expect(frame.player.z).toBeGreaterThan(0.7);
    for (let step = 0; step < 80; step++) frame = rig.step(0.05, new Set(['d']), [{ id: 8, name: '陶陶', x: frame.player.x, z: frame.player.z, yaw: 0 }], bounds, []);
    expect(frame.player.x).toBeGreaterThanOrEqual(-5);
    expect(Math.abs(frame.player.x)).toBeGreaterThan(4);
    expect(frame.near).toEqual({ id: 8, name: '陶陶' });
    expect(frame.quality).toBe('reduced');
  });

  it('drops light shafts only after a stretch of slow frames', () => {
    const rig = createRoamRig(bounds, 'auto');
    rig.skipIntro();
    for (let step = 0; step < 10; step++) rig.noteFrame(0.08);
    expect(rig.step(0.016, new Set(), [], bounds, []).quality).toBe('full');
    for (let step = 0; step < 170; step++) rig.step(0.05, new Set(), [], bounds, []);
    for (let step = 0; step < 20; step++) rig.noteFrame(0.08);
    expect(rig.step(0.016, new Set(), [], bounds, []).quality).toBe('reduced');
    rig.setQuality('full');
    expect(rig.step(0.016, new Set(), [], bounds, []).quality).toBe('full');
  });

  it('ends the intro immediately when the visitor starts walking or turning', () => {
    const walker = createRoamRig(bounds, 'full');
    const started = walker.step(0.05, new Set(['arrowup']), [{ id: 3, name: '小缺', x: 0, z: 1, yaw: 0, preferred: true }], bounds, []);
    expect(started.intro).toBe(false);

    const turner = createRoamRig(bounds, 'full');
    turner.step(0.05, new Set(), [{ id: 3, name: '小缺', x: 0, z: 1, yaw: 0, preferred: true }], bounds, []);
    turner.drag(12, 0);
    expect(turner.step(0.016, new Set(), [{ id: 3, name: '小缺', x: 0, z: 1, yaw: 0 }], bounds, []).intro).toBe(false);
  });
});
