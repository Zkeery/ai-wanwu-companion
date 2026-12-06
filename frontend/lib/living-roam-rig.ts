export type RoamBounds = { minX: number; maxX: number; minZ: number; maxZ: number };
export type RoamObstacle = RoamBounds;
export type RoamCompanion = { id: number; name: string; x: number; z: number; yaw: number; preferred?: boolean };
export type RoamQualityMode = 'auto' | 'full' | 'reduced';
export type RoamEffectTier = 'full' | 'reduced';

export type RoamFrame = {
  camera: { x: number; y: number; z: number };
  look: { x: number; y: number; z: number };
  near: { id: number; name: string } | null;
  intro: boolean;
  quality: RoamEffectTier;
  player: { x: number; z: number; yaw: number };
};

const INTRO_SECONDS = 3.2;
const WALK_SPEED = 2.35;
const BODY_RADIUS = 0.42;
const NEAR_DISTANCE = 1.85;
const MIN_DISTANCE = 2.4;
const MAX_DISTANCE = 8.2;
const ROOM_DISTANCE = 3;
const ROOM_CEILING = 2.35;
const ROOM_WALL_GAP = 0.12;

export type RoamStepOptions = { room?: boolean; cameraObstacles?: readonly RoamObstacle[] };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function smooth(t: number) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function blocked(x: number, z: number, obstacles: readonly RoamObstacle[], radius = BODY_RADIUS) {
  return obstacles.some(obstacle => x > obstacle.minX - radius && x < obstacle.maxX + radius && z > obstacle.minZ - radius && z < obstacle.maxZ + radius);
}

/** Third-person yard walk. The visitor starts on the path, facing a companion and the house beyond. */
export function createRoamRig(bounds: RoamBounds, qualityMode: RoamQualityMode = 'auto') {
  let x = (bounds.minX + bounds.maxX) / 2;
  let z = bounds.maxZ - 1.2;
  let yaw = Math.PI;
  let pitch = 0.06;
  let distance = 5.4;
  let spawned = false;
  let introLeft = INTRO_SECONDS;
  let mode = qualityMode;
  let tier: RoamEffectTier = qualityMode === 'reduced' ? 'reduced' : 'full';
  let slow = 0;
  let grace = 8;
  let coarse = false;
  try { coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 900px), (pointer: coarse)').matches === true; } catch { coarse = false; }
  if (mode === 'auto' && coarse) tier = 'reduced';

  function place(companions: readonly RoamCompanion[], obstacles: readonly RoamObstacle[]) {
    const lead = companions.find(companion => companion.preferred) ?? companions[0];
    if (!lead) return false;
    const candidates = [1.75, 2.6, 3.4].flatMap(distance => [0, 0.9, -0.9].map(turn => ({ distance, turn })));
    for (const candidate of candidates) {
      const facing = lead.yaw + candidate.turn;
      const nx = clamp(lead.x + Math.sin(facing) * candidate.distance, bounds.minX + BODY_RADIUS, bounds.maxX - BODY_RADIUS);
      const nz = clamp(lead.z + Math.cos(facing) * candidate.distance, bounds.minZ + BODY_RADIUS, bounds.maxZ - BODY_RADIUS);
      if (blocked(nx, nz, obstacles)) continue;
      x = nx;
      z = nz;
      yaw = Math.atan2(lead.x - x, lead.z - z);
      return true;
    }
    return false;
  }

  function keepCameraOutside(cameraX: number, cameraZ: number, obstacles: readonly RoamObstacle[]) {
    const dx = cameraX - x;
    const dz = cameraZ - z;
    let bestX = x;
    let bestZ = z;
    for (let step = 1; step <= 10; step++) {
      const nx = x + dx * (step / 10);
      const nz = z + dz * (step / 10);
      if (blocked(nx, nz, obstacles, 0.2)) break;
      bestX = nx;
      bestZ = nz;
    }
    return { x: bestX, z: bestZ };
  }

  function followPose(room: boolean) {
    const reach = room ? Math.min(distance, ROOM_DISTANCE) : distance;
    const lookX = x + Math.sin(yaw) * 1.35;
    const lookZ = z + Math.cos(yaw) * 1.35;
    const lookY = 1.2 + pitch * 0.35;
    const cameraX = x - Math.sin(yaw) * reach * Math.cos(pitch);
    const cameraZ = z - Math.cos(yaw) * reach * Math.cos(pitch);
    const cameraY = 1.25 + reach * 0.06 + Math.sin(pitch) * reach * 0.45;
    return { camera: { x: cameraX, y: room ? Math.min(cameraY, ROOM_CEILING) : cameraY, z: cameraZ }, look: { x: lookX, y: lookY, z: lookZ } };
  }

  return {
    step(dt: number, keys: ReadonlySet<string>, companions: readonly RoamCompanion[], nextBounds: RoamBounds, obstacles: readonly RoamObstacle[], options: RoamStepOptions = {}): RoamFrame {
      const room = options.room === true;
      const step = Number.isFinite(dt) ? clamp(dt, 0, 0.05) : 0;
      if (!spawned && companions.length && place(companions, obstacles)) spawned = true;
      let forward = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
      let strafe = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
      const length = Math.hypot(forward, strafe);
      if (length > 1) { forward /= length; strafe /= length; }
      if (length > 0) {
        introLeft = 0;
        // Screen-right for a camera behind the visitor (Y up) is (-cos yaw, sin yaw).
        const nx = x + (Math.sin(yaw) * forward - Math.cos(yaw) * strafe) * WALK_SPEED * step;
        const nz = z + (Math.cos(yaw) * forward + Math.sin(yaw) * strafe) * WALK_SPEED * step;
        const cx = clamp(nx, nextBounds.minX + BODY_RADIUS, nextBounds.maxX - BODY_RADIUS);
        const cz = clamp(nz, nextBounds.minZ + BODY_RADIUS, nextBounds.maxZ - BODY_RADIUS);
        if (!blocked(cx, cz, obstacles)) { x = cx; z = cz; }
        else if (!blocked(cx, z, obstacles)) x = cx;
        else if (!blocked(x, cz, obstacles)) z = cz;
      }
      if (introLeft > 0) introLeft = Math.max(0, introLeft - step);
      grace = Math.max(0, grace - step);
      const pose = followPose(room);
      const outside = keepCameraOutside(pose.camera.x, pose.camera.z, options.cameraObstacles ?? obstacles);
      pose.camera.x = room ? clamp(outside.x, nextBounds.minX + ROOM_WALL_GAP, nextBounds.maxX - ROOM_WALL_GAP) : outside.x;
      pose.camera.z = room ? clamp(outside.z, nextBounds.minZ + ROOM_WALL_GAP, nextBounds.maxZ - ROOM_WALL_GAP) : outside.z;
      const progress = smooth(1 - introLeft / INTRO_SECONDS);
      const high = { x: x + 5.5, y: 12.5, z: z + 8.5 };
      const camera = introLeft > 0
        ? { x: high.x + (pose.camera.x - high.x) * progress, y: high.y + (pose.camera.y - high.y) * progress, z: high.z + (pose.camera.z - high.z) * progress }
        : pose.camera;
      const look = introLeft > 0
        ? { x: (x + pose.look.x) / 2, y: 1.6 + (pose.look.y - 1.6) * progress, z: (z + pose.look.z) / 2 }
        : pose.look;
      let near: RoamFrame['near'] = null;
      let best = NEAR_DISTANCE;
      for (const companion of companions) {
        const gap = Math.hypot(companion.x - x, companion.z - z);
        if (gap < best) { best = gap; near = { id: companion.id, name: companion.name }; }
      }
      return { camera, look, near, intro: introLeft > 0, quality: tier, player: { x, z, yaw } };
    },
    drag(dx: number, dy: number) {
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      if (dx !== 0 || dy !== 0) introLeft = 0;
      yaw -= dx * 0.005;
      pitch = clamp(pitch + dy * 0.003, -0.35, 0.85);
    },
    zoom(deltaY: number) {
      if (!Number.isFinite(deltaY) || deltaY === 0) return;
      distance = clamp(distance * (deltaY > 0 ? 1.08 : 0.92), MIN_DISTANCE, MAX_DISTANCE);
    },
    skipIntro() { introLeft = 0; },
    /** Steps the visitor through a doorway: lands on the far side, facing into the new room. */
    moveTo(nextX: number, nextZ: number, facing: number) {
      if (![nextX, nextZ, facing].every(Number.isFinite)) return false;
      x = nextX;
      z = nextZ;
      yaw = facing;
      spawned = true;
      introLeft = 0;
      return true;
    },
    setQuality(next: RoamQualityMode) {
      mode = next;
      if (next === 'full') tier = 'full';
      if (next === 'reduced') tier = 'reduced';
      if (next === 'auto') { tier = coarse ? 'reduced' : 'full'; slow = 0; grace = 2; }
    },
    noteFrame(dt: number) {
      if (mode !== 'auto' || tier === 'reduced' || grace > 0) return;
      if (!Number.isFinite(dt) || dt > 0.5) return;
      slow = dt > 0.05 ? slow + 1 : Math.max(0, slow - 1);
      if (slow >= 20) tier = 'reduced';
    },
  };
}
