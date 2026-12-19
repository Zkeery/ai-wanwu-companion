import type { Point } from './garden-view';

// Three.js local +Z is the front. Keep yaw unwrapped across the ±π seam.
// Use the accepted path segment, never the camera or a rejected detour.
export function steer(actor:{yaw:number},from:Point,to:Point,dt:number) {
  const dx=to.x-from.x,dz=to.z-from.z;
  if(Math.hypot(dx,dz)<1e-6) return 1;
  const change=Math.atan2(dx,dz)-actor.yaw;
  const delta=Math.atan2(Math.sin(change),Math.cos(change));
  const turn=Math.min(Math.abs(delta),Math.max(0,dt)*7.8);
  actor.yaw+=Math.sign(delta)*turn;
  // Turn in place on a reversal. Blend in travel over the final 40 degrees.
  const amount=Math.max(0,1-(Math.abs(delta)-turn)/.7);
  return amount*amount*(3-2*amount);
}
