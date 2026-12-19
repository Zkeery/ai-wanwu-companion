import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { availableSites, blocked, placementIssue, previewSite, plots, type YardScene } from './garden-layout';
import type { LivingItem } from './contracts';

// A small library of local shapes, shared by every plot and preview.
export function gardenProps(scene:T.Scene,wood:T.Texture) {
  const root=new T.Group();
  scene.add(root);
  const sphere=new T.SphereGeometry(.5,10,7);
  const board=new RoundedBoxGeometry(1,1,1,2,.07);
  const stem=new T.CylinderGeometry(.36,.5,1,9);
  const round=new T.CylinderGeometry(.5,.5,1,32);
  const ring=new T.TorusGeometry(.49,.03,8,40);
  const matte=new T.MeshLambertMaterial();
  const oak=new T.MeshLambertMaterial({map:wood});
  const lit=new T.MeshBasicMaterial();
  const pin=new T.MeshBasicMaterial({color:'#fffbe4'});
  const invalid=new T.MeshBasicMaterial({color:'#e6432f',depthTest:false});
  const active=new T.MeshBasicMaterial({color:'#ffba48'});
  // Paint eligible centres once per preview, not on every pointer move.
  const width=144,height=120;
  const pixels=new Uint8Array(width*height*4);
  const mask=new T.DataTexture(pixels,width,height);
  mask.magFilter=mask.minFilter=T.LinearFilter;
  const lawn=new T.PlaneGeometry(12,10);
  const tint=new T.MeshBasicMaterial({map:mask,transparent:true,depthWrite:false});
  const overlay=new T.Mesh(lawn,tint);
  overlay.position.y=.025;
  overlay.rotation.x=-Math.PI/2;
  function highlight({layout,draft}:YardScene) {
    if(!draft?.kind) return;
    for(let row=0;row<height;row++) for(let col=0;col<width;col++) {
      const x=(col+.5)/width,y=1-(row+.5)/height;
      const site={x:x*12-6,z:y*10-5,coords:{x,y},name:''};
      const i=(row*width+col)*4;
      pixels[i]=114;
      pixels[i+1]=255;
      pixels[i+2]=160;
      pixels[i+3]=blocked(layout,site,draft.kind,draft.id)?0:69;
    }
    mask.needsUpdate=true;
    root.add(overlay);
  }
  const matrix=new T.Object3D();
  const up=new T.Vector3(0,1,0);

  function build(slot:number,kind:string,stage:LivingItem['stage'],{x,z}:typeof plots[number]) {
    const batches=new Map<string,{shape:T.BufferGeometry;material:T.Material;m:T.Matrix4[];c:T.Color[]}>();
    let seed=slot+17;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    function part(shape:T.BufferGeometry,color:string,x:number,y:number,z:number,
      w:number,h:number,d:number,rx=0,ry=0,rz=0,material:T.Material=matte,axis?:T.Vector3) {
      const key=shape.id+'/'+material.uuid;
      const batch=batches.get(key)??{shape,material,m:[],c:[]};
      matrix.position.set(x,y,z);
      matrix.scale.set(w,h,d);
      if(axis) matrix.quaternion.setFromUnitVectors(up,axis.normalize());
      else matrix.rotation.set(rx,ry,rz);
      matrix.updateMatrix();
      batch.m.push(matrix.matrix.clone());
      batch.c.push(new T.Color(color));
      batches.set(key,batch);
    }
    function twig(x:number,y:number,z:number,a:number,b:number,c:number,width:number,color='#674733') {
      const v=new T.Vector3(a-x,b-y,c-z);
      part(stem,color,(x+a)/2,(y+b)/2,(z+c)/2,width,v.length(),width,0,0,0,matte,v);
    }
    if(kind==='bench') {
      const iron='#243534';
      for(let i=0;i<5;i++) part(board,'#e0ab77',0,.455+.014*Math.cos(i*1.57),-.214+i*.107,1.66,.055,.098,0,0,0,oak);
      for(let i=0;i<3;i++) part(board,'#d7a273',0,.63+i*.14,-.255-i*.029,1.66,.126,.053,-.19,0,0,oak);
      for(const x of [-.66,.66]) {
        part(board,iron,x,.395,0,.062,.073,.565);
        part(board,iron,x,.664,-.307,.055,.62,.052,-.206);
        for(const sign of [-1,1]) {
          part(board,iron,x,.204,sign*.195,.063,.414,.058,-sign*.19);
          part(board,iron,x,.021,sign*.234,.115,.042,.096);
        }
        part(board,iron,x,.55,.16,.043,.29,.05);
        part(board,'#ca9362',x,.712,-.008,.098,.05,.55,0,0,0,oak);
        for(let i=0;i<3;i++) part(sphere,'#bc955b',x,.63+i*.14,-.225-i*.029,.022,.022,.014);
      }
    } else if(kind==='tree') {
      const scale=stage==='mature'?1.56:stage==='growing'?1.05:.69;
      part(sphere,'#59432a',0,.02,0,.79,.104,.72);
      for(let i=0;i<12;i++) {
        const a=i*2.4;
        part(sphere,i%2?'#806449':'#594532',Math.cos(a)*.27,.052,Math.sin(a)*.25,.09,.064,.07);
      }
      twig(0,0,0,.038,scale*.8,0,.095*scale);
      twig(.038,scale*.8,0,-.044,scale*1.62,0,.06*scale);
      if(stage!=='mature') {
        part(round,'#936842',-.12,scale*.46,0,.042,scale*.93,.042);
        part(board,'#c9a778',-.05,scale*.75,0,.23,.034,.05);
      }
      const shades=['#405d25','#66842d','#94a443','#385824','#849939'];
      for(let i=0;i<16;i++) {
        const a=i*2.4, length=(.52-i*.019)*scale;
        const x=Math.cos(a)*length,z=Math.sin(a)*length,h=(.82+i*.052)*scale;
        twig(0,h-.34*scale,0,x,h,z,.036*scale);
        for(let j=0;j<18;j++) {
          const angle=rand()*6.28,r=rand()*.24*scale;
          const px=x+Math.sin(angle)*r,py=h+rand()*.26*scale,pz=z+Math.cos(angle)*r;
          if(j%6===0) twig(x,h,z,px,py,pz,.015*scale);
          part(sphere,shades[Math.floor(rand()*5)],px,py,pz,.091*scale,.021*scale,.191*scale,rand()*1.6-.8,angle,rand());
        }
      }
    } else if(kind==='pond') {
      part(round,'#857562',0,.075,0,1.32,.15,1.19);
      part(round,'#387371',0,.156,0,1.18,.018,1.04);
      for(let i=0;i<16;i++) part(sphere,i%3?'#988975':'#b2a695',Math.sin(i*.393)*.608,.156,Math.cos(i*.393)*.536,.24,.16,.27);
      for(let i=0;i<5;i++) part(round,'#658347',Math.sin(i*1.3)*.31,.17,Math.cos(i*1.3)*.23,.2,.01,.17);
    } else if(kind==='campfire') {
      for(let i=0;i<11;i++) part(sphere,'#67584a',Math.sin(i*.571)*.4,.091,Math.cos(i*.571)*.4,.27,.21,.24);
      for(let i=0;i<6;i++) {
        part(round,'#5b3520',0,.156+i*.017,0,.106,.73,.106,1.34,0,i*1.19);
        part(stem,i%2?'#ffb64a':'#f2762e',Math.cos(i)*.12,.39,Math.sin(i)*.12,.135,.29+rand()*.29,.13,.21,i,0,lit);
      }
    } else {
      for(let i=0;i<18;i++) {
        const a=i*2.4,x=Math.sin(a)*Math.sqrt(i)*.108,z=Math.cos(a)*Math.sqrt(i)*.108;
        const h=.18+rand()*.24;
        if(kind==='fireflies') {
          part(sphere,'#fff597',x,h+rand()*.72,z,.039,.039,.039,0,0,0,lit);
        } else if(kind==='mushroom') {
          part(stem,'#ecdeb7',x,h*.28,z,.057,h*.56,.057);
          part(sphere,i%3?'#b25632':'#cf8950',x,h*.56,z,.16,.12,.16);
        } else {
          twig(x,0,z,x,h,z,.017,'#4c742d');
          part(sphere,'#527533',x,.105,z,.13,.06,.32,.65,a,0);
          for(let j=0;j<5;j++) part(sphere,i%3?'#e69882':'#fff1c9',x+Math.sin(j*1.257)*.039,h,z+Math.cos(j*1.257)*.039,.069,.046,.08);
          part(sphere,'#dfa440',x,h+.024,z,.049,.036,.049);
        }
      }
    }
    for(const {shape,material,m,c} of batches.values()) {
      const mesh=new T.InstancedMesh(shape,material,m.length);
      m.forEach((v,i)=>{mesh.setMatrixAt(i,v);mesh.setColorAt(i,c[i]);});
      mesh.castShadow=mesh.receiveShadow=material!==lit;
      mesh.position.set(x,0,z);
      mesh.userData.slot=slot;
      root.add(mesh);
    }
  }

  function clear() {
    for(const mesh of root.children) if(mesh instanceof T.InstancedMesh) mesh.dispose();
    root.clear();
  }
  function marker(slot:number,{x,z}:typeof plots[number],material:T.MeshBasicMaterial) {
    const mesh=new T.Mesh(ring,material);
    mesh.rotation.x=-Math.PI/2;
    mesh.scale.setScalar(material===pin?.98:1.62);
    mesh.position.set(x,.055,z);
    mesh.userData.slot=slot;
    if(material!==pin) mesh.renderOrder=1;
    root.add(mesh);
    return mesh;
  }
  let previous:YardScene|undefined;
  let moving:T.Object3D[]=[];
  let cursor:T.Mesh|undefined;
  function update(state:YardScene) {
    const {draft,layout}=state;
    const site=draft && previewSite(draft);
    const last=previous?.draft;
    const reuse=previous?.layout===layout && draft?.kind && last?.kind===draft.kind &&
      last.id===draft.id && last.stage===draft.stage && site && cursor;
    previous=state;
    if(!reuse) {
      clear();
      moving=[];
      cursor=undefined;
      for(const [slot,item] of layout.slots) {
        if(draft?.kind && item.id===draft.id) continue;
        build(slot,item.kind,item.stage,layout.sites[slot]);
        if(draft?.id===item.id) marker(slot,layout.sites[slot],active);
      }
      if(!draft) return;
      for(const slot of availableSites(layout,draft.kind,draft.id)) marker(slot,plots[slot],pin);
      highlight(state);
      if(!draft.kind || !site) return;
      const start=root.children.length;
      build(draft.slot??-1,draft.kind,draft.stage??'planted',site);
      moving=root.children.slice(start);
      cursor=marker(-1,site,active);
    }
    if(!draft || !site || !cursor) return;
    // Keep geometry and GPU buffers alive while dragging.
    for(const mesh of moving) {
      mesh.position.set(site.x,0,site.z);
      mesh.userData.slot=draft.slot??-1;
    }
    for(const obj of root.children) {
      if(obj instanceof T.Mesh && obj.material===pin) obj.visible=obj.userData.slot!==draft.slot;
    }
    cursor.position.set(site.x,.055,site.z);
    cursor.material=placementIssue(layout,draft)?invalid:active;
  }
  function dispose() {
    clear();
    scene.remove(root);
    for(const resource of [sphere,board,stem,round,ring,matte,oak,lit,pin,active,invalid,mask,lawn,tint]) resource.dispose();
  }
  return {root,update,dispose};
}
