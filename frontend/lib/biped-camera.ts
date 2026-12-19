import type { BipedDesign } from './biped-design';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { skeleton, size, sides } from './biped-motion';
import { buildPortrait, proportions } from './biped-portrait';

// Shutter and its object variants share one articulated body. Every part is mounted on
// one bone. No skin weights, projected portrait, sprite or downloaded mesh.
export function cameraWalker(spec?:BipedDesign) {
  const form=spec?.form??'camera';
  const style=spec && proportions(spec);
  const rig=skeleton(style);
  const {root,chest,head,neck}=rig;
  const parts:T.Mesh[]=[];
  function finish(color:number,roughness=.43,metalness=.08) {
    return new T.MeshStandardMaterial({color,roughness,metalness});
  }
  const green=finish(0x247475),dark=finish(0x164449),ink=finish(0x152c36);
  const rubber=finish(0x263337,.84),ivory=finish(0xffe4b8),gold=finish(0xe59b45,.34,.46);
  const orange=finish(0xe46a32),eye=finish(0x18191b,.15),glass=finish(0x17304b,.17,.32);
  const trim=finish(0x85d5bd),pad=finish(0xa24325),white=new T.MeshBasicMaterial({color:0xfff7df});
  if(spec) {
    green.color.set(spec.body);orange.color.set(spec.accent);
    dark.color.copy(green.color).multiplyScalar(.31);
    pad.color.copy(orange.color).multiplyScalar(.45);
    const metal=spec.material==='metal';
    for(const m of [green,orange,dark]){
      m.roughness=spec.material==='soft' ? .94:spec.material==='gloss' ? .18:metal ? .31:spec.material==='wood' ? .73:.48;
      m.metalness=metal ? .42:.04;
    }
  }
  const sphere=new T.SphereGeometry(1,32,20);
  const boxes=new Map<string,T.BufferGeometry>();
  const disc=new T.CylinderGeometry(1,1,1,48);
  function mount(node:T.Object3D,geometry:T.BufferGeometry,m:T.Material,x:number,y:number,z:number) {
    const part=new T.Mesh(geometry,m);
    part.position.set(x,y,z);
    part.castShadow=true;part.receiveShadow=true;
    parts.push(part);node.add(part);
    return part;
  }
  function oval(node:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number) {
    const obj=mount(node,sphere,m,x,y,z);
    obj.scale.set(w,h,d);
    return obj;
  }
  function box(node:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number,r:number) {
    const key=[w,h,d,r].join(':');
    if(!boxes.has(key)) boxes.set(key,new RoundedBoxGeometry(w,h,d,4,r));
    return mount(node,boxes.get(key)!,m,x,y,z);
  }
  function dial(node:T.Object3D,m:T.Material,x:number,y:number,z:number,r:number,h:number,axis='y') {
    const part=mount(node,disc,m,x,y,z);
    part.scale.set(r,h,r);
    if(axis==='x') part.rotation.z=Math.PI/2;
    if(axis==='z') part.rotation.x=Math.PI/2;
    return part;
  }
  function pipe(node:T.Object3D,m:T.Material,r:number,points:number[][]) {
    const path=new T.CatmullRomCurve3(points.map(([x,y,z])=>new T.Vector3(x,y,z)));
    return mount(node,new T.TubeGeometry(path,20,r,10),m,0,0,0);
  }
  const vein=form==='plant'?orange:finish(0x98c762);
  const facePlate=new T.Group();
  head.add(facePlate);
  const vessel=spec && form==='bottle' && spec.material==='gloss';
  if(vessel){
    // The bottle is the torso. Its stopper frames the face.
  }else if(form==='camera'){
    // A small rangefinder with a shutter, optical window and focus dials.
    box(head,green,0,0,0,.754,.5,.522,.14);
    box(head,dark,0,-.012,.182,.694,.422,.205,.102);
    box(head,ivory,0,-.009,.208,.661,.392,.18,.089);
    box(head,green,0,.236,-.002,.57,.052,.32,.026);
    box(head,dark,-.076,.267,.018,.194,.081,.166,.025);
    box(head,gold,-.076,.268,.102,.148,.056,.016,.008);
    box(head,glass,-.076,.268,.112,.119,.036,.009,.004);
    dial(head,gold,.18,.268,.02,.078,.032);
    dial(head,orange,.18,.296,.02,.06,.028);
    for(const s of sides) {
      dial(head,dark,s*.371,0,0,.139,.042,'x');
      dial(head,gold,s*.395,0,0,.119,.021,'x');
      dial(head,green,s*.41,0,0,.094,.028,'x');
      dial(head,trim,s*.426,0,0,.044,.008,'x');
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6;
        box(head,ivory,s*.426,.073*Math.cos(a),.073*Math.sin(a),.004,.012,.005,.002).rotation.x=a;
      }
    }
    box(head,dark,0,-.008,-.25,.49,.275,.039,.019);
    box(head,ink,0,-.004,-.272,.396,.19,.026,.013);
    for(let i=-2;i<=2;i++) box(head,green,0,i*.031,-.287,.264,.011,.008,.004);
    for(const s of sides) dial(head,gold,s*.218,0,-.272,.014,.013,'z');
  }else{
    function ring(node:T.Object3D,m:T.Material,r:number,t:number,y:number) {
      mount(node,new T.TorusGeometry(r,t,10,48),m,0,y,0).rotation.x=Math.PI/2;
    }
    function leaf(x:number,y:number,z:number,a:number) {
      oval(head,foliage,x,y,z,.061,.157,.036).rotation.z=a;
      oval(head,vein,x,y,z+.033,.006,.119,.006).rotation.z=a;
    }
    const foliage=form==='plant'?green:finish(0x39875a);
    if(form==='cup'||form==='bottle') {
      const cup=form==='cup';
      mount(head,new T.CylinderGeometry(cup ? .351:.28,.282,.46,56),green,0,0,0);
      ring(head,orange,cup ? .349:.28,.018,.224);
      ring(head,dark,.278,.012,-.213);
      if(spec?.pattern==='dot'){
        for(let row=-1;row<=1;row++)for(let n=0;n<14;n++){
          const a=(n+row*.5)*Math.PI/7,y=row*.126;
          if(Math.cos(a)>.55)continue;
          const r=cup ? .317+y*.15:.281;
          oval(head,orange,r*Math.sin(a),y,r*Math.cos(a),.032,.032,.006).rotation.y=a;
        }
      }
      if(cup) {
        dial(head,finish(0x784b33),0,.232,0,.329,.006);
        ring(head,ivory,.295,.012,.239);
        pipe(head,green,.041,[[.302,.166,0],[.478,.163,0],[.504,.02,0],[.41,-.104,0],[.293,-.136,0]]);
      }else{
        oval(head,green,0,.196,0,.277,.134,.277);
        dial(head,orange,0,.32,0,.157,.113);
        ring(head,dark,.152,.014,.291);
      }
    } else if(form==='pages'){
      box(head,ivory,0,0,0,.686,.504,.299,.023);
      for(const s of sides) box(head,green,0,0,s*.158,.739,.54,.042,.016);
      box(head,dark,-.343,0,0,.095,.535,.357,.043);
      for(let i=-2;i<=2;i++) {
        box(head,gold,-.35,.09*i,-.003,.095,.012,.371,.005);
        box(head,gold,.342,0,i*.052,.004,.477,.004,.002);
      }
      box(head,orange,.153,.222,.035,.088,.229,.016,.006);
      box(head,orange,.03,0,-.182,.399,.24,.014,.007);
      box(head,green,.03,0,-.192,.369,.21,.012,.005);
    } else if(form==='plant'||form==='flower'||form==='fruit'||form==='ears'||(form==='other'&&spec?.shape==='round')){
      oval(head,green,0,.018,0,.36,.29,.292);
      if(form==='fruit'){
        pipe(head,dark,.025,[[0,.262,0],[.01,.34,0],[.052,.413,0]]);
        leaf(-.094,.335,.02,1.27);
      } else if(form==='plant'){
        for(let i=-2;i<=2;i++) leaf(.115*i,.32-.037*Math.abs(i),i%2 ? .02:-.061,-.59*i);
      } else if(form==='flower'){
        for(let i=0;i<10;i++){
          const a=i*Math.PI/5;
          oval(head,i%2?green:orange,.337*Math.cos(a),.277*Math.sin(a)+.042,0,.092,.126,.074).rotation.z=a-Math.PI/2;
        }
        leaf(-.14,.06,-.266,1.1);leaf(.14,.084,-.266,-.94);
      } else if(form==='ears'){
        for(const s of sides){
          oval(head,green,s*.25,.238,0,.117,.134,.079);
          oval(head,orange,s*.25,.238,.044,.077,.09,.042);
        }
      }
    } else if(form==='clock'){
      dial(head,green,0,.049,0,.314,.366,'z');
      dial(head,gold,0,.049,.18,.298,.025,'z');
      dial(head,dark,0,.049,-.181,.227,.026,'z');
      for(const s of sides) oval(head,orange,.239*s,.29,0,.151,.09,.106).rotation.z=-.67*s;
      dial(head,gold,0,.366,0,.054,.06);
    } else if(form==='bag'){
      box(head,green,0,.026,0,.665,.563,.391,.122);
      pipe(head,dark,.024,[[-.132,.268,0],[-.099,.367,0],[.098,.367,0],[.129,.268,0]]);
      box(head,orange,0,-.024,-.201,.46,.258,.112,.051);
      box(head,gold,0,.022,-.26,.415,.017,.009,.004);
      for(const s of sides)box(head,dark,.207*s,.016,.17,.045,.488,.045,.022);
    } else if(form==='lamp'){
      oval(head,ivory,0,-.006,0,.309,.255,.27);
      mount(head,new T.CylinderGeometry(.178,.414,.223,48),green,0,.209,0);
      ring(head,orange,.411,.015,.1);
      dial(head,gold,0,.34,0,.074,.046);
    } else {
      const round=spec?.shape==='round'||form==='headphones'||form==='coat';
      const deep=form==='screen' ? .274:.486;
      box(head,green,0,0,0,.746,.498,deep,round ? .212:.086);
      if(form==='headphones'){
        pipe(head,dark,.041,[[-.368,0,0],[-.312,.263,0],[0,.358,0],[.312,.263,0],[.368,0,0]]);
        for(const s of sides){
          dial(head,ink,s*.363,.008,0,.151,.095,'x');
          dial(head,orange,s*.42,.008,0,.128,.059,'x');
        }
      }else if(form==='speaker'){
        pipe(head,gold,.013,[[.238,.22,0],[.303,.39,0]]);
        for(let i=-2;i<=2;i++)box(head,dark,0,i*.052,-.244,.502,.016,.009,.004);
        for(const s of sides)dial(head,orange,.23*s,.249,0,.05,.047);
      }else if(form==='screen'){
        box(head,ink,0,0,.126,.718,.474,.075,.036);
        box(head,dark,0,0,-.132,.322,.166,.035,.015);
        oval(head,orange,0,.215,.165,.012,.012,.008);
      }else if(form==='coat'){
        dial(head,orange,0,-.195,0,.296,.074);
        box(head,orange,0,.173,0,.73,.149,.436,.072);
      }else{
        for(const s of sides)dial(head,orange,s*.362,0,0,.095,.074,'x');
      }
    }
  }
  if(spec && style){
    const expression=buildPortrait(spec,rig,style,{finish,mount,oval,box,dial,pipe,green,orange,white});
    const apply=(state:Parameters<typeof rig.apply>[0],time=0)=>{
      expression?.(time);
      return rig.apply(state,time);
    };
    return {...rig,parts,apply};
  }
  for(const s of sides){
    const x=s*.137;
    oval(facePlate,eye,x,0,.291,.044,.065,.027);
    oval(facePlate,white,x-.01,.022,.316,.011,.013,.005);
    oval(facePlate,white,x+.012,-.017,.317,.005,.005,.003);
    pipe(facePlate,dark,.009,[[x-.043,.091,.293],[x,.104,.292],[x+.043,.092,.293]]);
    oval(facePlate,orange,s*.209,-.07,.297,.037,.016,.004);
  }
  pipe(facePlate,ink,.009,[[-.061,-.067,.301],[0,-.093,.302],[.061,-.067,.301]]);
  dial(neck,rubber,0,0,0,.094,.144);
  dial(neck,gold,0,.008,0,.112,.032);
  box(root,ink,0,.022,0,.457,.18,.29,.083);
  dial(root,dark,0,.117,0,.168,.101);
  box(chest,green,0,.143,0,.513,.382,.357,.088);
  box(chest,ivory,0,.266,0,.524,.125,.365,.047);
  box(chest,dark,0,.118,-.173,.382,.23,.039,.018);
  box(chest,green,0,.114,-.195,.324,.17,.017,.008);
  box(chest,gold,0,.18,-.207,.112,.022,.016,.006);
  for(const s of sides) box(chest,ink,s*.115,.102,-.207,.048,.075,.014,.007);
  if(form==='camera'){
    // Lens rings, a recessed glass element, crescent highlight and indicator.
    dial(chest,ink,0,.144,.184,.164,.047,'z');
    dial(chest,gold,0,.144,.213,.146,.029,'z');
    dial(chest,dark,0,.144,.243,.129,.052,'z');
    dial(chest,ink,0,.144,.27,.113,.021,'z');
    oval(chest,glass,0,.144,.271,.098,.098,.026);
    oval(chest,trim,-.034,.185,.293,.024,.011,.005).rotation.z=.6;
    oval(chest,white,.047,.107,.293,.008,.008,.005);
    dial(chest,orange,.18,.274,.184,.023,.013,'z');
  }
  for(const {side:s,shoulder,elbow,wrist,palm,hip,knee,ankle} of rig.limbs) {
    oval(shoulder,rubber,0,0,0,.084,.081,.082);
    dial(shoulder,gold,s*.069,0,0,.048,.019,'x');
    box(shoulder,green,0,-size.upper*.47,0,.141,.204,.158,.066);
    oval(elbow,ink,0,0,0,.066,.068,.068);
    dial(elbow,gold,s*.059,0,0,.035,.015,'x');
    box(elbow,ivory,0,-.105,0,.138,.159,.149,.054);
    dial(elbow,orange,0,-.156,0,.076,.036);
    dial(wrist,ink,0,0,0,.051,.078);
    // A separate thumb, palm and four rounded fingers per hand.
    box(palm,orange,0,.001,0,.115,.132,.14,.048);
    oval(palm,pad,s*.055,.004,0,.007,.033,.036);
    for(let i=0;i<4;i++){
      oval(palm,orange,-s*.006,-.059+.004*Math.abs(i-1),.049-i*.033,.039,.046,.019);
    }
    oval(palm,orange,-s*.038,-.007,.067,.036,.065,.031).rotation.x=-.51;
    oval(hip,rubber,0,0,0,.087,.083,.094);
    box(hip,dark,0,-.154,0,.164,.244,.177,.065);
    box(hip,green,0,-.154,.032,.168,.179,.142,.055);
    oval(knee,ink,0,0,0,.083,.084,.082);
    dial(knee,gold,s*.073,0,0,.05,.024,'x');
    box(knee,green,0,-.146,0,.169,.222,.174,.058);
    dial(knee,trim,0,-.206,0,.09,.034);
    dial(ankle,rubber,0,.027,0,.067,.134);
    // Local ankle height and sole reference agree with the IK solver.
    box(ankle,orange,0,-.009,.035,.203,.145,.304,.06);
    box(ankle,ivory,0,-.037,.123,.202,.084,.145,.038);
    box(ankle,rubber,0,-size.ankle+.022,.04,.217,.044,.328,.019);
    box(ankle,pad,0,0,-.111,.087,.043,.018,.009);
  }
  return {...rig,parts};
}
