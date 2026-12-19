import * as T from 'three';
import {afterEach,expect,it,vi} from 'vitest';
import examples from '@/app/local-biped/examples.json';
import {readBiped,forms} from '@/lib/biped-design';
import {cameraWalker} from '@/lib/biped-camera';
import {segment,trackedStride,yardScale} from '@/lib/biped-travel';
import {skeleton,size} from '@/lib/biped-motion';
import {parseCharacter} from '@/lib/contracts';
import {parseAvatar3D} from '@/lib/shared-living-3d';
import {clearToken,setToken} from '@/lib/auth';
import {gardenFigures} from '@/lib/garden-figures';
import {roomIds,rooms,areaAt} from '@/lib/garden-floor';
import {residentWalks} from '@/lib/garden-residents';
import {pondJourney} from '@/lib/garden-pond-friends';
import {company} from '@/lib/garden-company';
import {accessible,clear,barriers,entrance,distance} from '@/lib/garden-view';
import {updateCourtyardFigure} from '@/lib/courtyard-figure';
import type {LivingAvatarMesh} from '@/lib/living-meshes';

const all=examples.map(e=>readBiped(e.design)!);
const spec=all[0];
const point=(b:T.Bone)=>new T.Vector3().setFromMatrixPosition(b.matrixWorld);
afterEach(()=>{clearToken();vi.restoreAllMocks();vi.unstubAllGlobals();});

it('carries only safe design parameters through private and shared responses',()=>{
  const sample={id:1,name:'蓝',persona:'',opening_line:'',status:'ready',created_at:'today',biped:{...spec,secret:'no'}};
  expect(parseCharacter(sample).biped).toEqual(spec);
  const basic=parseAvatar3D(null,1);
  expect(parseAvatar3D({...basic,biped:sample.biped},1).biped).toEqual(spec);
  for(const bad of [null,{...spec,form:'unknown'},{...spec,variant:-1},{...spec,version:2},{...spec,body:'url(x)'}]){
    expect(parseCharacter({...sample,biped:bad}).biped).toBeUndefined();
  }
});

it('generates every supported form with hands, feet and finite rigid geometry',()=>{
  expect(new Set(all.map(s=>s.form))).toEqual(new Set(forms));
  for(const s of all){
    const actor=cameraWalker(s);
    expect(actor.bones.length).toBe(20);
    for(const {palm,ankle} of actor.limbs){
      expect(palm.children.filter(p=>p instanceof T.Mesh).length).toBeGreaterThan(5);
      expect(ankle.children.filter(p=>p instanceof T.Mesh).length).toBeGreaterThan(2);
    }
    const bounds=new T.Box3().setFromObject(actor.root,true);
    expect(bounds.min.y).toBeCloseTo(0,5);
    expect(bounds.max.y).toBeLessThan(2.18);
    expect(bounds.max.y).toBeGreaterThan(1.69);
  }
});

it('plants each supporting foot through short, long and signed turns without stretching',()=>{
  const rig=skeleton();
  let drift=0,error=0;
  for(const design of [all[0],all[2],all[12]])for(const x of [-1.26,0,.002,.54])for(const z of [-1.8,.02,1.5]){
    const to={x:2+x,z:1+z};
    const plan=segment({x:2,z:1},to,0,design);
    const prev=new Map<number,T.Vector3>();
    for(let i=0;i<=220;i++){
      const state=plan.sample(plan.duration*i/220);
      const frame=rig.apply(state.frame);
      for(const {hip,knee,ankle,side,sole} of rig.limbs){
        error=Math.max(error,Math.abs(point(hip).distanceTo(point(knee))-size.thigh),
          Math.abs(point(knee).distanceTo(point(ankle))-size.shin));
        if(!(side>0?frame.right:frame.left).planted){prev.delete(side);continue;}
        const p=point(sole).multiplyScalar(yardScale).add(new T.Vector3(state.x,0,state.z));
        drift=Math.max(drift,Math.abs(p.y),prev.get(side)?.distanceTo(p)??0);
        prev.set(side,p);
      }
    }
    const last=plan.sample(plan.duration);
    expect(last.x).toBeCloseTo(to.x,6);
    expect(last.z).toBeCloseTo(to.z,6);
    expect(last.done).toBe(true);
  }
  expect(drift).toBeLessThan(1e-6);
  expect(error).toBeLessThan(1e-6);
});

it('uses distance on existing journeys and resets at a teleport or rest',()=>{
  const stride=trackedStride(spec),actor=skeleton();
  for(let i=0;i<280;i++){
    actor.apply(stride({x:0,z:Math.min(i,130)*.012},i<130?0:(i-130)*.03,.61,1/60,true));
  }
  expect(stride({x:10,z:0},1,.61,.05,true).intensity).toBe(0);
  expect(stride({x:10,z:.1},1,.61,.05,false).intensity).toBe(0);
});

it('makes a local resident immediately clickable, pauses and releases on identity change',()=>{
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null);
  const network=vi.fn();vi.stubGlobal('fetch',network);
  setToken('test-biped');
  const scene=new T.Scene(),eye=entrance();
  const view=gardenFigures(scene,()=>new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({transparent:true})));
  const resident={id:22,name:'蓝',image_path:'/uploads/unused.png',biped:spec};
  view.sync([resident],barriers);
  const update=(paused=false)=>{view.update(eye,.04,paused,false,0,[]);scene.updateMatrixWorld(true);};
  update();
  const model=scene.getObjectByName('garden-biped')!;
  const target=model.getObjectByName('chest')!.getWorldPosition(new T.Vector3());
  const start=new T.Vector3(eye.x,target.y,eye.z);
  const camera=new T.PerspectiveCamera();
  camera.position.copy(start);camera.lookAt(target);camera.updateMatrixWorld();
  const ray=new T.Raycaster();
  ray.setFromCamera(new T.Vector2(),camera);
  expect(view.pick(ray,eye)?.id).toBe(22);
  const initial=model.position.clone();
  for(let i=0;i<125;i++)update();
  expect(model.position.distanceTo(initial)).toBeGreaterThan(.05);
  const ankle=model.getObjectByName('ankle.L')!;
  const held=ankle.matrixWorld.clone();
  update(true);expect(ankle.matrixWorld.equals(held)).toBe(true);
  view.sync([],barriers);expect(model.parent).toBeNull();
  view.sync([resident],barriers);update();
  expect(scene.getObjectByName('garden-biped')).toBeDefined();
  expect(network).not.toHaveBeenCalled();
  clearToken();expect(scene.getObjectByName('garden-biped')).toBeUndefined();
  view.dispose();
});

it('uses the same articulated body in a residence without inherited squash or old portraits',()=>{
  const root=new T.Group();
  const avatar={root,body:new T.Group(),leftArm:new T.Group(),rightArm:new T.Group(),leftLeg:new T.Group(),rightLeg:new T.Group()} as LivingAvatarMesh;
  root.scale.set(.7,.8,.7);
  const camera=new T.PerspectiveCamera();
  for(const biped of [spec,all[2]]){
    for(let i=0;i<20;i++){
      root.position.z+=.007;
      updateCourtyardFigure(avatar,{id:1,biped},camera,i/60,true,'home',undefined,true);
    }
    expect(avatar.body.visible).toBe(false);
    const scale=root.getObjectByName('pelvis')!.getWorldScale(new T.Vector3());
    expect(scale.x).toBeCloseTo(scale.y,5);
    expect(root.getObjectsByProperty('name','palm.R')).toHaveLength(1);
  }
});

it('takes two new bodies from the courtyard through every room and home again',()=>{
  const walks=residentWalks(()=>.4);
  walks.sync([spec,all[2]].map((biped,i)=>({biped,id:i+1,name:'新伙伴',image_path:null})));
  const actors=[skeleton(),skeleton()];
  const routes=[...walks.routes.values()];
  for(const eye of [entrance(),...roomIds.map(id=>rooms[id].seat),entrance()]){
    const arrived=new Set<number>();
    let safe=true;
    for(let frame=0;frame<900 && arrived.size<2;frame++){
      const before=routes.map(r=>({...r.pos}));
      walks.update(eye,.05,false,[]);
      routes.forEach(({pos,moving,pose},i)=>{
        if(pose)actors[i].apply(pose);
        safe=safe && accessible(pos) && clear(before[i],pos);
        if(moving && areaAt(pos)===areaAt(eye))arrived.add(i);
      });
    }
    expect(safe).toBe(true);
    expect(arrived.size,areaAt(eye)).toBe(2);
  }
});

const perfume=readBiped({version:1,form:'bottle',body:'#f7aabb',accent:'#b9c5ca',variant:45,material:'gloss',
  shape:'box',pattern:'plain',art:{core:'#efc4c3',cheek:'#f9ccad',limb:'#b57575',crown:'#aaa9a8',
  family:'cub',head:82,width:121,eyes:88,iris:'#704438',unsafe:'not a material'}})!;

it('uses illustration swatches and a glass body across scenes without arbitrary properties',()=>{
  expect(perfume.art).not.toHaveProperty('unsafe');
  const invalid=readBiped({...perfume,art:{...perfume.art,head:404}});
  expect(invalid?.art).toBeUndefined();
  expect(readBiped({...perfume,art:{...perfume.art,iris:'url(secret)'}})?.art?.eyes).toBeUndefined();
  const first=cameraWalker(perfume);
  const second=cameraWalker({...perfume,art:{...perfume.art!,width:82,core:'#bbccdd'}});
  const body=(rig:typeof first)=>rig.chest.getObjectByName('glass-vessel') as T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
  expect(body(first).material.color.getHex()).not.toBe(body(second).material.color.getHex());
  expect(new T.Box3().setFromObject(body(first)).getSize(new T.Vector3()).x)
    .toBeGreaterThan(new T.Box3().setFromObject(body(second)).getSize(new T.Vector3()).x);
  expect(first.parts.every(p=>!(p instanceof T.Sprite))).toBeTruthy();
  const view=new T.Group();
  const avatar={root:view,body:new T.Group(),leftArm:new T.Group(),rightArm:new T.Group(),leftLeg:new T.Group(),rightLeg:new T.Group()} as LivingAvatarMesh;
  updateCourtyardFigure(avatar,{id:81,biped:perfume},new T.PerspectiveCamera(),0,true,'home',undefined,true);
  expect(view.getObjectByName('glass-vessel')).toBeDefined();
});

it('keeps the illustrated rig grounded, connected and rigid through stopping and turning',()=>{
  const rig=cameraWalker(perfume);
  const plan=segment({x:0,z:0},{x:-.81,z:-1.2},0,perfume);
  const previous=new Map<number,T.Vector3>();
  let drift=0,stretch=0;
  for(let i=0;i<=320;i++){
    const state=plan.sample(plan.duration*i/320);
    const pose=rig.apply(state.frame,plan.duration*i/320);
    for(const {hip,knee,ankle,shoulder,elbow,wrist,sole,side} of rig.limbs){
      for(const [a,b,length] of [[hip,knee,size.thigh],[knee,ankle,size.shin],
        [shoulder,elbow,size.upper],[elbow,wrist,size.forearm]] as const)
        stretch=Math.max(stretch,Math.abs(point(a).distanceTo(point(b))-length));
      if(!(side>0?pose.right:pose.left).planted){previous.delete(side);continue;}
      const p=point(sole).multiplyScalar(yardScale).add(new T.Vector3(state.x,0,state.z));
      drift=Math.max(drift,Math.abs(p.y),previous.get(side)?.distanceTo(p)??0);
      previous.set(side,p);
    }
  }
  expect(drift).toBeLessThan(1e-6);
  expect(stretch).toBeLessThan(1e-6);
  expect(new T.Box3().setFromObject(rig.root,true).min.y).toBeCloseTo(0,5);
});

it('greets once, blinks and settles the hands below the elbows between strides',()=>{
  const rig=cameraWalker(perfume);
  const plan=segment({x:0,z:0},{x:0,z:1.1},0,perfume);
  const eye=rig.head.getObjectByName('blinking-eye')!;
  const at=(time:number)=>rig.apply(plan.sample(Math.max(0,time-2)).frame,time);
  at(0);
  for(const {elbow,wrist} of rig.limbs)expect(point(wrist).y).toBeGreaterThan(point(elbow).y);
  at(2.52);
  expect(eye.scale.y).toBeLessThan(.1);
  let floor=Infinity;
  for(let i=0;i<=100;i++){
    at(2+plan.duration*i/100);
    for(const {elbow,wrist,ankle} of rig.limbs){
      expect(point(wrist).y).toBeLessThan(point(elbow).y);
      floor=Math.min(floor,new T.Box3().setFromObject(ankle,true).min.y);
    }
  }
  expect(floor).toBeCloseTo(0,5);
  expect(eye.scale.y).toBe(1);
  expect(cameraWalker({...perfume,shape:'flat'}).head.getObjectByName('cheeks')).toBeUndefined();
});

it('approaches the pond, bends over the seat, rises and resumes even on a second visit',()=>{
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null);
  const scene=new T.Scene();
  const view=gardenFigures(scene,()=>new T.Mesh());
  const resident={id:22,name:'粉',image_path:null,biped:perfume};
  view.sync([resident],barriers);
  const eye=entrance(),friends=company(vi.fn());
  let trip:ReturnType<typeof pondJourney>;
  const tick=(sit:boolean,paused=false,reduced=false)=>{
    if(sit&&!trip)trip=pondJourney(eye,friends,null,barriers,view.pondGuest());
    const state=trip?.update(paused?0:.04,sit,reduced);
    view.update(eye,.04,paused,false,8,[],state?.step);
    if(state?.finished)trip=undefined;
    scene.updateMatrixWorld(true);
    return state;
  };
  const model=scene.getObjectByName('garden-biped')!;
  const at=(name:string)=>model.getObjectByName(name)!.getWorldPosition(new T.Vector3());
  tick(false);
  expect(scene.getObjectByName('pond-stool')).toBeUndefined();
  const normal=at('pelvis').y;
  for(let i=0;i<350;i++){
    const previous=model.position.clone();
    const state=tick(true)!;
    expect(model.position.distanceTo(previous)).toBeLessThan(.04);
    if(state.height===1.52)expect(state.step?.frame.seated).toBe(0);
    if(state.phase==='seated')break;
  }
  const stool=scene.getObjectByName('pond-stool')!;
  function checkSeat(){
    expect(stool.visible).toBe(true);
    const hip=at('pelvis');
    expect(hip.y).toBeLessThan(normal-.16);
    expect(Math.hypot(hip.x-stool.position.x,hip.z-stool.position.z)).toBeLessThan(.001);
    for(const side of ['R','L']){
      expect(at('knee.'+side).y).toBeCloseTo(hip.y,5);
      expect(at('sole.'+side).y).toBeCloseTo(0,5);
    }
  }
  checkSeat();
  tick(false);
  expect(at('pelvis').y).toBeLessThan(normal);
  for(let i=0;i<20;i++)tick(false);
  expect(stool.visible).toBe(false);
  expect(at('pelvis').y).toBeCloseTo(normal,4);
  const start=model.position.clone();
  for(let i=0;i<120;i++)tick(false);
  expect(model.position.distanceTo(start)).toBeGreaterThan(.04);
  const before={...eye},pos=model.position.clone();
  tick(true,true);
  expect(distance(before,eye)).toBe(0);
  expect(model.position.distanceTo(pos)).toBe(0);
  expect(stool.visible).toBe(false);
  for(let i=0;i<600;i++)if(tick(true,false,true)?.phase==='seated')break;
  checkSeat();
  view.sync([],barriers);tick(true);
  expect(scene.children).toHaveLength(0);
  expect(stool.visible).toBe(false);
  view.dispose();
  expect(stool.parent).toBeNull();
});
