import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { housewares } from './garden-objects';
import { daylight } from './garden-daylight';
import { finishes } from './garden-finishes';
import type { gardenTextures } from './garden-scenery';
import { doors, furniture, roomIds, walls, type Footprint, type Room } from './garden-floor';

export type Progress = Partial<Record<Room, { mine:boolean; shared:boolean; extra?:boolean }>>;

export function interior(scene:T.Scene, maps:Awaited<ReturnType<typeof gardenTextures>>, shade:(x:number,z:number,w:number,d:number)=>T.Mesh) {
  const cube=new T.BoxGeometry(), soft=new RoundedBoxGeometry(1,1,1,2,.135);
  const ball=new T.SphereGeometry(.5,26,18), tube=new T.CylinderGeometry(.5,.5,1,24);
  const light=daylight();
  scene.add(light.casters);
  const {paint,grain,cloth,ceramic,metal,glass,carpet,picture,mirror,linen,reading,cotton,botanical,paper,openBook,
    stone,tile,books,landscape}=
    finishes(maps.wood,maps.desk,maps.house,maps.atlas,light);
  const shapes=housewares();
  const glow=new T.MeshBasicMaterial();
  const cushion=new RoundedBoxGeometry(1,1,1,7,.28);
  const vertices=cushion.attributes.position;
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i);
    const puff=Math.cos(y*3.1)*Math.cos(z*3.1);
    vertices.setX(i,x*(1+.28*puff+.038*Math.sin(z*42.+y*13.)*(1-puff)));
  }
  cushion.computeVertexNormals();
  const oak='#b18a63', nut='#795538', pine='#c5a17a', ivory='#efe4d1', ink='#39352d', brass='#bb935a';
  const sage='#7b806d', sea='#565e51', coral='#915439', milk='#fff9ee';
  const groups=new Map<string,T.Group>();
  const stamp=new T.Object3D();
  type Batch = {geometry:T.BufferGeometry; mat:T.Material; shapes:T.Matrix4[]; colors:T.Color[]; group:T.Group};
  const batches=new Map<string,Batch>();
  let tag='shell';
  // Combine small details by material, shape and the activity step that reveals them.
  function part(color:string,x:number,y:number,z:number,w:number,h:number,d:number,
                geometry:T.BufferGeometry=cube,mat:T.Material=paint,tilt=0) {
    if(mat===paint) {
      if(color===brass || color===ink) mat=metal;
      else if(color===oak || color===nut || color===pine) mat=grain;
      else if(color===milk) mat=ceramic;
    }
    const key=[tag,geometry.id,mat.uuid].join('/');
    let batch=batches.get(key);
    if(!batch) {
      let group=groups.get(tag);
      if(!group){group=new T.Group();groups.set(tag,group);(tag==="shell"?scene:light.casters).add(group);}
      batch={geometry,mat,shapes:[],colors:[],group};
      batches.set(key,batch);
    }
    stamp.position.set(x,y,z);
    stamp.scale.set(w,h,d);
    const twist=geometry===shapes.leaf?x*41+z*33:0;
    const lean=geometry===cushion && z> -10 && w<.29 ? (z> -8.2?.21:-.23) : 0;
    stamp.rotation.set(lean,twist,tilt);
    stamp.updateMatrix();
    batch.shapes.push(stamp.matrix.clone());
    batch.colors.push(new T.Color(color));
  }
  function footprint(f:Footprint,color:string,y:number,h:number,mat:T.Material=paint) {
    const [x,z,w,d]=f;
    part(color,x,y,z,w,h,d,cube,mat);
  }
  function pot(x:number,y:number,z:number,s=1) {
    part('#a36545',x,y,z,s,s,s,shapes.pot,ceramic);
    part('#392a19',x,y+.218*s,z,.256*s,.015,.256*s,tube);
    for(let i=0;i<26;i++) {
      const a=i*2.4, h=(.27+(i%7)*.05)*s;
      const reach=(.19+.065*Math.sin(i))*s;
      const dx=Math.cos(a)*reach,dz=Math.sin(a)*reach;
      part('#49542b',x+dx*.23,y+.216*s+h*.39,z+dz*.23,.008*s,.82*h,.01*s,tube,paint,-Math.cos(a)*.32);
      part(['#333d1c','#5b6925','#829431','#38431b'][i%4],x+dx*.65,y+.216*s+h*.77,z+dz*.74,
        .154*s,.326*s,.18*s,shapes.leaf,cloth,-Math.cos(a)*1.13);
    }
  }
  function lamp(x:number,z:number,base:number,h:number,on:boolean) {
    part(brass,x,base,z,1,1,1,shapes.foot,metal);
    part(brass,x,base+h/2,z,.029,h,.029,tube);
    part(nut,x,base+h-.265,z,.068,.17,.068,tube);
    part(on?'#ffdf9e':'#c4aa87',x,base+h,z,1,1,1,shapes.lampShade,on?glow:cloth);
    for(const dy of [-.178,.167])part(brass,x,base+h+dy,z,dy<0?.57:.354,.008,dy<0?.57:.354,tube);
    part(brass,x,base+h-.324,z+.151,.005,.325,.005,tube);
    part(nut,x,base+h-.489,z+.151,.023,.046,.023,ball);
  }
  // Repeating wood floor with a clean threshold, ceramic tile in the wet room.
  for(const x of [-5,-1.66,1.68,5.02]) for(const z of [-8.2,-13.2])
    part('#be9e7b',x,.012,z,3.341,.042,5,cube,grain);
  for(let i=0;i<9;i++) for(let j=0;j<8;j++)
    part((i+j)%2?'#b9af9f':'#c7bdab',1.32+i*.63,.04,-11.02-j*.61,.626,.02,.607,cube,stone);
  part('#eadac3',0,3.38,-10.8,13.48,.14,9.8);
  for(const wall of walls) {
    const [x,z,w,d]=wall;
    footprint(wall,'#f2e3cd',1.7,3.4);
    part('#926446',x,.112,z,w+.04,.16,d+.04);
    part('#e2c9a9',x,3.21,z,w+.07,.16,d+.07);
  }
  for(const {x,z,across} of doors) {
    const front=z===-5.7, depth=front?.43:.23;
    const lintel=front?.28:.157;
    part('#f2e3cd',x,2.89,front?z-.28:z,across?1.64:lintel,.91,across?lintel:1.64);
    part(oak,x,2.45,z,across?1.77:depth+.04,.1,across?depth+.04:1.77);
    for(const s of [-.82,.82]) part(oak,x+(across?s:0),1.23,z+(across?0:s),across?.11:depth,2.46,across?depth:.11);
    part(oak,x,.04,z,across?1.65:.19,.035,across?.19:1.65);
  }
  // The rear wall is visible through both doors from the front path.
  part(nut,-1,1.8,-15.56,1.23,1.63,.08);
  part(ivory,-1,1.8,-15.51,1.14,1.54,.025);
  part(milk,-1,1.8,-15.48,.96,1.25,.02,cube,landscape);
  for(const [x,z] of [[-3.4,-8.2],[3.93,-8.2],[-3.4,-13.2],[4,-13.2]]) {
    part(ink,x,3.11,z,.024,.41,.024,tube);
    part('#fff0bf',x,2.88,z,.63,.25,.63,ball,glow);
    part(sea,x,2.98,z,.69,.16,.69,tube);
  }
  for(const f of Object.values(furniture)){
    const [x,z,w,d]=f;
    shade(x,z,w*1.64,d*1.52).position.y=.063;
  }
  // Glazed tiles, grout and timber rails break up the two service walls.
  for(const [z,rows] of [[-8.2,4],[-13.2,8]]) {
    for(let row=0;row<rows;row++) for(let col=0;col<11;col++) {
      const tone=(row+col)%3;
      const color=z===-8.2?['#e4dcc9','#e9decb','#efe3cc'][tone]:['#9dbcb5','#a4c4bc','#b3cfc8'][tone];
      part(color,6.611,.16+row*.31,z-2.16+col*.432,.018,.302,.426,cube,tile);
    }
    part(z===-8.2?pine:brass,6.59,.31*rows,z,.06,.045,4.78);
  }
  tag='fixed';
  for(const x of [-5.2,-3.18]) {
    part(oak,x,1.85,-5.965,1.6,.055,.18);
    part(oak,x,1.35,-5.965,1.6,.055,.18);
    pot(x-.43,1.88,-5.99,.54);
    pot(x+.26,1.38,-5.99,.55);
    for(let i=0;i<4;i++) part([sea,ivory,coral,sage][i],x+.15+i*.102,2.07,-5.99,.09,.38,.16);
  }
  // A pair of framed prints over the bed and a narrow rail for the tea things.
  for(const x of [-5.11,-4.21]) {
    part(nut,x,1.9,-10.819,.783,1.07,.054);
    part(ivory,x,1.9,-10.854,.726,1.01,.025);
    part(milk,x,1.9,-10.874,.59,.853,.01,cube,x< -5?landscape:picture);
  }
  part(oak,4.88,1.808,-6.018,1.823,.052,.198);
  for(const x of [4.25,4.49,4.73]) {
    part(milk,x,1.923,-6.032,.141,.179,.141,tube);
    part(brass,x,2.021,-6.032,.158,.023,.158,tube);
  }
  pot(5.4,1.835,-6.017,.725);
  tag='shell';
  // Set the glazing behind deep timber reveals and gathered linen curtains.
  const folds=new T.BoxGeometry(1,1,1,2,12,56);
  const pos=folds.attributes.position;
  for(let i=0;i<pos.count;i++){
    const y=pos.getY(i),z=pos.getZ(i);
    pos.setX(i,pos.getX(i)+.51*Math.sin(35*z+.55*y)+.12*Math.sin(69*z-y*2));
    pos.setZ(i,z*(1-.14*y));
    pos.setY(i,y+.006*Math.sin(38*z));
  }
  folds.computeVertexNormals();
  for(const [x,z,sign] of [[-6.59,-8.2,1],[-6.59,-13.24,1],[6.59,-8.2,-1]]) {
    const width=sign<0?2.25:3.04;
    const bottom=sign<0?1.24:1.16;
    part(nut,x,2.045,z,.06,1.86,width+.16,cube,grain);
    part(milk,x+sign*.04,2.045,z,.025,1.71,width,cube,glass);
    for(const t of [-1,1]) {
      part(nut,x+.092*sign,2.04,z+t*width/2,.13,1.87,.086,cube,grain);
      part(nut,x+.069*sign,2.05,z+t*width/6,.07,1.75,.038,cube,grain);
      if(sign>0){
        const len=2.955;
        part('#ffebc8',x+.24,3.05-len/2,z+t*1.53,.09,len,.61,folds,linen);
        for(let j=0;j<7;j++) part(brass,x+.23,3.055,z+t*(1.27+j*.083),.045,.125,.022);
      }
    }
    part(nut,x+sign*.082,2.33,z,.084,.044,width,cube,grain);
    part(oak,x+sign*.09,bottom,z,.24,.07,width+.24,cube,grain);
    part(nut,x+sign*.15,3.078,z,.064,.058,width+.77,cube,grain);
    if(sign<0){
      for(let j=0;j<6;j++) part('#a78152',x-.12,2.93-j*.067,z,.055,.054,width+.06,cube,grain);
      pot(x-.13,1.29,z+.78,.64);
    }
  }
  for(const z of [-8.2,-13.2]){
    part(z===-8.2?'#8a5742':'#a89578',-4.1,.049,z,3.88,.022,3.72,cube,carpet);
    for(let i=0;i<82;i++) part('#c4ad8d',-2.142,.053,z-1.81+i*.045,.091,.009,.025,cube,cloth);
  }
  // Seat deck, individual back cushions, piped seams and loose linen pillows.
  tag='fixed';
  part(nut,-5.91,.202,-8.2,1.21,.12,3.04,cube,grain);
  part('#877762',-5.9,.31,-8.2,1.25,.22,3.14,soft,cloth);
  part('#90826f',-6.36,.66,-8.2,.32,.86,3.06,soft,cloth);
  for(const z of [-9.13,-8.2,-7.27]) {
    part('#c5b7a2',-5.8,.487,z,1.06,.22,.925,soft,cloth);
    part('#d0c0aa',-6.135,.82,z,.325,.74,.938,cushion,cloth,.19);
    part('#a29179',-5.27,.44,z,.012,.013,.888,soft,cloth);
  }
  for(const s of [-1,1]) {
    part('#a49983',-5.91,.53,-8.2+s*1.43,1.27,.548,.271,soft,cloth);
    part(s<0?'#606654':'#a66648',-5.885,.815,-8.2+s*1.028,.267,.525,.559,cushion,s<0?botanical:cotton,.33);
    for(const x of [-6.35,-5.44])part(nut,x,.112,-8.2+s*1.36,.065,.164,.065,cube,grain);
  }
  part('#c4a07b',-4.19,.53,-8.2,1.08,.075,1.52,new RoundedBoxGeometry(1,1,1,4,.02),grain);
  part(oak,-4.19,.439,-8.2,.858,.11,1.33,cube,grain);
  for(const z of [-8.81,-7.59]) for(const x of [-4.55,-3.83]) part(nut,x,.27,z,.069,.49,.069,cube,grain);
  pot(-4.39,.57,-8.69,.49);
  part(nut,-4.19,.593,-7.585,.23,.032,.23,tube,grain);
  part(ivory,-4.19,.61,-7.585,1,1,1,shapes.cup,ceramic);
  part('#966139',-4.19,.766,-7.585,.171,.008,.171,tube,ceramic);
  part('#482615',-4.19,.757,-7.585,.15,.003,.15,tube);
  part(ivory,-4.19,.695,-7.494,1,1,1,shapes.handle,ceramic);
  part(ink,-3.737,.577,-8.22,.013,.013,.47,soft);
  part(brass,-3.737,.577,-8.455,.014,.014,.036,soft);
  footprint(furniture.shelf,nut,1.22,2.39,grain);
  if(maps.atlas.image) {
    for(const x of [-4.701,-3.299]){
      for(const y of [.685,1.82]){
        part(nut,x,y,-10.015,1.385,1.141,.122,cube,books);
      }
      for(const y of [.12,.501,.873,1.247,1.623,1.997,2.387])
        part(oak,x,y,-10.006,1.414,.032,.163);
    }
    for(const x of [-5.414,-4,-2.586])part(oak,x,1.22,-9.977,.052,2.395,.127);
  } else for(let row=0;row<6;row++) {
    const y=.14+row*.375;
    part(oak,-4,y,-10.021,2.86,.034,.17,cube,grain);
    for(let i=0;i<32;i++) {
      if((row===3 && i>=11 && i<19) || (row===1 && i<7)) continue;
      const h=.214+(i*7+row*11)%11*.011;
      const x=-5.343+i*.086;
      part(['#7d5439','#ad9064','#58392d','#454d43','#9b744a','#565144','#bca589'][(i*3+row)%7],x,y+.021+h/2,-10.034,.079,h,.139);
      for(const dy of [.052,h-.024])part('#c4a568',x,y+.021+dy,-9.962,.073,.005,.008);
    }
  }
  pot(-4.87,2.42,-10.28,.75);
  if(!maps.atlas.image) for(let i=0;i<4;i++)part([sage,ivory,nut,coral][i],-4.083+i%2*.04,1.324+i*.057,-10.014,.48,.053,.17);
  if(!maps.atlas.image) part('#bdb192',-5.07,.654,-10.049,.24,.218,.203,ball,ceramic);
  for(let i=0;i<19;i++){
    const x=-4.795+.142*Math.sin(i*.47);
    part('#4d582c',x,2.48-i*.048,-9.847,.014,.086,.013,tube,paint,Math.cos(i*.47)*.86);
    part(i%2?'#555b2f':'#697041',x+(i%2?.056:-.056),2.445-i*.048,-9.814,.105,.156,.04,ball,paint,i%2?.72:-.72);
  }
  tag='lounge-extra-on';
  part('#9a3926',-4.24,.634,-7.89,.039,.004,.477);
  tag='lounge-mine-off';
  part(nut,-4.106,.595,-8.13,.545,.048,.397);
  part('#d6bd93',-4.106,.595,-8.137,.534,.035,.399);
  part('#744434',-4.106,.62,-8.13,.545,.012,.403);
  part(brass,-4.106,.627,-8.13,.372,.002,.291);
  part(milk,-4.106,.629,-8.13,.355,.002,.275,cube,landscape);
  tag='lounge-mine-on';
  part(nut,-4.106,.576,-8.13,.55,.014,.826);
  for(const s of [-1,1]){
    part('#d1b790',-4.106,.596,-8.13+s*.207,.534,.035,.398);
    for(let i=0;i<4;i++) part('#e9d8bb',-4.106,.587+i*.006,-8.13+s*.207,.537,.002,.4);
  }
  part(ivory,-4.106,.614,-8.13,.54,1,.814,shapes.spread,paper);
  part('#995232',-3.81,.587,-8.13,.076,.004,.022);
  for(const on of [false,true]) {
    tag='lounge-shared-'+(on?'on':'off');
    lamp(-5.94,-6.37,.04,1.74,on);
  }

  tag='fixed';
  function panel(x:number,y:number,z:number,h:number,d:number,color:string) {
    const surface=color===oak?grain:paint;
    part('#443529',x+.021,y,z,.049,h,d);
    part(color,x-.006,y,z,.024,h-.023,d-.023,cube,surface);
    for(const side of [-1,1]) {
      part(color,x-.024,y,z+side*(d/2-.048),.055,h-.015,.076,cube,surface);
      part(color,x-.024,y+side*(h/2-.048),z,.055,.075,d-.14,cube,surface);
    }
    part(brass,x-.072,y+(y>1?-1:1)*h*.318,z,.053,.022,.022,tube,metal,Math.PI/2);
    part(brass,x-.108,y+(y>1?-1:1)*h*.318,z,.033,.049,.049,ball);
  }
  function cabinets(f:Footprint,n:number,color:string) {
    const [x,z,w,d]=f;
    footprint(f,'#42372b',.153,.253);
    footprint(f,color,.53,.775);
    footprint([x,z,w+.124,d+.062],ivory,.96,.096,stone);
    for(let j=0;j<n;j++)panel(x-w/2-.018,.53,z-d/2+(j+.5)*d/n,.759,d/n,color);
  }
  function tap(x:number,y:number,z:number) {
    part(brass,x,y,z,1,1,1,shapes.tap,metal);
    part(brass,x,y+.017,z,.077,.034,.077,tube);
    part(brass,x-.3,y+.285,z,.046,.045,.046,tube);
    for(const s of [-1,1])part(brass,x,y+.07,z+s*.145,.065,.134,.065,tube);
  }
  cabinets(furniture.counter,7,sea);
  cabinets(furniture.island,3,oak);
  footprint([4.9,-8.25,1.04,1.655],'#b99369',1.029,.052,grain);
  for(const z of [-8.83,-7.67]) {
    part(ink,4.91,2.904,z,.014,.82,.014,tube);
    part(brass,4.91,2.49,z,.066,.162,.066,tube);
    part('#3f4337',4.91,2.353,z,.444,.184,.444,new T.CylinderGeometry(.11,.5,1,36),metal);
    part('#ffedc5',4.91,2.255,z,.328,.064,.328,ball,glow);
  }
  for(const z of [-9.958,-6.58]) {
    part(sea,6.33,2.26,z,.54,1.22,1.08);
    part(oak,6.32,1.65,z,.62,.065,1.16);
    for(const t of [-.268,.268]) panel(6.04,2.26,z+t,1.21,.536,sea);
  }
  part('#62584b',6.1,1.014,-8.31,.526,.018,.874,soft);
  tap(6.36,1.015,-8.26);
  for(const z of [-9.72,-9.13]) {
    part(ink,6.05,1.024,z,.46,.02,.46,tube);
    part('#494239',6.05,1.043,z,.315,.021,.315,tube,metal);
  }
  part('#965533',6.05,1.139,-9.72,.38,.194,.38,tube,metal);
  part(ink,6.05,1.24,-9.72,.412,.019,.412,tube);
  part(brass,6.05,1.27,-9.72,.088,.044,.088,tube);
  for(const s of [-1,1])part(ink,6.05,1.193,-9.72+s*.2,.08,.028,.114);
  pot(6.11,1.015,-6.45,.75);
  for(const z of [-6.86,-7.109]){
    part(ivory,6.06,1.147,z,.201,.268,.201,tube,ceramic);
    part(oak,6.06,1.296,z,.21,.035,.21,tube);
  }
  part('#87735c',4.894,1.058,-8.25,.857,.009,1.501,cube,cloth);
  for(const z of [-8.635,-7.93]) {
    part(milk,4.76,1.063,z,1,1,1,shapes.dish);
    for(const dz of [-.264,.264]) {
      part(ink,4.74,1.077,z+dz,.327,.017,.023,soft);
      part(brass,4.871,1.077,z+dz,.136,.022,.041,soft);
    }
    tag='kitchen-mine-on';
    part('#954918',4.76,1.12,z,.292,.055,.28,soft);
    part('#dda456',4.76,1.148,z,.255,.017,.248,soft);
    part('#ffe199',4.76,1.165,z,.075,.022,.082,soft);
    tag='kitchen-extra-on';
    part('#fff6db',4.76,1.173,z,.234,.026,.219,ball,ceramic);
    part('#eca12b',4.75,1.199,z,.115,.055,.114,ball,ceramic);
    tag='kitchen-shared-on';
    part('#df871b',5.15,1.204,z,.146,.267,.146,tube,ceramic);
    part('#ffcd69',5.15,1.338,z,.15,.012,.15,tube);
    part('#fff3c6',5.09,1.205,z-.04,.013,.217,.011,soft,glow);
    tag='fixed';
  }
  part(nut,-5.32,.194,-13.24,2.29,.231,1.86,cube,grain);
  footprint(furniture.bed,oak,.362,.214,grain);
  part(oak,-6.43,.676,-13.24,.164,1.186,2.21,cube,grain);
  for(let i=0;i<27;i++)part(nut,-6.332,.928,-14.256+i*.078,.044,.57,.037);
  part('#e2d9c5',-5.26,.56,-13.24,2.39,.269,1.98,soft,cloth);
  footprint(furniture.bedside,oak,.37,.65,grain);
  for(const y of [.243,.54]) {
    part(pine,-5.64,y,-14.83,.05,.267,.703);
    part(brass,-5.59,y,-14.83,.058,.048,.048,ball);
  }
  tag='bedside-lit';
  lamp(-6.04,-14.83,.707,.65,true);
  tag='bedside-dark';
  lamp(-6.04,-14.83,.707,.65,false);
  tag='fixed';
  footprint(furniture.wardrobe,oak,1.29,2.5,grain);
  for(const s of [-1,1]){
    part(pine,-2.75+s*.53,1.32,-14.8,1.04,2.35,.09,cube,grain);
    part(brass,-2.75+s*.11,1.24,-14.7,.05,.36,.07);
    tag='bedroom-shared-off';
    part('#dfd3bc',-5.9,.834,-13.24+s*.437,.57,.284,.821,cushion,cloth,.37*s);
    tag='bedroom-shared-on';
    part('#ede4d1',-6.058,.954,-13.24+s*.466,.39,.59,.93,cushion,cotton,.39);
    part('#938469',-5.816,.911,-13.24+s*.437,.32,.462,.795,cushion,botanical,.51);
  }
  cotton.side=botanical.side=cloth.side=T.DoubleSide;
  const quilt=new T.PlaneGeometry(1,1,72,86);
  const grid=quilt.attributes.position;
  for(let i=0;i<grid.count;i++) {
    const u=grid.getX(i),v=-grid.getY(i);
    const ripple=.013*Math.sin(37*u+11*v+Math.sin(13*v))+.011*Math.sin(42*v+Math.sin(16*u)+.7*Math.sin(22*v));
    const drop=Math.max(0,Math.abs(v)-.369, u-.36);
    const x=u-Math.max(0,u-.36)*.89;
    const z=v-Math.sign(v)*Math.max(0,Math.abs(v)-.369)*.85;
    grid.setXYZ(i,x+ripple*drop*3,.03*Math.sin(u*15+v*5)+ripple-drop*2.69,z+ripple*drop*3);
  }
  quilt.computeVertexNormals();
  tag='bedroom-mine-off';
  part('#c3b497',-4.67,.855,-13.28,1.73,1,2.722,quilt,cotton,.065);
  part('#bfad91',-4.88,.791,-13.3,1.23,.15,1.851,cushion,cloth);
  tag='bedroom-mine-on';
  part('#e5dac4',-4.755,.824,-13.24,1.934,1,2.717,quilt,cotton);
  part('#e7dac9',-5.36,.86,-13.24,.462,.171,2.007,cushion,cotton);
  part('#637060',-4.294,.888,-13.24,.864,1.22,2.809,quilt,botanical);
  tag='fixed';
  cabinets(furniture.vanity,3,'#776654');
  // A stone counter, inset basin, arched spout and a framed mirror.
  part(milk,6.04,1.009,-12.82,1,1,1.32,shapes.basin);
  part(ink,6.04,1.041,-12.82,.065,.007,.065,tube);
  tap(6.37,1.012,-12.82);
  part(brass,6.5,2.023,-12.82,.087,1.22,1.22,ball);
  part('#abc5ca',6.464,2.023,-12.82,.049,1.165,1.165,ball,mirror);
  for(const z of [-13.62,-12.02]){
    part(brass,6.5,2.1,z,.2,.082,.076);
    part('#ffedbe',6.375,2.1,z,.09,.46,.09,tube,glow);
    for(const y of [1.856,2.344]) part(brass,6.375,y,z,.106,.038,.106,tube);
  }
  part('#736650',5.04,.061,-12.84,.71,.02,1.35,cube,cloth);
  // Frosted clerestory, oak bath caddy, hand shower and towel rail.
  part(nut,5.4,2.38,-15.565,1.97,1.07,.077);
  part('#eae2c6',5.4,2.38,-15.51,1.85,.958,.034,cube,glow);
  for(let i=0;i<8;i++)part(oak,5.4,2.8-i*.106,-15.457,1.855,.044,.09);
  part(ink,4.38,1.47,-15.53,.027,1.64,.036);
  part(ink,4.38,2.28,-15.31,.032,.031,.48);
  part(ink,4.38,2.247,-15.08,.276,.036,.276,tube);
  for(let i=0;i<16;i++)part(brass,4.38+.1*Math.cos(i*.393),2.225,-15.08+.1*Math.sin(i*.393),.014,.018,.014,tube);
  part(oak,5.61,.109,-15.02,1.55,.152,.74);
  const bathShell=new RoundedBoxGeometry(1,1,1,7,.204);
  part(milk,5.61,.367,-15.02,1.93,.652,1.01,bathShell);
  part('#dedacc',5.61,.69,-15.02,1.729,.037,.823,bathShell,ceramic);
  part('#95aaa3',5.61,.709,-15.02,1.585,.021,.689,bathShell,ceramic);
  part(oak,5.99,.732,-15.02,.307,.043,1.071);
  pot(5.97,.754,-15.29,.64);
  for(const z of [-14.99,-14.79]) part(ivory,5.98,.844,z,.135,.18,.135,tube,ceramic);
  part(brass,4.51,1.57,-10.88,1.05,.033,.04);
  for(const x of [4.28,4.77])part('#a6a48c',x,1.246,-10.94,.443,.666,.065,soft,cloth);
  part(milk,1.88,.37,-15.01,.69,.67,.89,ball);
  part(milk,1.88,.67,-15.41,.75,1.24,.3,soft);
  part(milk,1.88,.62,-14.97,.72,.12,.82,soft);
  for(const on of [false,true]) {
    for(let i=0;i<3;i++) {
      tag='bath-mine-'+(on?'on':'off');
      const x=on?5.95:5.86+i*.19,z=on?-13.61+.17*i:-12.15+i*.25;
      part(['#495746','#e5d6b8','#694525'][i],x,1.012,z,1,1,1,shapes.flask,ceramic);
      part('#d3c1a0',x,1.142,z,.14,.095,.14,tube);
      part(brass,x-.033,1.38,z,.131,.019,.022);
      part(ink,x,1.322,z,.058,.104,.058,tube);
      tag='bath-shared-'+(on?'on':'off');
      part(i===1?sage:milk,on?6.03:6.15,1.09+i*.14,on?-11.54:-13.544+i*.059,.485,.14,.47,soft,cloth,on?0:.19);
    }
  }
  for(const {geometry,mat,shapes,colors,group} of batches.values()){
    const mesh=new T.InstancedMesh(geometry,mat,shapes.length);
    shapes.forEach((matrix,i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,colors[i]);});
    group.add(mesh);
  }
  function update(renderer:T.WebGLRenderer, progress:Progress,dark=false){
    groups.get('bedside-lit')!.visible=!dark;
    groups.get('bedside-dark')!.visible=dark;
    for(const room of roomIds) for(const step of ['mine','shared','extra'] as const) {
      const done=!!progress[room]?.[step];
      for(const on of [false,true]) {
        const group=groups.get(room+'-'+step+(on?'-on':'-off'));
        if(group) group.visible=done===on;
      }
    }
    openBook.value=progress.lounge?.mine?1:0;
    reading.value=progress.lounge?.shared?1:0;
    light.bake(renderer);
  }
  return {update,dispose:light.dispose};
}
