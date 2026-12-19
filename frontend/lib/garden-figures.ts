import {holdTile,type TableGrip} from './mahjong-grip';
import type {Offset} from './garden-activity';
import type { SpeechPose } from './garden-first-person';
import { pondStool, type PondStep } from './garden-pond-seat';
import { expression } from './biped-expression';
import { cameraWalker } from './biped-camera';
import { footwork } from './biped-motion';
import { yardScale } from './biped-travel';
import * as T from 'three';
import { volumeSequence } from './garden-volume';
import { autoWalk } from './garden-auto-walk';
import { AUTH_CHANGED, getToken } from './auth';
import { imageUrl } from './contracts';
import { privateImageBlob } from './private-images';
import { loadPrivateMotionShared } from './private-motion';
import { areaAt, front } from './garden-floor';
import { clamp, distance, type Point } from './garden-view';
import { residentWalks, type Resident } from './garden-residents';
import type { furnish } from './garden-scenery';

// Only a walking camera can get in the way of a resident. The fixed
// table camera may sit almost directly above their footprint.
type Viewer=Point & {atTable?:boolean;tableTime?:number};

function paint(width:number,height:number,draw:(ctx:CanvasRenderingContext2D)=>void) {
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  if(ctx) draw(ctx);
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}

function badge(name:string) {
  return paint(320,84,ctx=>{
    ctx.fillStyle='rgba(31,57,48,.92)';
    ctx.beginPath();ctx.roundRect(2,2,316,80,40);ctx.fill();
    ctx.font='bold 40px sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff9df';
    ctx.fillText(name,160,44,276);
  });
}

function sprite(map:T.Texture) {
  return new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthWrite:false,alphaTest:.04}));
}

function figure(person:Resident,scene:T.Scene,shadow:ReturnType<typeof furnish>['shadow'],token:string|null) {
  const controller=new AbortController(),{signal}=controller;
  const label=sprite(badge(person.name));
  const foot=shadow(0,0,.84,.46);
  foot.renderOrder=-1;
  // The same nameplate stays clickable if there is no usable artwork.
  const body=sprite(label.material.map!);
  body.visible=label.visible=foot.visible=false;
  scene.add(body,label);
  const actor=person.biped?cameraWalker(person.biped):undefined;
  const digits=actor?.limbs.map(({palm})=>palm.children.filter(node=>node.position.y<-.035)
    .map(node=>({node,rest:node.quaternion.clone()})));
  const chestRest=actor?.chest.position.clone();
  const animate=actor?expression(actor,person.id):undefined;
  const model=actor?new T.Group():undefined;
  const finishes=new Set<T.Material>();
  if(model && actor) {
    model.name='garden-biped';
    model.scale.setScalar(yardScale);
    model.add(actor.root);
    model.visible=false;
    scene.add(model);
    for(const part of actor.parts) for(const m of [part.material].flat()) finishes.add(m);
  }
  let rig:ReturnType<typeof autoWalk>;
  let walk:{sequence:NonNullable<ReturnType<typeof volumeSequence>>;map:T.Texture;count:number;fps:number;aspect:number}|undefined;
  const current=()=>!signal.aborted && !!token && token===getToken();
  async function picture(src:string,auth:string) {
    const blob=await privateImageBlob(src,auth,AbortSignal.any([signal,AbortSignal.timeout(10000)]));
    if(!current() || blob.type==='image/svg+xml') return;
    const url=URL.createObjectURL(blob);
    try {
      const image=new Image();image.src=url;await image.decode();
      if(!current()) return;
      rig=autoWalk(image);
      if(rig) {
        rig.mesh.visible=false;
        scene.add(rig.mesh);
      }
    } finally {URL.revokeObjectURL(url);}
  }
  async function steps(auth:string) {
    const request=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
    const pack=await loadPrivateMotionShared(person.id,auth,request,'walk');
    try {
      const asset=pack.asset;
      if(!current() || !asset?.spriteUrl || asset.activity!=='walk' || asset.frameCount<2) return;
      const image=new Image();image.src=asset.spriteUrl;await image.decode();
      if(!current() || image.naturalWidth!==asset.frameWidth*asset.frameCount || image.naturalHeight!==asset.frameHeight) return;
      const map=new T.Texture(image);
      map.colorSpace=T.SRGBColorSpace;map.repeat.x=1/asset.frameCount;map.needsUpdate=true;
      try {
        const sequence=volumeSequence(map,asset.frameCount,1,.04);
        if(!sequence) return;
        sequence.mesh.visible=false;
        scene.add(sequence.mesh);
        walk={sequence,map,count:asset.frameCount,fps:asset.fps,aspect:asset.frameWidth/asset.frameHeight};
      } finally {if(!walk) map.dispose();}
    } finally {pack.dispose();}
  }
  const source=actor?null:imageUrl(person.image_path);
  let loading=!!(token && source);
  async function load(auth:string,src:string) {
    // Preserve hand-authored steps and avoid decoding another image for them.
    try {
      await steps(auth).catch(()=>{});
      if(current() && !walk) await picture(src,auth).catch(()=>{});
    } finally {
      loading=false;
    }
  }
  if(token && source) void load(token,source);
  let lastYaw=0;
  function draw(p:Point,eye:Viewer,step:number,moving:boolean,hidden:boolean,time:number,yaw:number,pose?:ReturnType<typeof footwork>,elapsed=0,fade=1,speech?:SpeechPose,dt=0,reach=0,offset?:Offset,handling=false,grip?:TableGrip) {
    if(offset)p={x:p.x+offset.x,z:p.z+offset.z};
    // During an in-place turn keep the last pose, including its geometry
    // and UVs. A real stop or pause still returns to the resting pose.
    const pivoting=!moving && yaw!==lastYaw;
    lastYaw=yaw;
    const d=distance(p,eye);
    const visible=!hidden && !loading && (eye.atTable || d>.58);
    body.visible=visible && !model && !rig && !walk;
    if(walk) walk.sequence.mesh.visible=visible;
    label.visible=foot.visible=visible && !!(walk || rig || model);
    if(model) model.visible=visible;
    if(rig) rig.mesh.visible=visible;
    if(!visible) return;
    const base=(p.z<front ? .069 : 0)+(offset?.lift??0);
    const opacity=eye.atTable?1:clamp((d-.58)/(offset?.lift ? .29 : .85),0,1)*fade;
    const size=clamp(d*.19,.31,1.66);
    const height=actor?1.26-(pose?.seated??0)*.193:rig?.height??(walk?1.12/Math.max(1,walk.aspect):0);
    if(model && actor){
      model.position.set(p.x,base,p.z);
      model.rotation.z=offset?.roll??0;
      if(offset?.lift)foot.visible=false;
      for(const finger of digits!.flat())finger.node.quaternion.copy(finger.rest);
      actor.chest.position.copy(chestRest!);
      actor.apply(pose??footwork(0,1,yaw,.34,0),elapsed);
      if(!handling && reach && (pose?.seated || offset)){
        actor.chest.rotation.x+=reach*.16;
        const arm=actor.limbs[1];
        arm.shoulder.rotation.x-=reach*.67;
        arm.elbow.rotation.x+=reach*.48;
      }
      const active=speech?.id===person.id?speech:undefined;
      const audible=!!active && performance.now()<active.until;
      const diff=Math.atan2(eye.x-p.x,eye.z-p.z)-yaw;
      animate?.(dt,time,Math.atan2(Math.sin(diff),Math.cos(diff)),moving,pose?.seated??0,
        audible,active?.phase,audible?active.open:0,audible?active.width:0);
      if(eye.tableTime!==undefined && !active?.phase){
        const t=eye.tableTime+person.id*.83;
        actor.neck.rotation.y+=.38*Math.sin(t*1.4)*(1-reach);
        actor.neck.rotation.x+=.08*Math.sin(t*1.89)-.11;
        actor.chest.rotation.y+=.09*Math.sin(t*1.4);
        actor.limbs[0].elbow.rotation.x-=.16*(1+Math.sin(t*1.89));
      }
      if(handling && pose?.seated && reach){
        // Turn the near shoulder forward. Clear the wooden edge on the way
        // out and back without changing hand size, bone lengths or footprints.
        const index=grip?.hand===1?0:1;
        const arm=actor.limbs[index];
        const low=actor.chest.position.y<.18;
        const tilt=.52*reach;
        actor.chest.position.z+=actor.chest.position.y*Math.sin(tilt);
        actor.chest.position.y*=Math.cos(tilt);
        actor.chest.rotation.x+=tilt;
        actor.chest.rotation.y=T.MathUtils.lerp(actor.chest.rotation.y,-.42*arm.side,reach);
        actor.neck.rotation.x-=.18*reach;
        arm.shoulder.rotation.x-=(low?1.90:1.61)*reach+.30*Math.sin(Math.PI*reach);
        arm.shoulder.rotation.z+=.38*reach*arm.side;
        arm.elbow.rotation.x+=.92*reach;
        arm.elbow.rotation.z+=.31*reach*arm.side;
        if(grip){
          holdTile(grip,{upper:arm.shoulder,lower:arm.elbow,tip:arm.wrist,chest:actor.root,legs:actor.limbs},'hand');
          for(const {node} of digits![index])node.rotateX(.62*grip.closed);
        }
      }
      for(const m of finishes){
        m.opacity=opacity;
        if(m.transparent!==(opacity<1)){m.transparent=opacity<1;m.needsUpdate=true;}
      }
    } else if(rig) {
      rig.mesh.position.set(p.x,base,p.z);
      rig.mesh.rotation.y=yaw;
      rig.mesh.material.opacity=opacity;
      if(!pivoting) rig.pose(step,moving);
    } else if(walk) {
      if(!pivoting) walk.sequence.show(moving ? Math.floor(time*walk.fps)%walk.count : 0);
      const {mesh}=walk.sequence;
      mesh.position.set(p.x,base,p.z);
      mesh.rotation.y=yaw;
      mesh.scale.setScalar(height);
      mesh.material.opacity=opacity;
    } else {
      body.position.set(p.x,base+.35,p.z);
      body.scale.set(size,size*84/320,1);
    }
    foot.position.set(p.x,base+.023,p.z);
    const roll=offset?.roll??0;
    label.position.set(p.x-.55*Math.sin(roll),base+height*Math.cos(roll)+.39*Math.sin(roll)+.08+size*.09,p.z);
    label.scale.set(size,size*84/320,1);
    body.material.opacity=label.material.opacity=opacity;
  }
  function release() {
    controller.abort();
    scene.remove(body,label,foot);
    if(model && actor){
      scene.remove(model);
      new Set(actor.parts.map(part=>part.geometry)).forEach(g=>g.dispose());
      finishes.forEach(m=>m.dispose());
    }
    // Feet share scene geometry/material with the original walkers.
    label.material.map?.dispose();
    body.material.dispose();label.material.dispose();
    if(rig) {scene.remove(rig.mesh);rig.dispose();}
    walk?.sequence.dispose();walk?.map.dispose();
  }
  return {person,get body(){return model??rig?.mesh??walk?.sequence.mesh??body;},label,draw,release};
}

export function gardenFigures(scene:T.Scene,shadow:ReturnType<typeof furnish>['shadow']) {
  const walks=residentWalks();
  const roster=new Map<number,ReturnType<typeof figure>>();
  let last:Resident[]|undefined;
  let bounds:Parameters<typeof walks.sync>[1];
  const token=getToken();
  let signedOut=false;
  const stool=pondStool();
  function clear() {
    stool.root.visible=false;stool.root.removeFromParent();
    for(const actor of roster.values()) actor.release();
    roster.clear();last=undefined;
  }
  function account() {
    if(token!==getToken()) {
      signedOut=true;
      clear();
      walks.routes.clear();
    }
  }
  window.addEventListener(AUTH_CHANGED,account);
  window.addEventListener('storage',account);
  function sync(people:Resident[],nextBounds:NonNullable<typeof bounds>) {
    if(signedOut || (last===people && bounds===nextBounds)) return;
    last=people;bounds=nextBounds;
    walks.sync(people,nextBounds);
    for(const [id,actor] of roster) {
      const person=people.find(p=>p.id===id);
      if(!person || person.name!==actor.person.name || person.image_path!==actor.person.image_path || JSON.stringify(person.biped)!==JSON.stringify(actor.person.biped)) {
        actor.release();roster.delete(id);
      }
    }
    for(const person of people) {
      if(!roster.has(person.id)) roster.set(person.id,figure(person,scene,shadow,token));
    }
  }
  function pondGuest(preferred?:number){
    const caller=preferred!==undefined?walks.routes.get(preferred):undefined;
    if(preferred!==undefined && caller?.design)return {id:preferred,design:caller.design,pos:{...caller.pos},yaw:caller.yaw};
    for(const [id,{design,pos,yaw}] of walks.routes){
      if(design)return {id,design,pos:{...pos},yaw};
    }
  }
  let elapsed=0;
  function update(eye:Viewer,dt:number,paused:boolean,hidden:boolean,time:number,others:Point[],
    step?:PondStep,fade=1,speech?:SpeechPose,destination?:Point,tableSteps?:PondStep[],motion?:{id:unknown;amount:number;handling?:boolean;grip?:TableGrip},offsets?:ReadonlyMap<number|string,Offset>) {
    if(!paused&&!hidden)elapsed+=dt;
    const seatedSteps=tableSteps??(step?[step]:[]);
    for(const step of seatedSteps){
      const guest=walks.routes.get(step.id);
      if(!guest)continue;
      // Keep the route in sync throughout the walk. Cancelling must never
      // restore the position or the half-finished plan from before the trip.
      if(guest.path.length)guest.path=[];
      guest.plan=undefined;
      guest.pos.x=step.x;guest.pos.z=step.z;
      guest.yaw=step.frame.yaw;guest.pose=step.frame;
      guest.moving=step.frame.action==='行走';
      guest.delay=0;guest.wait=.32;
    }
    stool.root.visible=!!step?.frame.seated && walks.routes.has(step.id) && !hidden;
    if(stool.root.visible && step){
      if(!stool.root.parent)scene.add(stool.root);
      stool.root.position.set(step.seat.x,0,step.seat.z);
    }else stool.root.removeFromParent();
    if(!step && !tableSteps) walks.update(eye,dt,paused || hidden,others,speech?.phase && typeof speech.id==='number'?speech.id:undefined,destination);
    for(const [id,actor] of roster){
      const route=walks.routes.get(id);
      if(route) actor.draw(route.pos,eye,route.step,route.moving,hidden || (!!tableSteps && !tableSteps.some(s=>s.id===id)),time,route.yaw,route.pose,elapsed,fade,speech,dt,motion && (motion.id===id || offsets?.has(id))?motion.amount:0,offsets?.get(id),motion?.handling && motion.id===id,motion?.id===id?motion.grip:undefined);
    }
  }
  function pick(ray:T.Raycaster,eye:Point) {
    let best:{id:number;distance:number}|undefined;
    for(const [id,actor] of roster) {
      const route=walks.routes.get(id);
      if(!route || areaAt(route.pos)!==areaAt(eye) || !actor.body.visible) continue;
      const hit=ray.intersectObjects(actor.label.visible?[actor.body,actor.label]:[actor.body],true)[0];
      if(hit && (!best || hit.distance<best.distance)) best={id,distance:hit.distance};
    }
    if(!best) return;
    // Respect walls, furniture and opaque props between the eye and the sprite.
    const far=ray.far;
    ray.far=best.distance-.01;
    const blocked=ray.intersectObjects(scene.children.filter(o=>o.visible && o.name!=='garden-biped'),true).some(({object})=>object instanceof T.Mesh &&
      object.visible && !Array.isArray(object.material) && !object.material.transparent);
    ray.far=far;
    return blocked?undefined:best;
  }
  return {sync,update,pick,pondGuest,invite:walks.invite,dispose(){
    stool.dispose();
    window.removeEventListener(AUTH_CHANGED,account);
    window.removeEventListener('storage',account);
    clear();
  }};
}
