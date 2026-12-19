import * as T from 'three';
import { createHomeTelevisionPrograms, type HomeTelevisionChannel } from './living-home-television-program';
import { clamp, type Point } from './garden-view';
import {participants,teaAngle} from './garden-formation';
import type { Outing } from './garden-activity';

export function activityProps(scene:T.Scene,plan:Outing){
  const root=new T.Group(),program=createHomeTelevisionPrograms();
  scene.add(root);
  function add(parent:T.Group,shape:T.BufferGeometry,color:number,x:number,y:number,z:number){
    const mesh=new T.Mesh(shape,new T.MeshStandardMaterial({color,roughness:.58}));
    mesh.position.set(x,y,z);parent.add(mesh);
    return mesh;
  }
  const tea=plan.kind==='tea',tv=plan.kind==='television';
  const ids=participants(plan),multi=ids.length>1;
  const stool=new T.Group(),mat=new T.Group();
  if(plan.kind==='bench' && ids.length===3){
    root.add(stool);
    add(stool,new T.CylinderGeometry(.33,.32,.08,32),0xca9565,0,.444,0);
    for(const x of [-.18,.18])for(const z of [-.18,.18])
      add(stool,new T.CylinderGeometry(.034,.043,.42,12),0x765338,x,.21,z);
  }
  if(plan.kind==='sleep' && ids.length===3){
    root.add(mat);
    add(mat,new T.BoxGeometry(1.96,.14,.91),0xb7906c,0,.13,0);
    add(mat,new T.BoxGeometry(1.92,.055,.88),0x719686,0,.222,0);
    add(mat,new T.BoxGeometry(.35,.13,.75),0xeee2cf,-.73,.31,0);
  }
  if(tv){
    root.position.set(-3.67,0,-9.39);
    root.rotation.y=-.58;
    add(root,new T.BoxGeometry(1.54,.067,.38),0x684631,0,.61,0);
    for(const x of [-.63,.63]){
      add(root,new T.BoxGeometry(.065,.57,.29),0x553627,x,.34,0);
      add(root,new T.BoxGeometry(.07,.14,.18),0x222224,x*.77,.69,0);
    }
    add(root,new T.BoxGeometry(1.49,.842,.072),0x201f1e,0,1.154,0);
    const screen=new T.Group();
    screen.name='home-television-screen';screen.scale.setScalar(.70);
    screen.rotation.y=Math.PI;screen.position.set(0,1.154,.021);root.add(screen);
  }
  if(tea){
    // A low tea table leaves the shorter terracotta character in view.
    if(ids.includes('tao'))root.scale.set(multi?1.16:.87,.54,multi?1.16:.9);
    else if(multi)root.scale.set(1.16,1,1.16);
    add(root,new T.CylinderGeometry(.56,.54,.064,48),0xb07843,0,.58,0);
    add(root,new T.CylinderGeometry(.073,.098,.55,22),0x69422b,0,.275,0);
    add(root,new T.CylinderGeometry(.27,.29,.053,32),0x69422b,0,.027,0);
  }
  const cups=(tea?['me',...ids]:[]).map((person,i)=>{
    const side=i===0?1:-1;
    const angle=i===0?Math.PI:teaAngle(i-1,ids.length);
    const group=new T.Group();
    root.add(group);
    group.position.set(.14*side,.612,.29*side);
    const glaze=side===1?0xeed4a3:0x80ae9f;
    add(group,new T.CylinderGeometry(.104,.064,.138,32,1,true),glaze,0,.07,0).material.side=T.DoubleSide;
    add(group,new T.TorusGeometry(.104,.006,8,32),glaze,0,.139,0).rotation.x=Math.PI/2;
    add(group,new T.TorusGeometry(.049,.012,8,28),glaze,side*.1,.078,0);
    const liquid=add(group,new T.CylinderGeometry(.098,.063,.119,32),0xad5318,0,0,0);
    return {group,side,liquid,angle,person};
  });
  let cue=0,since=0,refill=false;
  return {
    update({amount,tray,elapsed,stool:seat,mat:bed}:{amount:number;tray?:Point;elapsed:number;stool?:Point;mat?:Point},next:Outing){
      root.visible=amount>0;
      if(!root.visible)return;
      if(seat)stool.position.set(seat.x,0,seat.z);
      if(bed)mat.position.set(bed.x,0,bed.z);
      if(tv)program.update(root,{elapsed,powered:amount===1,channel:(next.cue%3) as HomeTelevisionChannel});
      if(tea && tray){
        root.position.set(tray.x,0,tray.z);
        if(cue!==next.cue){refill=cue===3;cue=next.cue;since=elapsed;}
        const age=elapsed-since;
        const toast=cue===2?Math.sin(Math.PI*clamp(age/1.8,0,1)):0;
        const sip=cue===3?Math.sin(Math.PI*clamp(age/2.75,0,1)):0;
        const level=refill ? .54 : 0;
        for(const {group,side,liquid,angle,person} of cups){
          const fill=cue===0?0:cue===1?level+(1-level)*clamp(age*1.45-(side===1?.85:0),0,1):
            cue===3?1-.46*clamp((age-1)*1.5,0,1):1;
          liquid.scale.y=fill;liquid.position.y=.008+fill*.059;
          const lift=side===1?1.03:person==='tao'?.47:person==='xiaoq'?.78:.91;
          const reach=side===1?(multi?1.04:.63):typeof person==='number'?.67:.49;
          group.position.set(side*(.14-toast*.083-sip*.085),.612+toast*.27+sip*(lift/root.scale.y-.612),
            side*(.29-toast*.19+sip*(reach/root.scale.z-.29)));
          if(multi){
            const radius=.385-.18*toast+sip*(reach/root.scale.z-.385);
            group.position.x=Math.sin(angle)*radius;
            group.position.z=-Math.cos(angle)*radius;
            group.rotation.set(-.48*Math.pow(sip,4),-angle,0,'YXZ');
          }else group.rotation.x=side*.48*Math.pow(sip,4);
        }
        return toast+sip;
      }
    },
    dispose(){
      program.dispose();root.removeFromParent();
      root.traverse(m=>{if(m instanceof T.Mesh){m.geometry.dispose();m.material.dispose();}});
    },
  };
}
