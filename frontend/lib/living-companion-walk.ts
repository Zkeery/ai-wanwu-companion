import * as THREE from 'three';

type Input = { now: number; position: THREE.Vector3; motion: boolean; suspended?: boolean };
const controllers = new WeakMap<THREE.Object3D, ReturnType<typeof createController>>();
const STRIDE_WORLD = .5;

function createController(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
  const mixer = new THREE.AnimationMixer(root);
  const walk = mixer.clipAction(clips.find(clip => clip.name === 'XiaoqWalk')!).play();
  const stand = mixer.clipAction(clips.find(clip => clip.name === 'XiaoqStand')!).play();
  let position: THREE.Vector3 | null = null, last: number | null = null, phase = 0, amplitude = 0;
  const skeletons = new Set<THREE.Skeleton>();
  root.traverse(object => { if (object instanceof THREE.SkinnedMesh) skeletons.add(object.skeleton); });
  let disposed = false;
  function apply() {
    walk.setEffectiveWeight(amplitude); stand.setEffectiveWeight(1 - amplitude);
    mixer.setTime(phase * walk.getClip().duration);
  }
  apply();
  return {
    sample(input: Input) {
      const distance = position ? input.position.distanceTo(position) : 0;
      const dt = last === null ? 0 : Math.min(.1, Math.max(0, input.now - last));
      position = input.position.clone(); last = input.now;
      if (input.suspended) { amplitude = 0; phase = 0; apply(); return { moving: false, phase, amplitude }; }
      // Pausing freezes the exact pose and refreshes the position baseline.
      // Camera redraws, reloads and resumed frames cannot invent travelled steps.
      if (!input.motion || dt === 0) return { moving: false, phase, amplitude };
      const moving = distance > .00001 && distance < .25;
      if (moving) phase = (phase + distance / STRIDE_WORLD) % 1;
      const target = moving ? Math.min(1, distance / dt / .35) : 0;
      amplitude += (target - amplitude) * (1 - Math.exp(-14 * dt));
      if (amplitude < .0001) amplitude = 0;
      apply(); return { moving, phase, amplitude };
    },
    dispose() { if (disposed) return; disposed = true; mixer.stopAllAction(); mixer.uncacheRoot(root); skeletons.forEach(skeleton => skeleton.dispose()); controllers.delete(root); },
  };
}

/** Bind only the explicit Blender pilot's skinned model; no general generation changes. */
export function bindCompanionWalk(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
  if (!clips.some(clip => clip.name === 'XiaoqWalk') || !clips.some(clip => clip.name === 'XiaoqStand')) return null;
  let skinned = false; root.traverse(object => { if (object instanceof THREE.SkinnedMesh) skinned = true; });
  if (!skinned) return null;
  const controller = createController(root, clips); controllers.set(root, controller);
  root.userData.localCompanionWalk = true;
  const owner = root.parent?.parent;
  const release = () => { controller.dispose(); root.removeEventListener('removed', release); owner?.removeEventListener('removed', release); };
  root.addEventListener('removed', release); owner?.addEventListener('removed', release);
  return controller;
}

export const companionWalk = (root: THREE.Object3D) => controllers.get(root);
