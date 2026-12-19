import {activityJourney,type Outing,type Phase} from './garden-activity';
import {activityProps} from './garden-activity-props';
import {seatCamera,gardenTable,tableJourney} from './garden-table';
import type {SceneTable,TablePhase} from './yard-mahjong';
import * as T from 'three';
import { areaAt, furniture, rooms, porch, type Area, type Room } from './garden-floor';
import { interior, type Progress } from './garden-interior';
import { furnish, gardenTextures } from './garden-scenery';
import { barriers, accessible, clear, clamp, directions, distance, entrance, moveViewer, trail, walkTrail, pool, type Point } from './garden-view';
import { pondJourney, type PondPhase } from './garden-pond-friends';
import { company } from './garden-company';
import { walkers, type Walker } from './garden-walk';

import { gardenActor } from './garden-actors';
import { gardenFigures } from './garden-figures';
import type { Resident } from './garden-residents';
import { gardenProps } from './garden-props';
import { availableSites, plots, type YardScene } from './garden-layout';

export type Place = 'pool' | 'desk';
export type SpeechPose = {phase?:import('./yard-call').CallPhase; id:import('./yard-call').CallTarget; until:number; open:number; width:number};
export type Experience = { tableLine?:import('./mahjong-voice').TableLine; outing?:Outing; inviting?:boolean; table?:SceneTable; working?:Room; speech?:SpeechPose; residents?:Resident[]; paused: boolean; reduced: boolean; talking: Walker | null; sitting: boolean; pondPaused?:boolean; pondRun?:number; visible: boolean; progress:Progress; yard?:YardScene };
type Events = {
  outing?:(run:number,phase:Phase,arrived?:Outing['id'][])=>void;
  table?:(phase:TablePhase)=>void;
  inspectTile?:(face?:string)=>void;
  chat:(id:number)=>void;
  plot: (index:number)=>void;
  ground: (point:Point)=>void;
  select: (id: Walker | Place) => void;
  interact: (room:Room)=>void;
  area: (room:Area)=>void;
  arrived: (room:Room,friend:Walker|number)=>void;
  pond:(phase:PondPhase, guest?:number)=>void;
  walking: (target:Area|null)=>void;
  ready: () => void;
  error: () => void;
  nearby: (friend: Walker | null) => void;
};
export function startGarden(canvas: HTMLCanvasElement, read: () => Experience, events: Events) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.needsUpdate=true;
  const scene = new T.Scene();
  const eye = entrance(), camera = new T.PerspectiveCamera(56,1,.04,40);
  const keys = new Set<string>();
  const mapCamera=new T.OrthographicCamera(-7,7,6,-6,.1,48);
  mapCamera.position.set(0,19,10);
  mapCamera.lookAt(0,0,0);
  let residents:ReturnType<typeof gardenFigures>|undefined;
  const nobody:Resident[]=[];
  let props:ReturnType<typeof gardenProps>|undefined;
  const bounds=()=>read().yard?.layout.bounds??barriers;
  const friends=company(events.arrived,Math.random,(from,to,avoid)=>trail(from,to,avoid,bounds()));
  const {position,invite}=friends;
  let outing:ReturnType<typeof activityJourney>,extras:ReturnType<typeof activityProps>|undefined;
  let phase:Phase|undefined,runId:number|undefined,lastLight='';
  function releaseOuting(){
    outing?.release();extras?.dispose();
    outing=extras=undefined;
  }
  let lastArrival='';
  function report(run:number,now:Phase,arrived:Outing['id'][]=[]){
    const key=now==='walking'?arrived.join(','):'';
    if(phase!==now || key!==lastArrival)events.outing?.(run,now,arrived);
    lastArrival=key;
    phase=now;
  }
  let table:ReturnType<typeof tableJourney>,board:ReturnType<typeof gardenTable>|undefined;
  let attempted:SceneTable['seats']|undefined;
  let seated=false;
  let preview:string|undefined,shownGame:SceneTable|undefined;
  function inspectTile(e?:PointerEvent){
    const face=e && seated && read().table?board?.faceAt(aim(e,camera)):undefined;
    if(face!==preview){preview=face;events.inspectTile?.(face);}
  }
  const endPreview=()=>inspectTile();
  function releaseTable(){
    endPreview();shownGame=undefined;
    table?.release();board?.dispose();
    table=board=undefined;seated=false;
    renderer.shadowMap.needsUpdate=true;
  }
  let journey:ReturnType<typeof pondJourney>;
  let activeRun=0;
  let bystanders=1;
  let pondPhase:PondPhase|undefined;
  function reportPond(phase:PondPhase){
    if(phase!==pondPhase)events.pond(phase,journey?.guestId);
    pondPhase=phase;
  }
  const bodies = new Map<Walker,T.Group>();
  const models:ReturnType<typeof gardenActor>[]=[];
  let stopped = false, frame = 0, last = 0, time = 0;
  let path:Point[]=[];
  let target:Area|null=null, area:Area='yard';
  function cancelRoute() {
    path=[];
    if(target){target=null; events.walking(null);}
  }
  function go(to:Area) {
    stop();
    path=trail(eye,to==='yard'?porch:rooms[to].seat,undefined,bounds());
    if(path.length) {target=to;events.walking(to);}
  }
  let gesture: {x:number; y:number; yaw:number; pitch:number; moved:boolean; id:number} | null = null;
  let previous: Walker | null = null;
  let nearest: Walker | null = null;
  let approaching=false;
  let disposeLight:(()=>void)|undefined;
  let assets: Awaited<ReturnType<typeof gardenTextures>> | undefined;
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    camera.aspect = w/h;
    camera.fov = canvas.closest('[data-table=true]')?
      T.MathUtils.radToDeg(2*Math.atan(.99/camera.aspect)):w/h<1.27?72:64;
    camera.updateProjectionMatrix();
    const width=Math.max(6.68,4.86*w/h);
    mapCamera.left=-width; mapCamera.right=width;
    mapCamera.top=width*h/w; mapCamera.bottom=-mapCamera.top;
    mapCamera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  const taps = new Map<string,number>();
  const stop = () => { keys.clear(); taps.clear(); cancelRoute(); gesture = null; last = 0; };
  function tap(code:string) {
    cancelRoute();
    taps.set(code,performance.now()+180);
  }
  function down(code: string) {
    if(read().outing || table || read().table || read().inviting || read().sitting || read().talking || read().yard?.draft) return;
    cancelRoute();
    keys.add(code);
  }
  const up = (code:string) => keys.delete(code);
  function key(event: KeyboardEvent) {
    if (!directions.includes(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.type === 'keydown') down(event.code);
    else up(event.code);
  }
  function begin(e: PointerEvent) {
    if(seated){inspectTile(e);return;}
    if (table || read().table || !e.isPrimary || e.button !== 0) return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    gesture = { x:e.clientX, y:e.clientY, yaw:eye.yaw, pitch:eye.pitch, id:e.pointerId, moved:false };
    cancelRoute();
  }
  function aim(e:PointerEvent,view:T.Camera) {
    const rect=canvas.getBoundingClientRect();
    const ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2((e.clientX-rect.x)*2/rect.width-1,1-(e.clientY-rect.y)*2/rect.height),view);
    return ray;
  }
  const lawn=new T.Plane(new T.Vector3(0,1,0),0);
  function placeAt(e:PointerEvent,snap:boolean) {
    const yard=read().yard;
    if(!yard?.draft?.kind) return;
    const p=aim(e,mapCamera).ray.intersectPlane(lawn,new T.Vector3());
    if(!p) return;
    const index=snap?availableSites(yard.layout,yard.draft.kind,yard.draft.id)
      .find(i=>distance(plots[i],p)<.55):undefined;
    if(index!==undefined) events.plot(index);
    else events.ground({x:p.x,z:p.z});
  }
  function turn(e: PointerEvent) {
    if(seated){inspectTile(e);return;}
    if (!gesture || e.pointerId !== gesture.id || read().sitting || read().outing) return;
    const x = e.clientX-gesture.x, y = e.clientY-gesture.y;
    if (!gesture.moved && Math.hypot(x,y)<5) return;
    gesture.moved = true;
    if(read().yard?.draft) {placeAt(e,false);return;}
    approaching=false;
    eye.yaw = gesture.yaw - x * 2.1 / canvas.clientWidth;
    eye.pitch = clamp(gesture.pitch + y * 1.5 / canvas.clientHeight,-1.13,.37);
  }
  function end(e: PointerEvent) {
    if(table || read().table)return;
    if (!gesture || gesture.id !== e.pointerId) return;
    const gestureStart=gesture, dragged = gesture.moved;
    gesture = null;
    const active=read().outing;
    if(active){
      if(phase==='active' && !active.leaving &&
          Math.hypot(e.clientX-gestureStart.x,e.clientY-gestureStart.y)<6){
        const picked=residents?.pick(aim(e,camera),eye);
        if(picked && (active.id===picked.id || active.others?.includes(picked.id)))events.chat(picked.id);
      }
      return;
    }
    if(read().sitting){
      if(pondPhase==='seated' && journey?.guestId && Math.hypot(e.clientX-gestureStart.x,e.clientY-gestureStart.y)<6){
        const picked=residents?.pick(aim(e,camera),eye);
        if(picked?.id===journey.guestId)events.chat(picked.id);
      }
      return;
    }
    if(read().talking) return;
    const editing=read().yard?.draft;
    if(editing?.kind) {placeAt(e,!dragged);return;}
    if(dragged) return;
    const ray=aim(e,editing?mapCamera:camera);
    const point = new T.Vector3();
    const here=areaAt(eye);
    const outside=here==='yard';
    const person=!editing && residents?.pick(ray,eye);
    if(person && !ray.intersectObjects([...bodies.values()].filter(s=>s.visible)).some(hit=>hit.distance<person.distance)) {
      events.chat(person.id);
      return;
    }
    if(outside && props && read().yard) {
      const picked=ray.intersectObjects(props.root.children,false)[0];
      if(editing) {
        if(picked) events.plot(picked.object.userData.slot);
        return;
      }
      if(picked && !ray.intersectObjects([...bodies.values()].filter(s=>s.visible)).some(hit=>hit.distance<picked.distance)) {
        events.plot(picked.object.userData.slot);
        return;
      }
    }
    const hit=ray.intersectObjects([...bodies.values()].filter(s=>s.visible && friends.reachable(s.name as Walker,eye)))[0];
    if(hit){events.select(hit.object.userData.walker as Walker);return;}
    if(!outside && !read().progress[here]?.mine) {
      const [x,z,w,d]={
        lounge:furniture.table, kitchen:furniture.island, bedroom:furniture.bed, bath:furniture.vanity,
      }[here];
      const height={lounge:.69,kitchen:1.25,bedroom:1.03,bath:1.4}[here];
      const bounds=new T.Box3(new T.Vector3(x-w/2,.04,z-d/2),new T.Vector3(x+w/2,height,z+d/2));
      if(ray.ray.intersectBox(bounds,point) && distance(eye,point)<3.9) {
        events.interact(here);
        return;
      }
    }
    if(outside) {
      if(ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,0,1),5.7),point)) {
        if(Math.abs(point.x+1)<.82 && point.y>=0 && point.y<2.54){go('lounge');return;}
        if(point.x>0 && point.x<3.94 && point.y>.36 && point.y<3.45){events.select('desk');return;}
      }
    }
    if(!ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),point)) return;
    if(outside && Math.abs(point.x-pool.x)<pool.width/2 && Math.abs(point.z-pool.z)<pool.depth/2) {
      events.select('pool');
    } else if(accessible(point,bounds())) {
      // A tap on a wall must not send the viewer to a room behind it.
      if(clear(eye,point,bounds())) path=[{x:point.x,z:point.z}];
    }
  }
  canvas.addEventListener('keydown',key);
  canvas.addEventListener('keyup',key);
  canvas.addEventListener('pointerdown',begin);
  canvas.addEventListener('pointermove',turn);
  canvas.addEventListener('pointerup',end);
  canvas.addEventListener('pointercancel',stop);
  canvas.addEventListener('pointercancel',endPreview);
  canvas.addEventListener('pointerleave',endPreview);
  canvas.addEventListener('blur',stop);
  canvas.addEventListener('webglcontextlost',events.error);
  window.addEventListener('blur',stop);
  document.addEventListener('visibilitychange',stop);
  const pressed = (code:string) => Number(keys.has(code) || (taps.get(code)??0)>performance.now());
  function navigate(dt:number) {
    eye.yaw += (pressed('ArrowRight')-pressed('ArrowLeft'))*dt*1.6;
    if(target) {
      const view=target==='yard'?porch:rooms[target].seat;
      const next=path[0];
      const angle=next && distance(eye,view)>1.1?Math.atan2(next.x-eye.x,eye.z-next.z):view.yaw;
      const diff=angle-eye.yaw;
      eye.yaw+=clamp(Math.atan2(Math.sin(diff),Math.cos(diff)),-dt*2.9,dt*2.9);
      eye.pitch+=clamp(view.pitch-eye.pitch,-dt,dt);
      if(!next && Math.cos(diff)>.999 && Math.abs(eye.pitch-view.pitch)<.01) cancelRoute();
    }
    if(path.length) walkTrail(eye,path,dt*2.35);
    else moveViewer(eye,pressed('KeyD')-pressed('KeyA'),
      pressed('KeyW')+pressed('ArrowUp')-pressed('KeyS')-pressed('ArrowDown'),dt,friends.yardWalkers(),bounds());
    const current=areaAt(eye);
    if(current!==area){area=current;events.area(area);}
  }
  void gardenTextures().then(maps=>{
    if(stopped){ Object.values(maps).forEach(map=>map.dispose()); return; }
    assets=maps;
    const { shadow,fish,surface,showCanopy }=furnish(scene,maps);
    props=gardenProps(scene,maps.wood);
    residents=gardenFigures(scene,shadow);
    let lastYard:YardScene|undefined;
    const room=interior(scene,maps,shadow);
    disposeLight=room.dispose;
    const actors=walkers.map(id=>{
      const actor=gardenActor(id),figure=actor.root;
      models.push(actor);
      bodies.set(id,figure);
      scene.add(figure);
      const foot=shadow(0,0,1,.5);
      return {id,actor,figure,foot};
    });
    // Warm up the hidden activity materials (especially the illustrated pages)
    // before the first interaction, while the scene is still loading.
    renderer.compile(scene,camera);
    let first=true;
    let lastView='', lastProgress:Progress|undefined;
    function render(now:number) {
      if(stopped) return;
      frame=requestAnimationFrame(render);
      const state=read();
      if(!state.visible || document.hidden){ last=0; nearest=null; return; }
      if(last && now-last<1000/45) return;
      const elapsed=last?(now-last)/1000:0;
      const dt=Math.min(.06,elapsed);
      last=now;
      if(!state.reduced) time+=dt;
      let look=eye;
      const editing=!!state.yard?.draft;
      if(state.yard!==lastYard) {
        showCanopy(!editing);
        if(state.yard) props?.update(state.yard);
        if(!accessible(eye,bounds())) Object.assign(eye,entrance());
        if(lastYard?.layout!==state.yard?.layout && path.some((p,i)=>!clear(path[i-1]??eye,p,bounds()))) cancelRoute();
        lastYard=state.yard;
        renderer.shadowMap.needsUpdate=true;
      }
      residents?.sync(state.residents??nobody,bounds());
      const game=state.table;
      if(game && attempted!==game.seats && !journey){
        stop();cancelRoute();releaseTable();attempted=game.seats;
        const labels='broadcast' in game?game.labels:undefined;
        table=tableJourney(eye,friends,bounds(),id=>residents?.pondGuest(id),game.seats,labels);
        if(table){
          board=gardenTable(scene,table.center,table.seats,labels);
          renderer.shadowMap.needsUpdate=true;
        }else events.table?.('blocked');
      }
      if(!game)attempted=undefined;
      if(game && table && (table.bounds!==JSON.stringify(bounds()) ||
        table.seats.some(id=>typeof id==='number' && !('broadcast' in game && game.labels.has(id)) && residents?.pondGuest(id)?.id!==id))){
        releaseTable();events.table?.('blocked');
      }
      const atTable=table?.update(game?.paused?0:dt,!game);
      if(game && atTable?.seated){
        if(!seated){seated=true;events.table?.('seated');}
        if(shownGame!==game){endPreview();shownGame=game;}
        board?.paint(game,Math.min(.14,elapsed),state.reduced);
      }
      const guest=residents?.pondGuest(journey?.guestId ?? (state.speech?.phase && typeof state.speech.id==='number'?state.speech.id:undefined));
      // A refresh may re-create the same layout. Only invalidate the
      // checked path if the actual obstacles or participant have changed.
      const obstructed=journey && journey.bounds!==bounds() &&
        JSON.stringify(journey.bounds)!==JSON.stringify(bounds());
      if(journey && (editing || obstructed ||
        (journey.guestId!==undefined && guest?.id!==journey.guestId))){
        journey.release();
        journey=undefined;
        if(state.sitting)reportPond('blocked');
      }
      const run=state.pondRun??0;
      if(!state.sitting || activeRun!==run)pondPhase=undefined;
      if(state.sitting && !journey && !pondPhase){
        activeRun=run;
        stop();approaching=false;
        journey=pondJourney(eye,friends,state.talking,bounds(),guest);
        reportPond(journey?'walking':'blocked');
      }
      // Finish rising before accepting a second invitation, even when
      // both clicks land between two WebGL frames.
      const current=state.sitting && activeRun===run;
      const pausedTrip=!!state.pondPaused && current;
      const trip=journey?.update(pausedTrip?0:elapsed,current,state.reduced);
      if(current && trip)reportPond(trip.phase);
      bystanders=clamp(bystanders+(journey?.selected?-1:1)*elapsed*2.5,0,1);
      const plan=state.outing;
      if(runId!==plan?.run){
        releaseOuting();
        runId=plan?.run;
        phase=undefined;
      }
      if(plan && !journey && !table && !game){
        if(!outing && !phase){
          stop();approaching=false;
          outing=activityJourney(eye,friends,bounds(),id=>residents?.pondGuest(id),plan);
          if(outing)extras=activityProps(scene,plan);
        }
        if(!outing || !outing.valid(bounds())){
          releaseOuting();
          report(plan.run,plan.leaving?'finished':'blocked');
        }
      }
      const together=plan && outing?.update(dt,plan);
      const toast=plan && together && extras?.update(together,plan);
      if(together && plan){
        const current=areaAt(eye);
        if(current!==area){area=current;events.area(area);}
        report(plan.run,together.phase,together.arrived);
      }
      if(!plan && !editing && !state.talking && !state.sitting && !journey && !state.inviting && !game && !table) navigate(dt);
      if(!plan && !editing && !state.sitting && !journey && !state.inviting && !game && !table) friends.update(look,dt,state.paused,state.talking,state.working,!!state.speech?.phase);
      if(previous!==state.talking) {
        stop();
        previous=state.talking;
        approaching=!!previous && !state.sitting && area==='yard' && friends.reachable(previous,eye);
      }
      if(approaching && state.talking && !state.sitting && !journey && !state.inviting && !game && !table) {
        const friend=position(state.talking);
        const delta=Math.atan2(friend.x-eye.x,eye.z-friend.z)-eye.yaw;
        const turn=Math.atan2(Math.sin(delta),Math.cos(delta));
        const tilt=-Math.atan2(.88,distance(eye,friend))-eye.pitch;
        eye.yaw+=clamp(turn,-2.4*dt,2.4*dt);
        eye.pitch+=clamp(tilt,-dt,dt);
        if(Math.abs(turn)<.02 && Math.abs(tilt)<.02 && (state.reduced || distance(eye,friend)<2.16)) approaching=false;
        else if(!state.reduced && Math.abs(turn)<.28 && distance(eye,friend)>=2.16){
          const start={...eye};
          moveViewer(eye,0,1,dt,walkers.map(position),bounds());
          if(dt && distance(eye,start)<.001) approaching=false;
        }
      }
      const nearby=plan || game || table || editing || area!=='yard' || target || state.talking || state.sitting ? null : walkers.find(id=>{
        if(!friends.reachable(id,eye)) return false;
        const p=position(id), d=distance(eye,p);
        return d<2.65 && (p.x-eye.x)*Math.sin(eye.yaw)+(eye.z-p.z)*Math.cos(eye.yaw)>d*.85;
      })??null;
      if(nearest!==nearby) {
        nearest=nearby;
        events.nearby(nearby);
      }
      if(together)look={...eye,...together.camera};
      const tableEye=game && table && atTable?.seated && 'snapshot' in game &&
        (game.seats[0]==='me'||game.closeUp)?seatCamera(table.center,!!game.closeUp):undefined;
      if(tableEye)look={...eye,...tableEye};
      camera.position.set(look.x,tableEye?.height??together?.height??atTable?.height??trip?.height??1.52,look.z);
      camera.rotation.set(look.pitch,-look.yaw,0,'YXZ');
      const fixedTable=!!atTable?.seated;
      const cue=fixedTable && !game?.paused?state.tableLine:undefined;
      const beat=cue?.audio?.currentTime??0;
      const localVoice:SpeechPose|undefined=cue?.speaker && cue.speaker!=='me' && !state.reduced?
        {id:cue.speaker,phase:'speaking',until:performance.now()+100,open:.18+.57*Math.sin(beat*17)**2,width:.94}:undefined;
      const speech=state.speech?.phase?state.speech:localVoice??state.speech;
      const tableTime=fixedTable && !state.reduced?board?.clock:undefined;
      residents?.update(fixedTable?{...look,atTable:true,tableTime}:look,dt,trip?.step?pausedTrip:state.paused || !!state.talking || state.sitting,
        editing || !bystanders,time,walkers.map(position),trip?.step,bystanders,speech,
        target ? target==='yard'?porch:rooms[target].seat : undefined,together?.steps??atTable?.steps,
        toast?{id:plan?.id,amount:toast}:board?.motion,together?.offsets);
      for(const {id,actor,figure,foot} of actors) {
        const seat=outing?.places.get(id)??table?.places.get(id)??journey?.places.get(id);
        const opacity=seat?1:table||outing?0:bystanders;
        figure.visible=foot.visible=!editing && opacity>0;
        const offset=seat && together?.offsets.get(id);
        const base=seat??position(id);
        const x=base.x+(offset?.x??0),z=base.z+(offset?.z??0);
        const still=seat?pausedTrip || !seat.path.length:state.paused || state.reduced || state.talking===id;
        if(!seat && !state.paused && !state.reduced && state.speech?.phase && state.speech.id===id)
          friends.faceListener(id,look,dt);
        const {yaw}=friends.appearance(id,still);
        figure.rotation.set(0,seat?.yaw??yaw,offset?.roll??0,'ZXY');
        figure.rotation.x=toast?toast*.24:board?.motion?.id===id?board.motion.amount*.12:0;
        const ground=z< -5.7?.069:0;
        figure.position.set(x,ground+(offset?.lift??0),z);
        foot.position.set(x,ground+.021,z);
        const separation=distance({x,z},look);
        const voice=speech?.id===id && speech.phase?speech:undefined;
        const handling=board?.motion?.handling && board.motion.id===id?board.motion.amount:0;
        actor.update(dt,still,fixedTable?opacity:opacity*clamp((separation-.48)/.48,0,1),seat?.sit,voice,tableTime,handling,handling?board?.motion?.grip:undefined);
        figure.visible=foot.visible=figure.visible && (fixedTable || separation>.48);
        if(offset?.lift)foot.visible=false;
      }
      if(atTable?.finished)releaseTable();
      if(trip?.finished)journey=undefined;
      surface.uniforms.seconds.value=time;
      fish.forEach((k,i)=>{
        const angle=time*(.26+i*.031)+i*2.4;
        k.position.set(pool.x+Math.cos(angle)*(1.18-i*.14),.074,pool.z+Math.sin(angle)*1.42);
        k.rotation.y=-angle-Math.PI/2;
        k.children[1].rotation.y=Math.sin(time*5+i)*.37;
      });
      // The rear rooms have no direct view of the moving garden when facing the side walls.
      const still=!plan && (area==='bedroom' || area==='bath') && Math.abs(Math.sin(eye.yaw))>.97 &&
        !state.speech?.phase && !friends.moving() && !state.residents?.length;
      const view=still?[eye.x,eye.z,eye.pitch,eye.yaw,canvas.width,canvas.height].join('/'):'';
      if(!first && view && view===lastView && lastProgress===state.progress) return;
      lastView=view;
      const light=together?.amount===1 && plan?.kind==='sleep' && !(plan.cue%2)?'dark':
        together?.amount===1 && plan?.kind==='rest' && plan.cue%2?'lamp':'';
      if(lastProgress!==state.progress || lastLight!==light){
        room.update(renderer,light==='lamp'?{...state.progress,lounge:{mine:!!state.progress.lounge?.mine,shared:true,extra:state.progress.lounge?.extra}}:state.progress,light==='dark');
        lastLight=light;
      }
      lastProgress=state.progress;
      renderer.render(scene,editing?mapCamera:camera);
      if(first){first=false; events.ready();}
    }
    frame=requestAnimationFrame(render);
  }).catch(()=>{ if(!stopped) events.error(); });
  return {
    down, up, tap, stop, go,
    invite(id:Walker|number,room:Room|null){
      if(typeof id!=='number')return invite(id,room);
      return residents?.invite(id,room,()=>{if(room)events.arrived(room,id);})??false;
    },
    reset() { stop(); Object.assign(eye,entrance()); },
    dispose() {
      stopped=true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('keydown',key);
      canvas.removeEventListener('keyup',key);
      canvas.removeEventListener('pointerdown',begin);
      canvas.removeEventListener('pointermove',turn);
      canvas.removeEventListener('pointerup',end);
      canvas.removeEventListener('pointercancel',stop);
      canvas.removeEventListener('pointercancel',endPreview);
      canvas.removeEventListener('pointerleave',endPreview);
      canvas.removeEventListener('blur',stop);
      canvas.removeEventListener('webglcontextlost',events.error);
      window.removeEventListener('blur',stop);
      document.removeEventListener('visibilitychange',stop);
      for(const actor of models) actor.dispose();
      releaseOuting();
      releaseTable();
      residents?.dispose();
      props?.dispose();
      const materials=new Set<T.Material>();
      scene.traverse(obj=>{
        if(obj instanceof T.DirectionalLight) obj.shadow.dispose();
        if(obj instanceof T.Mesh || obj instanceof T.Sprite) {
          if(obj instanceof T.Mesh) obj.geometry.dispose();
          if(obj instanceof T.InstancedMesh) obj.dispose();
          materials.add(obj.material);
        }
      });
      materials.forEach(m=>{ if(m instanceof T.MeshBasicMaterial) m.map?.dispose(); m.dispose(); });
      if(assets) Object.values(assets).forEach(map=>map.dispose());
      disposeLight?.();
      renderer.dispose();
    },
  };
}
