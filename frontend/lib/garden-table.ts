import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {takeFromWall,wallPosition,tablePose,type TileTravel} from './mahjong-reach';
import type {TableGrip} from './mahjong-grip';
import {seatedPlayer} from './mahjong-player';
import {applyHomeMahjongFace,setHomeMahjongFaceExposed} from './living-home-mahjong-faces';
import {createHomeMahjongGameView} from './living-home-mahjong-game-view';
import type {company} from './garden-company';
import {steer} from './garden-heading';
import {accessible,barriers,clamp,trail,walkTrail,type Point,type Viewpoint} from './garden-view';
import {pondVisit,type PondGuest} from './garden-pond-seat';
import type {Walker} from './garden-walk';
import type {Seat,SceneTable} from './yard-mahjong';

// Offset the camera only. Walking coordinates and table ownership stay unchanged.
export function seatCamera(center:Point,closeUp:boolean){
  const x=closeUp?0:.78,z=closeUp ? .32 : 1.53,height=closeUp?1.73:1.65;
  return {x:center.x+x,z:center.z+z,height,yaw:Math.atan2(-x,z),pitch:-Math.atan2(height-.43,Math.hypot(x,z))};
}

// The biped's seated pelvis sits 0.195 behind the planted feet.
const guestFeet=.81;
const sides=[[0,1],[-1,0],[0,-1],[1,0]];
type Companion=Point & {yaw:number;path:Point[];sit:number};
function offset(center:Point,i:number,r:number){
  const [x,z]=sides[i];
  return {x:center.x+x*r,z:center.z+z*r};
}
function turn(actor:{yaw:number},angle:number,dt:number){
  const delta=angle-actor.yaw;
  actor.yaw+=clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-dt*3.8,dt*3.8);
}
export function tableJourney(eye:Viewpoint,friends:ReturnType<typeof company>,bounds:typeof barriers,
  guest:(id:number)=>PondGuest|undefined,seats:Seat[],labels?:Map<number,string>){
  const human=seats[0]==='me';
  for(const [x,z] of [[2,-.9],[4,-1.9],[1,-2.5],[2.5,1.35],[.1,-.15],[4.05,1]]){
    if(bounds.some(b=>x+1.44>=b.left && x-1.44<=b.right && z+1.44>=b.back && z-1.44<=b.front))continue;
    const center={x,z};
    const blocked=[...bounds,{left:x-.79,right:x+.79,back:z-.79,front:z+.79}];
    const path=trail(eye,offset(center,0,human?1.69:2.03),undefined,blocked);
    if(!accessible(eye,blocked)||!path.length)continue;
    const places=new Map<Walker,Companion>();
    const visits:NonNullable<ReturnType<typeof pondVisit>>[]=[];
    const ready=seats.every((id,i)=>{
      const [dx,dz]=sides[i],yaw=Math.atan2(-dx,-dz);
      if(id==='me')return true;
      if(typeof id==='number'){
        if(labels?.has(id))return true;
        const person=guest(id);
        if(person?.id!==id||!accessible(person.pos,blocked))return false;
        const visit=pondVisit(person,blocked,{feet:offset(center,i,guestFeet),yaw});
        if(!visit)return false;
        visits.push(visit);
      }else{
        const start=friends.position(id);
        const route=trail(start,offset(center,i,1.13),undefined,blocked);
        if(!accessible(start,blocked)||!route.length)return false;
        places.set(id,{...start,yaw:friends.appearance(id,true).yaw,path:route,sit:0});
      }
      return true;
    });
    if(!ready)continue;
    let lower=0;
    return {center,places,seats,bounds:JSON.stringify(bounds),
      release(){for(const [id,actor] of places)friends.leavePond(id,actor,actor.yaw);},
      update(dt:number,leaving:boolean){
        let arrived=true;
        if(!leaving){
          const p=path[0];
          turn(eye,p?Math.atan2(p.x-eye.x,eye.z-p.z):0,dt);
          if(p)walkTrail(eye,path,dt*2);
          arrived=!path.length && Math.cos(eye.yaw)>.999;
          for(const actor of places.values()){
            if(actor.path.length){
              walkTrail(actor,actor.path,dt*1.28*steer(actor,actor,actor.path[0],dt));
              arrived=false;
            }else{
              const goal=Math.atan2(x-actor.x,z-actor.z);
              turn(actor,goal,dt);
              if(Math.cos(goal-actor.yaw)<.999)arrived=false;
            }
          }
          arrived=arrived && visits.every(v=>v.arrived);
        }
        lower=clamp(lower+(leaving?-1:arrived?1:0)*dt*1.65,0,1);
        const sit=lower*lower*(3-2*lower);
        for(const actor of places.values())actor.sit=sit;
        const steps=visits.map(v=>({id:v.id,seat:v.seat,...v.sample(leaving?0:dt,sit)}));
        const pitch=leaving?-.135:path.length?-.23:human?-.45:-.855;
        eye.pitch+=clamp(pitch-eye.pitch,-dt,dt);
        return {height:1.52+sit*(human?-.27:1.34),steps,seated:lower===1,finished:leaving && !lower};
      }};
  }
}

// The archived tile renderer uses a .804 m reference surface and seat zero
// on the far side. Rotate its anchor rather than translating individual hands.
export function gardenTable(scene:T.Scene,center:Point,seats:Seat[],labels?:Map<number,string>){
  const root=new T.Group(),anchor=new T.Group();
  root.position.set(center.x,0,center.z);
  anchor.name='home-mahjong-table';anchor.userData.physicalWall=true;anchor.rotation.y=Math.PI;anchor.position.y=.43-.804;
  root.add(anchor);scene.add(root);
  const wood=new T.MeshStandardMaterial({color:0x854427,roughness:.65});
  const trim=new T.MeshStandardMaterial({color:0xdda963,metalness:.32});
  const felt=new T.MeshStandardMaterial({color:0x16634d,roughness:.97});
  const jade=new T.MeshStandardMaterial({color:0x53b39c,roughness:.48});
  const ivory=new T.MeshStandardMaterial({color:0xffefd1});
  const lamp=new T.MeshBasicMaterial({color:0xffda75});
  const shapes=new Map<string,T.BufferGeometry>();
  function box(x:number,y:number,z:number,w:number,h:number,d:number,m:T.Material){
    const key=[w,h,d].join();
    if(!shapes.has(key))shapes.set(key,new RoundedBoxGeometry(w,h,d,2,.012));
    const obj=new T.Mesh(shapes.get(key),m);
    obj.position.set(x,y,z);obj.receiveShadow=true;obj.castShadow=true;
    root.add(obj);return obj;
  }
  box(0,.37,0,1.39,.094,1.39,wood);
  box(0,.416,0,1.31,.015,1.31,trim);
  box(0,.422,0,1.28,.016,1.28,felt);
  for(const u of [-.56,.56])for(const v of [-.56,.56])box(u,.165,v,.082,.33,.082,wood);
  const cards:T.Sprite[]=[];
  seats.forEach((id,i)=>{
    const [dx,dz]=sides[i],ground=typeof id==='string'&&id!=='me';
    const y=ground?.022:.207,r=ground?1.13:typeof id==='number'?guestFeet+.195:1.077;
    const x=dx*r,z=dz*r;
    if(typeof id==='number' && labels?.has(id)){
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=80;
      const ctx=canvas.getContext('2d');
      if(ctx){
        ctx.fillStyle='#184038';ctx.fillRect(0,0,320,80);
        ctx.fillStyle='#ffedc7';ctx.textAlign='center';ctx.font='bold 38px sans-serif';
        ctx.fillText(labels.get(id)!,160,52,302);
        const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
        const card=new T.Sprite(new T.SpriteMaterial({map}));
        card.position.set(x,.63,z);card.scale.set(.71,.177,1);root.add(card);cards.push(card);
      }
    }
    box(x,y,z,.42,.042,.42,wood);
    box(x,y+.016,z,.375,.022,.375,felt);
    if(!ground)for(const u of [-.15,.15])for(const v of [-.15,.15])box(x+u,y/2,z+v,.039,y,.039,wood);
    for(const sign of [-1,1])box(x+dx*.22+dz*.18*sign,y+.14,z+dz*.22+dx*.18*sign,.033,.31,.033,wood);
    box(x+dx*.22,y+.29,z+dz*.22,dx?.04:.4,.082,dz?.04:.4,wood);
  });
  const player=seats[0]==='me'?seatedPlayer():undefined;
  if(player){root.add(player.root);player.root.visible=false;}
  const wall=new T.InstancedMesh(new T.BoxGeometry(.039,.027,.054),ivory,88);
  const backs=new T.InstancedMesh(new T.BoxGeometry(.033,.006,.048),jade,88);
  root.add(wall,backs);
  let pile:number[]=[];
  function stack(amount:number,side:number){
    const taken=amount===pile.length-1?takeFromWall(pile,side):undefined;
    if(pile.length!==amount)pile=Array.from({length:amount},(_,i)=>i);
    wall.count=backs.count=amount;
    const item=new T.Object3D();
    for(const [i,index] of pile.entries()){
      item.position.copy(wallPosition(index));
      item.rotation.y=Math.floor(index/2)%2?Math.PI/2:0;
      item.updateMatrix();wall.setMatrixAt(i,item.matrix);
      item.position.y+=.017;item.updateMatrix();backs.setMatrixAt(i,item.matrix);
    }
    wall.instanceMatrix.needsUpdate=backs.instanceMatrix.needsUpdate=true;
    return taken===undefined?undefined:{from:wallPosition(taken),sourceSide:Math.floor(taken/2)%4};
  }
  const tile=box(0,0,0,.045,.032,.059,ivory);
  tile.name='mahjong-transfer';
  const back=box(0,0,0,.038,.006,.052,jade);
  tile.add(back);back.position.y=.017;
  const active=box(0,0,0,.14,.012,.025,lamp);
  const view=createHomeMahjongGameView(scene);
  let last:object|undefined,lastId:number|undefined,t=1;
  let returnMotion:{id:Seat;amount:number;handling?:boolean;grip?:TableGrip}|undefined;
  let settledFor=0,clock=0;
  let path:TileTravel|undefined;
  let pickedIndex:number|undefined;
  let previousHand:readonly string[]=[];
  const up=new T.Vector3(0,1,0);
  function paint(input:SceneTable,dt:number,reduced=false){
    const {paused}=input;
    if(player)player.root.visible=true;
    const relay='broadcast' in input?input.broadcast:undefined;
    const game=relay?.game;
    const local='snapshot' in input?input.snapshot:undefined;
    if(!local && !game)return;
    const event=game?.last_event;
    const e=event?{actorId:seats.indexOf(event.character_id)+1,id:event.seq,kind:event.kind}:local?.lastEvent;
    const turn=game?seats.indexOf(game.turn_character_id)+1:local?.turnActorId;
    const s=(game??local)!;
    const fresh=s!==last;
    const side=(e?.actorId??1)-1;
    if(fresh){
      const source=stack(game?.wall_remaining??local!.wallRemaining,side);
      const moved=last && e && side>=0 && e.id!==lastId;
      path=undefined;
      pickedIndex=undefined;
      if(moved && !reduced){
        const own=side===0 && !!player;
        const hand=local?.players[side].hand;
        const draw=e.kind==='draw';
        const count=hand?.length??game?.players.find(p=>p.character_id===event?.character_id)?.hand_count??0;
        const slot='playedIndex' in input?input.playedIndex:undefined;
        // Opponents always handle an anonymous back, never use their private index.
        const index=own && hand?(draw?hand.lastIndexOf(local?.lastEvent?.tile??''):
          slot??previousHand.indexOf(local?.lastEvent?.tile??'')):-1;
        const half=(count-(draw?1:0))/2;
        const wallX=source?.from.clone().applyAxisAngle(up,side*Math.PI/2).x??0;
        const direction=draw && source?.sourceSide===side && Math.abs(wallX)>.03?Math.sign(wallX):seats[side]==='tao'?1:-1;
        // Pick a public, anonymous slot based on hand length only. Anonymous
        // racks run right-to-left in the view, the player's rack left-to-right.
        const rackIndex=index>=0?index:Math.round(clamp(half-direction*2.5,0,2*half));
        const lateral=(rackIndex-half)*(own?.044:-.044);
        pickedIndex=rackIndex;
        const rack=new T.Vector3(lateral,own?.446:.462,.51).applyAxisAngle(up,-side*Math.PI/2);
        if(draw && source && s.phase==='hold'){
          path={side,draw,...source,to:rack};
        }else if(e.kind==='discard' && s.phase==='discard'){
          const total=local?local.players.reduce((n,p)=>n+p.discards.length,0):
            game!.players.reduce((n,p)=>n+p.discards.length,0);
          const i=local?local.players.slice(0,side+1).reduce((n,p)=>n+p.discards.length,0)-1:
            game!.players.flatMap(p=>p.discards).filter(d=>d.id<(event?.tile?.id??Infinity)).length;
          const to=new T.Vector3((6.5-i%14)*.036,.444,((Math.ceil(total/14)-1)/2-Math.floor(i/14))*.051);
          path={side,draw,from:rack,to};
        }
      }
      // Name cards have no hands. Show the settled public projection directly.
      if(path && [side,path.sourceSide??side].some(i=>{
        const id=seats[i];return typeof id==='number' && labels?.has(id);
      }))path=undefined;
      previousHand=local?.players[0].hand??[];
      t=path?0:1;
    }
    const prev=t;
    if(!paused){
      clock+=reduced?0:dt;
      t=reduced?1:Math.min(1,t+dt/('fast' in input && input.fast ? .64 : 1.02));
    }
    const carried=!!path && t<.84;
    if(fresh || (prev<.84 && !carried)){
      const progress=carried?0:1;
      if(relay)view.updatePublic(root,relay,progress,carried?pickedIndex:undefined);
      else view.update(root,{...local!,phaseProgress:progress},true,player?'mahjong-0':undefined,carried?pickedIndex:undefined);
    }
    lastId=e?.id;
    last=s;
    active.visible=!!turn && s.status==='playing';
    if(turn){
      const [dx,dz]=sides[turn-1];
      active.position.set(dx*.596,.438,dz*.596);active.rotation.y=dx?Math.PI/2:0;
    }
    const pose=path && t<1?tablePose(path,t):undefined;
    const motion=pose?.amount??0;
    const acting=pose?seats[pose.side]:undefined;
    returnMotion=motion && pose && acting!==undefined?{id:acting,amount:motion,handling:true}:undefined;
    // A quiet nod around the table, independent of turns, tile animation and scoring.
    if(local && local.status!=='playing' && !paused && !reduced){
      settledFor+=dt;
      const beat=settledFor/1.9,progress=beat%1;
      const first=e?.kind==='win'?e.actorId-1:0;
      const id=seats[(first+Math.floor(beat))%4];
      returnMotion={id,amount:.48*Math.sin(progress*Math.PI)**2};
    }else settledFor=0;
    player?.reach(returnMotion?.id==='me'?returnMotion.amount:0,acting==='me'?pose:undefined,clock);
    if(fresh){
      const discard=e?.kind==='discard'?(event?.tile?.face??local?.lastEvent?.tile):undefined;
      setHomeMahjongFaceExposed(tile,!!discard && applyHomeMahjongFace(tile,discard));
    }
    tile.visible=carried;
    back.visible=carried && !!path?.draw;
    if(carried && pose && path){
      const held=pose.grip===1;
      const faceDown=path.draw;
      tile.position.copy(pose.point);
      // Turn the anonymous back upright as it enters a concealed rack. Roll
      // a discard face up while still held, before sliding it on the felt.
      const upright=seats[side]==='me' || pose.side!==side?0:faceDown?pose.carry:1-pose.carry;
      const yaw=(s:number)=>s===3?Math.PI/2:-s*Math.PI/2;
      const turn=faceDown?T.MathUtils.lerp(yaw(path.sourceSide??side),yaw(side),T.MathUtils.smoothstep(t,.28,.60)):
        yaw(side)*(1-pose.carry);
      tile.rotation.set(upright*(faceDown?-1:1)*Math.PI/2,turn,0,'YXZ');
      tile.scale.y=1-.43*upright;
      if(returnMotion && acting!=='me'){
        // Do not display a floating proxy if a rig is missing or unloading.
        if(held)tile.visible=back.visible=false;
        returnMotion.grip={
          target:root.localToWorld(pose.point.clone()),
          forward:new T.Vector3(0,0,-1).applyAxisAngle(up,-pose.side*Math.PI/2),
          hand:pose.hand,weight:pose.weight,closed:pose.grip,
          bind(bone,offset){
            if(!held)return;
            tile.position.copy(root.worldToLocal(bone.localToWorld(offset.clone())));
            tile.visible=true;back.visible=faceDown;
          }
        };
      }
    }
  }
  return {paint,get clock(){return clock;},faceAt:view.faceAt,get motion(){return returnMotion;},dispose(){
    for(const card of cards){card.material.map?.dispose();card.material.dispose();}
    player?.dispose();
    for(const face of tile.children){
      if(face instanceof T.Mesh && face.userData.mahjongFaceOverlay){
        face.geometry.dispose();face.material.map?.dispose();face.material.dispose();
      }
    }
    wall.dispose();backs.dispose();wall.geometry.dispose();backs.geometry.dispose();
    view.dispose();root.removeFromParent();
    shapes.forEach(g=>g.dispose());
    for(const m of [wood,trim,felt,jade,ivory,lamp])m.dispose();
  }};
}
