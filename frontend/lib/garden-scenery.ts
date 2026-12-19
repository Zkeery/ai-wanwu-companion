import * as T from 'three';
import { withBasePath } from './base-path';
import { pool } from './garden-view';

export async function gardenTextures() {
  const loader = new T.TextureLoader();
  const load = async (path: string) => {
    const map = await loader.loadAsync(withBasePath(path));
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    return map;
  };
  const surface = (name: string) => load('/home-realistic/polyhaven/' + name + '/' + name + '_diff_1k.jpg');
  const [house, grass, stone, paving, wood, desk, atlas] = await Promise.all([
    load('/garden-home/yard.png'), surface('grass_ground'), surface('old_stone_wall'),
    surface('rectangular_paving'), surface('wood_floor'), load('/garden-home/desk.png'),
    // A missing optional finish must not disable first-person navigation.
    load('/garden-home/interior-atlas.png').catch(()=>new T.Texture()),
  ]);
  return { house, grass, stone, paving, wood, desk, atlas };
}

type Maps = Awaited<ReturnType<typeof gardenTextures>>;
function shadeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#070402ef');
  grad.addColorStop(.6, '#0503026a');
  grad.addColorStop(1, '#04020000');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(canvas);
}

export function furnish(scene: T.Scene, maps: Maps) {
  let seed = 51;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const cube = new T.BoxGeometry(), quad = new T.PlaneGeometry();
  const material = (color: string, map?: T.Texture) => new T.MeshLambertMaterial({ color, map: map ?? null });
  const box = (mat: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const item = new T.Mesh(cube, mat);
    item.castShadow = item.receiveShadow = true;
    item.scale.set(w,h,d);
    item.position.set(x,y,z);
    scene.add(item);
    return item;
  };
  const plane = (mat: T.Material, x: number, y: number, z: number, w: number, d: number) => {
    const item = new T.Mesh(quad, mat);
    item.rotation.x = -Math.PI / 2;
    item.position.set(x,y,z);
    item.scale.set(w,d,1);
    scene.add(item);
    return item;
  };
  const shade = new T.MeshBasicMaterial({ map: shadeTexture(), transparent: true, depthWrite: false, opacity: .75 });
  const shadow = (x: number, z: number, w: number, d: number) => plane(shade,x,.019,z,w,d);
  scene.background = new T.Color('#c9deeb');
  scene.fog = new T.FogExp2('#ffe5bb', .013);
  scene.add(new T.Mesh(new T.SphereGeometry(29,24,16), new T.ShaderMaterial({
    side:T.BackSide,
    vertexShader:`varying float height;
      void main(){height=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying float height;
      void main(){
        gl_FragColor=vec4(mix(vec3(1.,.86,.62),vec3(.34,.63,.9),smoothstep(0.,17.,height)),1.);
        #include <colorspace_fragment>
      }`,
  })));
  const light = new T.DirectionalLight(0xffe3b0, 2.2);
  light.position.set(8,8,3);
  light.castShadow = true;
  Object.assign(light.shadow.camera, { left:-10, right:10, bottom:-10, top:10, near:.5, far:30 });
  light.shadow.mapSize.set(1536,1536);
  light.shadow.normalBias = .018;
  scene.add(new T.HemisphereLight(0xfff8ee, 0x9caa91, 1.7), light);
  function tile(map: T.Texture, x: number, y: number) {
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.repeat.set(x,y);
    return map;
  }
  const wall = material('#d9bda1', tile(maps.stone,4,.65));
  const rim = material('#8a796c'), timber = material('#bb8052', tile(maps.wood,1,2));
  plane(material('#d6edb0',tile(maps.grass, 4, 3)),0,0,0,15.6,12.8).receiveShadow=true;
  plane(material('#e9e4de',tile(maps.paving,1,5.6)),-.87,.01,0,2,12.7).receiveShadow=true;
  // Match the foot of the photographed house to the far end of the stone path.
  maps.house.repeat.y = 664 / 1024;
  maps.house.offset.y = 1 - maps.house.repeat.y;
  // Keep the photograph aligned across the three pieces around the open door.
  const exterior = new T.MeshBasicMaterial({map:maps.house});
  for(const [left,right,bottom] of [[-8.5,-1.82,0],[-.18,8.5,0],[-1.82,-.18,2.55]]) {
    const geometry = new T.PlaneGeometry(right-left,7.3-bottom);
    geometry.translate((left+right)/2,(bottom+7.3)/2,-5.7);
    const {position,uv}=geometry.attributes;
    for(let i=0;i<4;i++) uv.setXY(i,position.getX(i)/17+.5,position.getY(i)/7.3);
    scene.add(new T.Mesh(geometry,exterior));
  }
  for (const side of [-1,1]) {
    box(wall,6.97*side,1,0,12,2.05,.24).rotation.y = Math.PI / 2;
    box(rim,6.97*side,2.06,0,.36,.11,12);
  }
  box(wall,0,1,5.97,14,2, .26);
  box(rim,0,2.03,5.97,14,.14,.4);
  box(timber,-.85,1.12,5.78,2.12,2.24,.18);
  for (const x of [-2,.3]) box(rim,x,1.22,5.77,.19,2.44,.26);
  box(rim,-.85,2.43,5.74,2.9,.18,.7);
  box(rim,-.85,1,5.655,.04,2,.05);
  const lantern= new T.MeshBasicMaterial({color:'#ffda92'});
  for(const side of [-1,1]) {
    for(const z of [-4.8,-1.5,1.8,5.1]) {
      const x=side*6.79;
      box(timber,x,1.1,z,.22,2.2,.22);
      box(rim,x,2.24,z,.36,.1,.36);
      box(lantern,x-side*.18,1.46,z,.19,.24,.18);
      for(const y of [1.31,1.61]) box(rim,x-side*.18,y,z,.26,.065,.26);
    }
  }
  const { x, z, width, depth } = pool;
  const surface = new T.ShaderMaterial({
    uniforms: { facade: {value:maps.house}, seconds:{value:0} },
    vertexShader: `varying vec2 st;
      void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform sampler2D facade;
      uniform float seconds;
      varying vec2 st;
      void main(){
        float wave=sin(st.y*120.+seconds*1.8+sin(st.x*26.+seconds))*.004+
          sin(st.x*35.+st.y*67.-seconds)*.003;
        vec3 reflection=texture2D(facade,vec2(.13+st.x*.46, .95-st.y*.56+wave)).rgb;
        float edge=min(min(st.x,1.-st.x),min(st.y,1.-st.y));
        vec3 water=mix(vec3(.024,.064,.044),reflection*vec3(.71,.9,.77),.31);
        gl_FragColor=vec4(water*(.31+.69*smoothstep(.0,.09,edge)),1.);
        #include <colorspace_fragment>
      }`,
  });
  plane(surface,x,.066,z,width,depth);
  const coping=material('#b0a898',maps.stone);
  for (const sign of [-1,1]) {
    box(coping,x+sign*width/2,.073,z,.15,.17,depth+.15);
    box(coping,x,.073,z+sign*depth/2,width,.17,.15);
  }
  const geometry = new T.SphereGeometry(1, 7, 5);
  const pieces: T.Matrix4[] = [], colors: T.Color[] = [];
  const shape = new T.Object3D();
  function leaf(color: string, x: number, y: number, z: number, a: number, b: number, c: number, angle=0) {
    shape.position.set(x,y,Math.max(z,-5.69+Math.max(a,c)));
    shape.scale.set(a,b,c);
    shape.rotation.set(0,random()*6,angle);
    shape.updateMatrix();
    pieces.push(shape.matrix.clone());
    colors.push(new T.Color(color).multiplyScalar(.72+random()*.55));
  }
  for(let i=0;i<55;i++) {
    const u=x+(random()-.5)*2.85,v=z+(random()-.5)*3.6;
    const r=.05+random()*.11;
    leaf('#719150',u,.08+random()*.018,v,r,.009,r*.96);
    if(i%8===0) for(let j=0;j<9;j++) {
      const t=j*2*Math.PI/9;
      leaf('#ffbcae',u+.043*Math.cos(t),.123,v+.043*Math.sin(t),.029,.05,.028,.57);
    }
  }
  const fish = Array.from({length:5},(_,i)=>{
    const koi = new T.Group();
    const scales = material(i%2===0?'#cf6327':'#d5c294');
    const body = new T.Mesh(geometry,scales);
    body.scale.set(.16,.014,.046);
    const tail = new T.Mesh(geometry,scales);
    tail.scale.set(.055,.01,.045);
    tail.position.x=-.145;
    for(const side of [-1,1]) {
      const fin=new T.Mesh(geometry,scales);
      fin.position.set(.04,.001,side*.05);
      fin.scale.set(.033,.008,.023);
      koi.add(fin);
    }
    koi.add(body,tail);
    scene.add(koi);
    return koi;
  });
  const shrub = (x:number,z:number,size:number,flowers:boolean) => {
    shadow(x,z,size*2.45,size*1.7);
    for(let j=0;j<42;j++) {
      const t=random()*6.28, r=random()*.79;
      leaf(j%3?'#315526':'#669038',x+Math.cos(t)*r*size,size*(.58-r*.36),z+Math.sin(t)*size*r,
        size*.22,.033*size,.105*size,random()*1.7-.85);
    }
    if(flowers) for(let j=0;j<6;j++) {
      const a=x+(random()-.5)*size,b=z+(random()-.5)*size,h=(.57+random()*.35)*size;
      for(let k=0;k<13;k++) leaf(j%2?'#dd8b82':'#efbbaf',a+(random()-.5)*.19,h+random()*.11,b+(random()-.5)*.19,.051,.041,.054);
    }
  };
  for (const side of [-1,1]) {
    for(let i=0;i<17;i++) shrub(side*6.55,-5.2+i*.65,.65+random()*.67,i%4===0);
    for(let i=0;i<7;i++) shrub((side<0?-2.58:1.05)+side*i*.69,5.56,.75,i%2===0);
  }
  for(let i=0;i<14;i++) shrub(1.05+i*.39,-5.05,.54+random()*.5,true);
  for(let i=0;i<8;i++) shrub(-5.79+i*.45,-4.79,.54+random()*.67,i%3===0);
  const lowPlants=pieces.length;
  const canopy=new T.Group();
  scene.add(canopy);
  for(const [tx,tz] of [[-5.49,2.88],[5.4,4.32],[-6.53,-3.1],[6.75,-1.6],[-3,6.8],[3,6.8],[-7,-5.5],[7,-5.4]]) {
    const trunk = new T.Mesh(new T.CylinderGeometry(.104,.24,4.5,10),timber);
    trunk.position.set(tx,2.14,tz);
    trunk.castShadow=true;
    canopy.add(trunk);
    shadow(tx,tz,3,2);
    for(let j=0;j<13;j++) {
      const t=j*2.4, r=.7+random()*1.37;
      const dx=Math.cos(t)*r,dz=Math.sin(t)*r;
      const branch = new T.Mesh(new T.CylinderGeometry(.03,.103,Math.hypot(r,1.7),7),timber);
      const y=1.85+random()*1.56;
      branch.castShadow=true;
      branch.position.set(tx+dx/2,y+.85,tz+dz/2);
      branch.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(dx,1.7,dz).normalize());
      canopy.add(branch);
      for(let k=0;k<70;k++) leaf(k%3?'#526d25':'#839535',tx+dx+random()*1.6-.8,y+1.7+random()*.88,tz+dz+random()*1.6-.8,.27,.09,.18,random()-.5);
    }
  }
  // A second row of vegetation sits beyond the wall at a different depth.
  for(let i=0;i<45;i++) {
    const side=i%3;
    const a=random()*20-10, b=9+random()*5;
    const x=side===0?a:side===1?-b:b, z=side===0?b:a;
    const h=1.8+random()*2.7;
    for(let j=0;j<20;j++) leaf(j%3?'#788258':'#627750',x+random()*2-1,h+random(),z+random()*2-1,1.1,.81,1.02);
  }
  const leaves = new T.InstancedMesh(geometry,material('#ffffff'),pieces.length);
  leaves.castShadow=leaves.receiveShadow=true;
  pieces.forEach((m,i)=>{ leaves.setMatrixAt(i,m); leaves.setColorAt(i,colors[i]); });
  scene.add(leaves);
  // Broken shade over the paving ties the path to the tree canopy.
  const soft=shade.clone();
  soft.opacity=.34;
  const shadeLayer = new T.InstancedMesh(quad,soft,180);
  for(let i=0;i<shadeLayer.count;i++){
    shape.position.set(random()*14-7,.017,random()*12-6);
    shape.rotation.set(-Math.PI/2,0,random());
    shape.scale.set(.43+random()*2,.35+random()*.85,1);
    shape.updateMatrix();
    shadeLayer.setMatrixAt(i,shape.matrix);
  }
  scene.add(shadeLayer);
  function showCanopy(visible:boolean) {
    canopy.visible=visible;
    leaves.count=visible?pieces.length:lowPlants;
  }
  return { shadow, surface, fish, showCanopy };
}
