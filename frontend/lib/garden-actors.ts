import * as T from 'three';
import { appFetch } from './base-path';
import { xiaoqSeat } from './garden-xiaoq-seat';
import { sculptWalker } from './garden-sculpt';
import type { Walker } from './garden-walk';

type Voice={open:number;width:number};
export type TableGesture={grip?:import('./mahjong-grip').TableGrip;turn:number;nod:number;reach:number};
type Model={speak?:(voice?:Voice)=>void;root:T.Group;pose:(phase:number,amount:number,sit:number,gesture?:TableGesture)=>void;stop?:()=>void};

function prepare(id:Walker,model:Model) {
  const materials=new Set<T.Material>(),textures=new Set<T.Texture>();
  const geometries=new Set<T.BufferGeometry>(),skeletons=new Set<T.Skeleton>();
  model.root.traverse(o=>{
    if(!(o instanceof T.Mesh)) return;
    o.userData.walker=id;
    geometries.add(o.geometry);
    if(o instanceof T.SkinnedMesh) skeletons.add(o.skeleton);
    for(const m of Array.isArray(o.material)?o.material:[o.material]) {
      m.transparent=true;
      materials.add(m);
      for(const value of Object.values(m)) if(value instanceof T.Texture) textures.add(value);
    }
  });
  return {...model,
    fade(opacity:number) {for(const m of materials) m.opacity=opacity;},
    dispose() {
      model.stop?.();model.root.removeFromParent();
      for(const set of [skeletons,geometries,materials,textures]) for(const item of set) item.dispose();
    }};
}

// Use only the frozen, bundled local sample. No requests to a mesh generator.
async function frozenXiaoq(signal:AbortSignal) {
  const response=await appFetch('/local-blender-home/assets/garden-xiaoq',{signal,redirect:'error'});
  if(!response.ok) return;
  const bytes=await response.arrayBuffer();
  const {GLTFLoader}=await import('three/examples/jsm/loaders/GLTFLoader.js');
  if(signal.aborted) return;
  const {scene,animations}=await new GLTFLoader().parseAsync(bytes,'');
  const walk=animations.find(a=>a.name==='XiaoqGameWalk');
  const rest=animations.find(a=>a.name==='XiaoqGameStand');
  if(!walk || !rest || signal.aborted) {
    prepare('xiaoq',{root:scene,pose(){}}).dispose();
    return;
  }
  // The upper mesh has baked emissive lighting. Give the vertex-coloured
  // paws and belly a matching diffuse fill even on the unlit side.
  scene.traverse(o=>{
    if(!(o instanceof T.Mesh)) return;
    const m=o.material;
    if(!(m instanceof T.MeshStandardMaterial)) return;
    // Both body primitives meet at rest height .72 in this frozen sample.
    // Blend the two lighting treatments there, away from the face and tail.
    const body=m.name==='model' || m.name==='body-seam-closure';
    m.customProgramCacheKey=()=>body?'xiaoq-body':'xiaoq-feet';
    m.onBeforeCompile=shader=>{
      if(body) shader.vertexShader='varying vec3 restPoint;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\nrestPoint=position;');
      shader.fragmentShader=(body?'varying vec3 restPoint;\n':'')+shader.fragmentShader.replace('#include <opaque_fragment>',`
        #ifndef USE_EMISSIVEMAP
          outgoingLight = .7 * outgoingLight + .37 * diffuseColor.rgb;
        #endif
        ${body?`
          float blend = 1. - smoothstep(.002,.14,abs(restPoint.y-.72));
          vec3 warmth = mix(vec3(.37,.227,.157),vec3(.6,.455,.325),smoothstep(.18,.71,restPoint.z));
          outgoingLight = mix(outgoingLight,warmth*(.81+.26*normal.y+.12*normal.z),blend);
        `:''}
        #include <opaque_fragment>
      `);
    };
  });
  // Keep the animation's local transforms independent from world heading.
  const root=new T.Group();
  root.add(scene);
  root.scale.setScalar(1.04/1.7);
  const mixer=new T.AnimationMixer(scene);
  const steps=mixer.clipAction(walk).play(),stand=mixer.clipAction(rest).play();
  steps.setEffectiveWeight(0);
  mixer.setTime(0);
  const seat=xiaoqSeat(scene);
  let held=false,previousReach=0;
  return prepare('xiaoq',{root,pose(phase,amount,sit,gesture) {
    const reach=gesture?.reach??0;
    if(held && sit===1 && previousReach===reach && !reach){
      seat.look(gesture?.turn??0,gesture?.nod??0);
      return;
    }
    previousReach=reach;
    held=sit===1;
    seat.reset();
    steps.setEffectiveWeight(amount);stand.setEffectiveWeight(1-amount);
    mixer.setTime(sit?0:phase*walk.duration);
    seat.lowerBody(sit,reach,gesture?.grip);
    if(sit===1)seat.look(gesture?.turn??0,gesture?.nod??0);
  },stop(){mixer.stopAllAction();mixer.uncacheRoot(scene);}});
}

export function gardenActor(id:Walker) {
  const root=new T.Group(),controller=new AbortController();
  root.name=id;
  let model=prepare(id,sculptWalker(id));
  root.add(model.root);
  let amount=0,phase=0,seated=0,lastX=NaN,lastZ=NaN;
  if(id==='xiaoq' && process.env.NODE_ENV==='development') {
    void frozenXiaoq(controller.signal).then(next=>{
      if(!next) return;
      if(controller.signal.aborted) {next.dispose();return;}
      next.pose(phase,amount,seated);
      model.dispose();model=next;root.add(next.root);
    }).catch(()=>{}); // Keep the articulated local model on missing/invalid GLB.
  }
  function update(dt:number,still:boolean,opacity:number,sit=0,voice?:Voice,tableTime?:number,reach=0,grip?:TableGesture['grip']) {
    seated=sit;
    const {x,z}=root.position,step=Math.hypot(x-lastX,z-lastZ);
    lastX=x;lastZ=z;
    const moving=!still && step>1e-6 && step<.28;
    if(moving) phase=(phase+step/(id==='xiaoq' ? .7 : .62))%1;
    amount=still?0:T.MathUtils.damp(amount,moving?1:0,18,dt);
    if(amount<.001) amount=0;
    const time=(tableTime??0)+(id==='tao'?2.3:0);
    const gesture=tableTime===undefined?undefined:{
      turn:.34*Math.sin(time*1.55)*Math.cos(time*.38)*(1-reach),
      nod:.088*Math.sin(time*2.4)+.14*reach+(voice?.open??0)*.08,reach,grip
    };
    model.pose(phase,amount,sit,gesture);
    model.speak?.(voice);
    model.fade(opacity);
  }
  return {root,update,dispose(){
    controller.abort();root.removeFromParent();model.dispose();
  }};
}
