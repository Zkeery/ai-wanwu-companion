import {holdTile} from './mahjong-grip';
import * as T from 'three';
import type { Walker } from './garden-walk';

// Local +Z is forward. All landmarks are attached to joints in model space.
// The same model can be inspected from either side without reprojection.
export function sculptWalker(id:Walker) {
  const cat=id==='xiaoq';
  const root=new T.Group();
  function joint(parent:T.Object3D,x:number,y:number,z:number) {
    const node=new T.Group();
    parent.add(node);
    node.position.set(x,y,z);
    return node;
  }
  function finish(hex:number,roughness=.78) {
    return new T.MeshStandardMaterial({color:hex,roughness});
  }
  const coat=finish(cat?0xefd4b2:0xc39469),cream=finish(cat?0xfff4e4:0xf6d7b4);
  const inside=finish(0xc47f69),clay=finish(cat?0xf9ecdc:0xb8603c,cat ? .28:.83);
  const lip=finish(cat?0xd5a669:0xdb8455,.48),umber=finish(0x583728);
  const pupil=finish(0x281b1a,.13),glint=new T.MeshBasicMaterial({color:0xfff8e8});
  const leaf=finish(0x799437),bud=finish(0xb8be54);
  // Fine, stable fibres on the coat, independent of world heading and camera.
  for(const material of [coat,cream]) material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 fibrePoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nfibrePoint=position;');
    shader.fragmentShader='varying vec3 fibrePoint;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 thread = fibrePoint*vec3(104.,37.,93.);
      thread.xz+=sin(fibrePoint.y*8.+fibrePoint.x)*3.;
      vec3 cell=fract(floor(thread)*vec3(.1137,.1173,.1211));
      cell+=dot(cell,cell.zxy+19.19);
      float grain=fract((cell.x+cell.y)*cell.z);
      diffuseColor.rgb*=.91+.18*grain;
    `);
  };
  if(!cat) clay.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 clayPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nclayPoint=position;');
    shader.fragmentShader='varying vec3 clayPoint;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 speck=fract(floor(clayPoint*117.)*vec3(.1137,.1173,.1211));
      speck+=dot(speck,speck.zxy+19.19);
      float grit=fract((speck.x+speck.y)*speck.z);
      diffuseColor.rgb*=.91+.17*grit+.035*sin(clayPoint.y*198.);
    `);
  };
  const sphere=new T.SphereGeometry(1,28,20);
  function part(parent:T.Object3D,geometry:T.BufferGeometry,material:T.Material,x:number,y:number,z:number) {
    const mesh=new T.Mesh(geometry,material);
    mesh.position.set(x,y,z);parent.add(mesh);
    return mesh;
  }
  function oval(parent:T.Object3D,m:T.Material,x:number,y:number,z:number,a:number,b:number,c:number) {
    const mesh=part(parent,sphere,m,x,y,z);
    mesh.scale.set(a,b,c);
    return mesh;
  }
  function tube(parent:T.Object3D,points:number[][],radius:number,m:T.Material) {
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    return part(parent,new T.TubeGeometry(path,28,radius,10),m,0,0,0);
  }
  const body=joint(root,0,.435,0);
  oval(body,coat,0,0,-.045,.275,.265,.425);
  oval(body,cream,0,-.014,.2,.237,.23,.205);
  const head=joint(body,0,.205,.315);
  oval(head,coat,0,0,0,.304,.265,.267);
  oval(head,cream,0,-.079,.13,.254,.17,.162);
  for(const s of [-1,1]) {
    const ear=joint(head,s*.213,.195,-.01);
    ear.rotation.z=-s*.45;
    if(cat) {
      const tip=new T.ConeGeometry(.113,.215,20);
      part(ear,tip,coat,0,.065,0).scale.z=.65;
      part(ear,tip,inside,0,.057,.02).scale.set(.75,.75,.62);
    } else {
      oval(ear,coat,0,0,0,.107,.138,.06);
      oval(ear,inside,0,.002,.024,.08,.1,.046);
    }
    // Separate corneas, irises, catchlights, muzzle and whisker roots.
    oval(head,umber,s*.13,.009,.237,.053,.064,.039);
    oval(head,pupil,s*.129,.013,.255,.041,.052,.034);
    oval(head,glint,s*.127-.013,.04,.284,.013,.014,.009);
    oval(head,glint,s*.127+.014,.007,.289,.005,.005,.004);
    oval(head,cream,s*.052,-.076,.263,.073,.054,.061);
    tube(head,[[0,-.078,.318],[s*.028,-.105,.316],[s*.061,-.095,.31]],.0045,umber);
    for(let k=0;k<3;k++) {
      const y=-.063-.017*k;
      tube(head,[[s*.09,y,.301],[s*.187,y+.02-.01*k,.316],[s*.286,y+.027-.028*k,.285]],.0019,cream);
    }
  }
  oval(head,umber,0,-.051,.317,.037,.024,.025);
  oval(head,glint,-.009,-.044,.34,.009,.004,.003);
  if(!cat) {
    for(const s of [-1,1]) {
      oval(head,cream,s*.124,.105,.203,.048,.018,.021).rotation.z=-s*.27;
      for(let i=0;i<3;i++) {
        oval(head,coat,s*(.259-i*.018),-.018-i*.04,.045,.055,.026,.063).rotation.z=s*.35;
      }
    }
  }
  // A turned pot with a rolled lip, a separate interior, and a fitted base.
  const pot=joint(body,0,cat?-.02:.175,cat?-.09:-.145);
  pot.rotation.x=cat?-.18:-.48;
  const top=cat ? .17:.327,wide=cat ? .32:.369;
  const profile=[[.002,-.19],[.211,-.19],[.242,-.17],[wide-.022,top-.075],
    [wide+.01,top-.071],[wide+.017,top-.015],[wide+.003,top],[wide-.03,top],
    [wide-.047,top-.01],[.208,-.135],[.002,-.135]];
  part(pot,new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),52),clay,0,0,0);
  for(const [r,y] of [[wide+.01,top-.012],[.242,-.166]]) {
    part(pot,new T.TorusGeometry(r,.009,8,56),lip,0,y,0).rotation.x=Math.PI/2;
  }
  if(!cat) {
    for(const h of [.094,.116]) {
      const radius=.242+(wide-.022-.242)*(h+.17)/(top+.095);
      part(pot,new T.TorusGeometry(radius,.004,8,56),lip,0,h,0).rotation.x=Math.PI/2;
    }
  }
  oval(pot,umber,0,top-.043,0,wide-.047,.018,wide-.047);
  if(!cat) for(let i=0;i<13;i++) {
    const a=i*2.4,r=.14+.095*Math.sin(i*5);
    oval(pot,i%3===0?lip:coat,r*Math.sin(a),top-.025,r*Math.cos(a),.022,.013,.018);
  }
  // The rear sprout and repair seam remain visible when walking away.
  for(let i=0;i<6;i++) {
    const a=i*2.4;
    const blade=oval(pot,i%2?leaf:bud,Math.sin(a)*.072,top+.013+(i%2)*.018,-.15+Math.cos(a)*.061,.041,.089,.023);
    blade.rotation.set(Math.cos(a)*.94,a,-Math.sin(a)*.82);
  }
  tube(pot,[[-.108,top-.003,-wide+.019],[-.08,top-.067,-wide],
    [-.104,top-.099,-wide+.047],[-.058,top-.143,-wide+.048]],.006,lip);
  const tail=joint(body,0,-.01,-.391);
  const tailEnd=cat?[.08,.54,-.205]:[.053,.341,-.351];
  tube(tail,[[0,0,0],[.02,.04,-.178],[.064,.17,-.319],
    [.095,cat ? .39:.261,cat?-.338:-.363],tailEnd],cat ? .061:.032,coat);
  if(cat) oval(tail,cream,.08,.53,-.21,.068,.071,.074);
  else for(const s of [-1,1]) {
    oval(tail,s>0?leaf:bud,.051+.029*s,.382,-.35,.032,.073,.022).rotation.z=-s*.63;
  }
  const legs:{hip:T.Group;knee:T.Group;paw:T.Group;side:number;end:number}[]=[];
  for(const side of [-1,1]) for(const end of [-1,1]) {
    const hip=joint(root,side*.15,.367,end*.237);
    const knee=joint(hip,0,-.139,end*.014);
    const paw=joint(knee,0,-.165,.013);
    oval(hip,coat,0,-.06,0,.094,.147,.103);
    oval(knee,coat,0,-.066,0,.066,.115,.074);
    oval(paw,cream,0,0,.024,.074,.063,.1);
    for(const toe of [-1,0,1]) oval(paw,cream,toe*.038,-.017,.086,.032,.036,.043);
    legs.push({hip,knee,paw,side,end});
  }
  function pose(phase:number,amount:number,sit=0,gesture?:import('./garden-actors').TableGesture) {
    const t=phase*2*Math.PI;
    const tilt=(cat?.68:.57)*sit;
    // Keep the front paws down. Drop the haunches, lift the chest and
    // counter-rotate the head and the pot as the spine tips back.
    body.position.x=0;
    body.position.y=.435-(cat?.067:.087)*sit+amount*.015*Math.sin(2*t);
    body.position.z=-.038*sit;
    body.rotation.x=-tilt;
    head.rotation.x=tilt+.17*sit+amount*.042*Math.sin(2*t-.4);
    head.rotation.y=gesture?.turn??0;
    head.rotation.x+=gesture?.nod??0;
    pot.rotation.x=(cat?-.18:-.48)+tilt*.85;
    tail.rotation.y=amount*.28*Math.sin(t-.65)+(cat?-1.26:-.94)*sit;
    tail.rotation.x=tilt+.05*sit;
    for(const {hip,knee,paw,side,end} of legs) {
      const a=t+(side*end<0?Math.PI:0);
      const lift=Math.max(0,Math.sin(a))*amount;
      const back=end<0;
      hip.position.x=side*(.15+(back?.081:-.012)*sit);
      hip.position.z=end*.237+(back?.036:-.022)*sit;
      hip.rotation.set(0,0,0);knee.rotation.set(0,0,0);paw.rotation.set(0,0,0);
      hip.rotation.x=.51*Math.cos(a)*amount+.27*lift+(back?-1.58:.08)*sit;
      knee.rotation.x=-.58*lift+(back?2.94:-.08)*sit;
      paw.rotation.x=-(hip.rotation.x+knee.rotation.x);
      // Keep the support paws planted while the other diagonal pair swings.
      hip.position.y=.063+.139*Math.cos(hip.rotation.x)+.165*Math.cos(paw.rotation.x)
        +.014*end*Math.sin(hip.rotation.x)-.013*Math.sin(paw.rotation.x)+.074*lift;
      if(gesture?.reach && !back && side===-(gesture.grip?.hand??1)){
        const lift=T.MathUtils.smoothstep(gesture.reach,0,.62);
        const across=T.MathUtils.smoothstep(gesture.reach,.62,1);
        hip.rotation.x-=.15*lift+2.30*across;
        knee.rotation.x-=2.72*lift-3.08*across;
        paw.rotation.x=-(hip.rotation.x+knee.rotation.x);
        if(gesture.grip)holdTile(gesture.grip,{upper:hip,lower:knee,tip:paw,chest:body,detached:true},'paw');
      }
    }
  }
  const mouth=oval(head,umber,0,-.114,.306,.032,.009,.007);
  mouth.visible=false;
  function speak(voice?:{open:number;width:number}){
    const open=voice?.open??0;
    mouth.visible=open>.04;
    if(!mouth.visible)return;
    mouth.scale.set(.034*(voice?.width||1),.008+.024*open,.009);
    mouth.position.y=-.107-.018*open;
  }
  return {root,pose,speak};
}
