import * as T from 'three';
import type {cameraWalker} from './biped-camera';
import type {CallPhase} from './yard-call';

type Actor=ReturnType<typeof cameraWalker>;
const clamp=T.MathUtils.clamp;
const damp=T.MathUtils.damp;

// The two portrait builders have different cheek surfaces. Place a flexible
// mouth on that surface so the corners stay attached in profile, too.
function mouth(actor:Actor){
  const rest=actor.parts.filter(p=>p.name==='rest-smile'||p.name.startsWith('speech-'));
  const anchor=rest.find(p=>p.name==='rest-smile')?.parent;
  if(!anchor)return;
  const perfume=!!actor.head.getObjectByName('cheeks');
  const count=24;
  const geo=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array((count+1)*3*3),3);
  const indices:number[]=[];
  const colors:number[]=[];
  for(let row=0;row<3;row++)for(let i=0;i<=count;i++){
    const k=row*(count+1)+i;
    if(i<count && row<2)indices.push(k,k+count+1,k+1,k+1,k+count+1,k+count+2);
    colors.push(...new T.Color(row===2?0xe87670:row===1?0x7d273a:0x451827).toArray());
  }
  geo.setIndex(indices);geo.setAttribute('position',positions);
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const lips=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true}));
  lips.name='call-lips';lips.visible=false;lips.frustumCulled=false;
  anchor.add(lips);actor.parts.push(lips);
  let aperture=0,stretch=1;
  return (active:boolean,open:number,width:number,dt:number)=>{
    if(active!==lips.visible){
      lips.visible=active;
      for(const part of rest)part.visible=!active && part.name!=='speech-vowel';
    }
    if(!active){aperture=0;stretch=1;return;}
    aperture=open===0?0:damp(aperture,open,60,dt);
    stretch=damp(stretch,width||1,40,dt);
    // A small jaw opening on a rounded vowel still needs a circular aperture.
    // Narrow the corners and relax the smile, leaving a closed mouth at rest.
    const purse=clamp((.93-stretch)/.32,0,1)*clamp(aperture/.2,0,1);
    for(let i=0;i<=count;i++){
      const t=2*i/count-1,curve=Math.sqrt(Math.max(0,1-t*t));
      const x=t*(perfume?.044:.05)*stretch*(1-.49*purse);
      const round=Math.max(0,1-stretch);
      const y0=(perfume?-.056:-.075)-(.009*(1-aperture)+.002)*(1-t*t*(1-purse));
      const h=curve*(.0045+aperture*.039+round*aperture*.021+.011*purse);
      for(let row=0;row<3;row++){
        const y=y0+[.23,-.53,-.77][row]*h;
        const n=y/(perfume?.166:.19);
        const w=perfume?.163-.022*n+.012*Math.exp(-(((n+.35)/.3)**2)):.224-.031*n;
        const z=(perfume?.077:0)+(perfume?.137:.162)*Math.sqrt(Math.max(0,1-n*n-(x/w)**2))-(perfume?.034:.021)*n;
        positions.setXYZ(row*(count+1)+i,x,y,z+.004+.012*round*curve);
      }
    }
    positions.needsUpdate=true;
  };
}

export function expression(actor:Actor,id:number){
  const eyes:T.Object3D[]=[],pupils:T.Object3D[]=[];
  actor.head.traverse(node=>{
    if(node.name==='blinking-eye')eyes.push(node);
    if(node.name==='gaze')pupils.push(node);
  });
  const brows=actor.parts.filter(p=>p.name==='brow');
  const lips=mouth(actor);
  let glance=0,lift=0,brow=0,gaze=0;
  const offset=(id*.713)%4;
  return (dt:number,time:number,angle:number,moving:boolean,seated:number,
          speaking:boolean,phase?:CallPhase,open=0,width=0)=>{
    const t=time+offset;
    const listening=phase==='listening',thinking=phase==='thinking';
    const attention=!!phase || speaking;
    // Eyes lead the neck. Walking keeps most attention on the path.
    const limit=moving?.34:.91;
    const turn=attention?clamp(angle,-limit,limit):-.44*seated;
    gaze=damp(gaze,turn,6,dt);
    const away=thinking?.67:Math.sin(t*1.32)>.94?-.32:0;
    glance=damp(glance,clamp(.78*(angle-gaze)+away,-1,1)*(attention?1:0),13,dt);
    lift=damp(lift,thinking?.8:attention?.36:-.12*seated,10,dt);
    brow=damp(brow,thinking?.006:listening?.003:open*.004,9,dt);
    const cycle=3.4+offset*.32;
    const blink=Math.max(0,1-Math.abs(t%cycle-1.9)/.101);
    for(const eye of eyes)eye.scale.y=1-.95*blink*blink*(3-2*blink);
    for(const pupil of pupils)pupil.position.set(.006*glance,.004*lift,0);
    for(const mesh of brows)mesh.position.y=brow;
    actor.chest.rotation.y+=gaze*.2;
    actor.neck.rotation.y+=gaze*.8;
    const nod=listening&&!moving?Math.max(0,Math.sin(t*1.85))**12*.055:0;
    actor.neck.rotation.x+=nod-(attention?(moving?.06:.16)+seated*.12:0);
    actor.neck.rotation.z+=thinking?.048:0;
    lips?.(!!phase,phase==='speaking'?open:0,width,dt);
  };
}
