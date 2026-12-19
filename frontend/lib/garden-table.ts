import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {createHomeMahjongGameView} from './living-home-mahjong-game-view';
import type {company} from './garden-company';
import {steer} from './garden-heading';
import {accessible,barriers,clamp,trail,walkTrail,type Point,type Viewpoint} from './garden-view';
import {pondVisit,type PondGuest} from './garden-pond-seat';
import type {Walker} from './garden-walk';
import type {Seat,SceneTable} from './yard-mahjong';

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
        const visit=pondVisit(person,blocked,{feet:offset(center,i,.88),yaw});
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
    const y=ground?.022:.207,r=ground?1.13:1.077;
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
  const wall=new T.InstancedMesh(new T.BoxGeometry(.039,.027,.054),ivory,88);
  const backs=new T.InstancedMesh(new T.BoxGeometry(.039,.006,.054),felt,88);
  root.add(wall,backs);
  function stack(amount:number){
    wall.count=backs.count=amount;
    const item=new T.Object3D();
    for(let i=0;i<amount;i++){
      const [dx,dz]=sides[Math.floor(i/2)%4],along=(Math.floor(i/8)-5)*.043;
      item.position.set(dx*.302+dz*along,.445+(i%2)*.035,dz*.302-dx*along);
      item.rotation.y=dx?Math.PI/2:0;
      item.updateMatrix();wall.setMatrixAt(i,item.matrix);
      item.position.y+=.017;item.updateMatrix();backs.setMatrixAt(i,item.matrix);
    }
    wall.instanceMatrix.needsUpdate=backs.instanceMatrix.needsUpdate=true;
  }
  const tile=box(0,0,0,.045,.032,.059,ivory);
  const active=box(0,0,0,.14,.012,.025,lamp);
  const view=createHomeMahjongGameView(scene);
  let last:object|undefined,lastId:number|undefined,t=1;
  let returnMotion:{id:Seat;amount:number}|undefined;
  function paint(input:SceneTable,dt:number){
    const {paused}=input;
    const relay='broadcast' in input?input.broadcast:undefined;
    const game=relay?.game;
    const local='snapshot' in input?input.snapshot:undefined;
    if(!local && !game)return;
    const event=game?.last_event;
    const e=event?{actorId:seats.indexOf(event.character_id)+1,id:event.seq,kind:event.kind}:local?.lastEvent;
    const turn=game?seats.indexOf(game.turn_character_id)+1:local?.turnActorId;
    const s=(game??local)!;
    const fresh=s!==last;
    if(fresh)stack(game?.wall_remaining??local!.wallRemaining);
    if(fresh)t=last && e?.id!==lastId?0:1;
    const prev=t;
    if(!paused)t=Math.min(1,t+dt*2.9);
    const flying=e && e.actorId>0 && ((e.kind==='draw' && s.phase==='hold') || (e.kind==='discard' && s.phase==='discard'));
    if(fresh || (prev<1 && t===1)){
      if(relay)view.updatePublic(root,relay,t);
      else view.update(root,{...local!,phaseProgress:t},true);
    }
    lastId=e?.id;
    last=s;
    active.visible=!!turn && s.status==='playing';
    if(turn){
      const [dx,dz]=sides[turn-1];
      active.position.set(dx*.596,.438,dz*.596);active.rotation.y=dx?Math.PI/2:0;
    }
    const motion=flying && !paused?Math.sin(Math.PI*t):0;
    returnMotion=motion && e ? {id:seats[e.actorId-1],amount:motion}:undefined;
    tile.visible=!!flying && (t<1 || e.kind==='draw');
    if(tile.visible && e){
      const [dx,dz]=sides[e.actorId-1],a=e.kind==='draw'?t:1-t;
      tile.position.set(dx*a*.49+dz*.34*a,.49+.23*Math.sin(t*Math.PI),dz*a*.49+dx*.34*a);
      tile.rotation.y=dx?Math.PI/2:0;
    }
  }
  return {paint,get motion(){return returnMotion;},dispose(){
    for(const card of cards){card.material.map?.dispose();card.material.dispose();}
    wall.dispose();backs.dispose();wall.geometry.dispose();backs.geometry.dispose();
    view.dispose();root.removeFromParent();
    shapes.forEach(g=>g.dispose());
    for(const m of [wood,trim,felt,ivory,lamp])m.dispose();
  }};
}
