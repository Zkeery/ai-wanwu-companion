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

  it('strafes toward the side of the screen that was pressed', () => {
    const rig = createRoamRig(bounds, 'reduced');
    rig.moveTo(0, 0, Math.PI);
    let frame = rig.step(0.016, new Set(), [], bounds, []);
    const cameraBehind = frame.camera.z > frame.player.z;
    for (let step = 0; step < 10; step++) frame = rig.step(0.05, new Set(['d']), [], bounds, []);
    expect(cameraBehind).toBe(true);
    expect(frame.player.x).toBeGreaterThan(0.5);
    for (let step = 0; step < 20; step++) frame = rig.step(0.05, new Set(['arrowleft']), [], bounds, []);
    expect(frame.player.x).toBeLessThan(-0.5);
  });

  it('steps through a doorway and keeps the camera low and inside a room', () => {
    const room = { minX: -3, maxX: 0, minZ: -4, maxZ: -0.5 };
    const rig = createRoamRig(bounds, 'reduced');
    expect(rig.moveTo(-1.5, -1.2, Math.PI)).toBe(true);
    expect(rig.moveTo(Number.NaN, 0, 0)).toBe(false);
    for (let step = 0; step < 6; step++) rig.zoom(400);
    const frame = rig.step(0.016, new Set(), [], room, [], { room: true });
    expect(frame.intro).toBe(false);
    expect(frame.player).toEqual({ x: -1.5, z: -1.2, yaw: Math.PI });
    expect(frame.camera.y).toBeLessThanOrEqual(2.35);
    expect(frame.camera.z).toBeLessThanOrEqual(room.maxZ);
    expect(frame.camera.x).toBeGreaterThanOrEqual(room.minX);
    const outside = rig.step(0.016, new Set(), [], bounds, []);
    expect(outside.camera.z - outside.player.z).toBeGreaterThan(3);
  });

  it('keeps the follow distance over low furniture but stops at walls', () => {
    const chair = { minX: -0.4, maxX: 0.4, minZ: 1.2, maxZ: 1.8 };
    const rig = createRoamRig(bounds, 'reduced');
    rig.moveTo(0, 0, Math.PI);
    const overChair = rig.step(0.016, new Set(), [], bounds, [chair], { cameraObstacles: [] });
    expect(overChair.camera.z).toBeGreaterThan(4);
    const atWall = rig.step(0.016, new Set(), [], bounds, [chair], { cameraObstacles: [chair] });
    expect(atWall.camera.z).toBeLessThan(1.2);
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
