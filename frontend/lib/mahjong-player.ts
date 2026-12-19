import {armBend,type HandPose} from './mahjong-reach';
import * as T from 'three';

// The local first seat represents the signed-in player. Accounts have no portrait
// field. Keep the stand-in local to this table, independent of companion models.
export function seatedPlayer(){
  const root=new T.Group();
  root.name='yard-mahjong-me';
  root.position.set(0,0,1.045);
  const sphere=new T.SphereGeometry(1,24,16);
  const palette=new Map<number,T.MeshStandardMaterial>();
  const top=0x367f82,trim=0x99cec2,pants=0x273345,shoe=0xf4ebda,skin=0xedb691,hair=0x35272a;
  function part(parent:T.Group,color:number,x:number,y:number,z:number,w:number,h:number,d:number){
    if(!palette.has(color))palette.set(color,new T.MeshStandardMaterial({color,roughness:.82}));
    const mesh=new T.Mesh(sphere,palette.get(color));
    mesh.position.set(x,y,z);mesh.scale.set(w,h,d);
    mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  const chest=new T.Group();
  chest.position.y=.3;root.add(chest);
  part(root,pants,0,.285,0,.156,.063,.119);
  part(chest,top,0,.148,-.025,.157,.193,.115).rotation.x=-.13;
  part(chest,trim,0,.278,-.052,.119,.044,.095);
  part(chest,skin,0,.314,-.049,.065,.075,.061);
  part(chest,skin,0,.424,-.072,.129,.14,.131);
  part(chest,hair,0,.478,-.047,.145,.126,.152);
  part(chest,hair,0,.416,.012,.134,.117,.095);
  part(chest,hair,-.042,.509,-.168,.108,.054,.049).rotation.z=.35;
  part(chest,hair,.071,.511,-.161,.079,.045,.045).rotation.z=-.43;
  for(const sign of [-1,1]){
    part(chest,hair,sign*.116,.455,-.112,.023,.064,.049);
    part(chest,skin,sign*.125,.402,-.054,.024,.035,.025);
    part(chest,hair,sign*.05,.416,-.195,.011,.016,.009);
    part(root,pants,sign*.084,.29,-.123,.072,.063,.166);
    part(root,pants,sign*.084,.18,-.23,.058,.145,.058).rotation.x=-.12;
    part(root,shoe,sign*.084,.046,-.259,.062,.046,.103);
  }
  const up=new T.Vector3(0,1,0);
  function arm(sign:number){
    const upper=part(root,top,0,0,0,.052,.13,.052);
    const lower=part(root,top,0,0,0,.045,.115,.045);
    const cuff=part(root,trim,0,0,0,.043,.022,.043);
    const elbow=part(root,top,0,0,0,.048,.048,.048);
    const wrist=part(root,skin,0,0,0,.029,.03,.03);
    const hand=new T.Group();
    hand.name=sign===1?'player-right-hand':'player-left-hand';
    root.add(hand);
    part(hand,skin,0,.051,.018,.048,.024,.049);
    const fingers=[-.024,-.007,.010,.027].map((x,i)=>{
      const joint=new T.Group();
      joint.position.set(x*sign,.051,.005);
      hand.add(joint);
      const length=i===3?.019:.024;
      part(joint,skin,0,0,-length,.010,.012,length+.007);
      const tip=part(joint,skin,0,-.021,-2*length,.010,.027,.011);
      tip.name='fingertip';
      return {joint,tip};
    });
    const thumb=part(hand,skin,0,.022,.039,.015,.034,.015);
    thumb.name='thumb';
    function segment(m:T.Mesh,a:T.Vector3,b:T.Vector3){
      m.position.lerpVectors(a,b,.5);
      m.quaternion.setFromUnitVectors(up,b.clone().sub(a).normalize());
    }
    return (pose:HandPose|undefined,time:number)=>{
      const active=pose?.hand===sign?pose:undefined;
      const amount=active?.amount??0,grip=active?.grip??0;
      const rest=new T.Vector3(sign*.225,.451+.006*Math.sin(time*2+sign),.616);
      if(active){
        rest.lerp(active.palm,amount);
        // Pinch with index and thumb, keeping the loose fingers off the face.
        rest.x+=sign*.024*amount;
      }
      rest.z-=root.position.z;
      const target=rest.clone().add(new T.Vector3(0,.058,.064));
      const shoulder=new T.Vector3(sign*.139,.241,-.045).applyMatrix4(chest.matrix);
      const solved=armBend(shoulder,target,sign);
      elbow.position.copy(solved.elbow);
      wrist.position.copy(solved.end);
      segment(upper,shoulder,elbow.position);
      segment(lower,elbow.position,wrist.position);
      cuff.position.lerpVectors(elbow.position,wrist.position,.88);
      cuff.quaternion.copy(lower.quaternion);
      hand.position.copy(rest).add(solved.end).sub(target);
      for(const [i,{joint,tip}] of fingers.entries()){
        joint.rotation.x=-.07*(1-amount)+(i>1?.24:-.28)*grip;
        tip.rotation.x=-.68+.94*grip;
        joint.rotation.y=(1.5-i)*sign*(.08-.06*grip);
      }
      thumb.position.x=sign*(-.029+.006*grip);
      thumb.rotation.z=sign*(-.76+.52*grip);
    };
  }
  const left=arm(-1),right=arm(1);
  return {root,reach(amount:number,pose?:HandPose,time=0){
    const lean=pose?pose.amount*T.MathUtils.clamp((.63-pose.palm.z)*1.94,.15,.75):.16*amount;
    chest.rotation.set(-.085-lean+.019*Math.sin(time*1.95),-.13*Math.sin(time*1.42)*(1-(pose?.amount??0)),0);
    // Follow a cross-body draw with the torso, keeping both forearms rigid.
    const lateral=pose?pose.palm.x-pose.hand*.115:0;
    chest.position.x=pose?T.MathUtils.clamp(lateral*.66,-.19,.19)*pose.amount:0;
    chest.position.z=-lean*.17;
    chest.position.y=.30+.055*lean;
    chest.updateMatrix();
    left(pose,time);right(pose,time);
  },
    dispose(){root.removeFromParent();sphere.dispose();palette.forEach(m=>m.dispose());}};
}
