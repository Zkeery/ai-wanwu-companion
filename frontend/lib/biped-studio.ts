import * as T from 'three';
import { cameraWalker } from './biped-camera';
import type { BipedDesign } from './biped-design';
import { segment } from './biped-travel';

// Run the courtyard planner in model units. Stop at each floor ring,
// then turn in place before the next straight walk.
function loop(spec:BipedDesign){
  const start={x:0,z:0},end={x:0,z:2.0412};
  const outward=segment(start,end,0,spec,1);
  const back=segment(end,start,0,spec,1);
  const reset=segment(start,end,Math.PI,spec,1);
  const hold=.8;
  const half=outward.duration+2*hold+back.turnTime;
  function sample(time:number){
    const t=time%half;
    const forward=time<half;
    const straight=forward?outward:back,turn=forward?back:reset;
    if(t>=half-turn.turnTime) return turn.sample(t-(half-turn.turnTime));
    return straight.sample(straight.turnTime+Math.min(outward.duration,Math.max(0,t-hold)));
  }
  return {sample,duration:half*2};
}

export function studio(canvas:HTMLCanvasElement,status:(s:string)=>void,design:BipedDesign) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  const scene=new T.Scene();
  scene.background=new T.Color(0xe8e6da);
  scene.fog=new T.FogExp2(0xe8e6da,.061);
  const camera=new T.OrthographicCamera(-2,2,1.15,-1.15,.05,60);
  const actor=cameraWalker(design);
  const route=loop(design);
  const group=new T.Group();
  group.add(actor.root);
  scene.add(group);
  const sky=new T.HemisphereLight(0xfffafa,0xd7b692,1.52);
  const sun=new T.DirectionalLight(0xffedd4,2.15);
  sun.position.set(-3,6,3);
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{left:-4,right:4,top:4,bottom:-4,near:.1,far:16});
  sun.shadow.mapSize.set(1024,1024);
  sun.shadow.normalBias=.004;
  sun.shadow.bias=-.00025;
  sun.shadow.radius=3;
  const rim=new T.DirectionalLight(0xd2edff,2.25);
  rim.position.set(3,3,-4);
  scene.add(sun,sky,rim);
  const floor=new T.Mesh(new T.PlaneGeometry(60,60),new T.MeshStandardMaterial({color:0xd8d6c6,roughness:1}));
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;
  scene.add(floor);
  const grid=new T.GridHelper(24,48,0x958e7e,0x958e7e);
  grid.material.transparent=true;grid.material.opacity=.18;
  grid.position.y=.001;
  scene.add(grid);
  const mark=new T.MeshBasicMaterial({color:0x93a49d});
  for(const z of [0,2.0412]) {
    const ring=new T.Mesh(new T.RingGeometry(.52,.529,80),mark);
    ring.rotation.x=-Math.PI/2;ring.position.set(0,.002,z);scene.add(ring);
  }
  const helper=new T.SkeletonHelper(actor.root);
  const line=new T.LineBasicMaterial({color:0x78ffed,depthTest:false,depthWrite:false});
  (helper.material as T.Material).dispose();
  helper.material=line;helper.renderOrder=8;helper.visible=false;
  scene.add(helper);
  const marker=new T.SphereGeometry(.023,12,10);
  const boneMat=new T.MeshBasicMaterial({color:0xffba52,depthTest:false,depthWrite:false});
  const dots=actor.bones.map(b=>{
    const dot=new T.Mesh(marker,boneMat);
    dot.renderOrder=10;b.add(dot);dot.visible=false;
    return dot;
  });
  let yaw=.52,seconds=0,playing=false,frame=0,last=0,previous='';
  function render(){
    const {x,z,frame}=route.sample(seconds);
    group.position.set(x,0,z);
    const pose=actor.apply(frame,seconds);
    const center=new T.Vector3(x,1,z);
    camera.position.copy(center).add(new T.Vector3(6*Math.sin(yaw),.83,6*Math.cos(yaw)));
    camera.lookAt(center);
    const s=playing?pose.action:seconds===0?'站稳':'已暂停';
    if(s!==previous){previous=s;status(s);}
    renderer.render(scene,camera);
  }
  const tick=(now:number)=>{
    if(!playing) return;
    if(last) seconds=(seconds+Math.min(.085,(now-last)/1000))%route.duration;
    last=now;render();frame=requestAnimationFrame(tick);
  };
  function run(on:boolean,restart=false) {
    cancelAnimationFrame(frame);
    if(restart) seconds=0;
    playing=on;last=0;render();
    if(on) frame=requestAnimationFrame(tick);
  }
  const resize=new ResizeObserver(()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w||!h) return;
    renderer.setSize(w,h,false);
    const v=Math.max(1.19,.72*h/w);
    Object.assign(camera,{top:v,bottom:-v,left:-v*w/h,right:v*w/h});
    camera.updateProjectionMatrix();render();
  });
  resize.observe(canvas);
  return {run,
    view(angle:number){yaw=angle;run(false,true);},
    bones(value:boolean){helper.visible=value;dots.forEach(dot=>{dot.visible=value;});render();},
    dispose(){
      resize.disconnect();cancelAnimationFrame(frame);
      const items=new Set<T.Material|T.BufferGeometry>();
      scene.traverse(o=>{
        if(o instanceof T.Mesh || o instanceof T.Line){
          items.add(o.geometry);
          for(const m of Array.isArray(o.material)?o.material:[o.material]) items.add(m);
        }
      });
      items.forEach(item=>item.dispose());sun.shadow.dispose();renderer.dispose();
    },
  };
}
