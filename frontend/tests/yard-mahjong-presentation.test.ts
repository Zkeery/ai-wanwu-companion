import {sculptWalker} from '@/lib/garden-sculpt';
import {tablePose,wallPosition,takeFromWall} from "@/lib/mahjong-reach";
import {seatedPlayer} from "@/lib/mahjong-player";
import * as T from 'three';
import {afterEach,expect,it,vi} from 'vitest';
import {drawFace} from '@/lib/mahjong-art';
import {gardenTable,seatCamera} from '@/lib/garden-table';
import {resumeRound,type Seat} from '@/lib/yard-mahjong';

afterEach(()=>vi.restoreAllMocks());
function paint(){
  const arcs=new Set<string>(),words:string[]=[];
  let bands=0;
  const ctx={fillRect(){},strokeRect(){},beginPath(){},fill(){},lineTo(){},moveTo(){},setTransform(){},
    closePath(){bands++;},arc(x:number,y:number){arcs.add(x+','+y);},fillText(t:string){words.push(t);}};
  return {ctx:ctx as unknown as CanvasRenderingContext2D,arcs,words,bands:()=>bands};
}
it('has the correct pip centers, bamboo counts and wan numerals for all 27 faces',()=>{
  Array.from('一二三四五六七八九').forEach((r,i)=>{
    const dots=paint(),bamboo=paint(),wan=paint();
    drawFace(dots.ctx,r+'筒');drawFace(bamboo.ctx,r+'条');drawFace(wan.ctx,r+'万');
    expect(dots.words).toEqual([]);expect(bamboo.words).toEqual([]);
    expect(dots.arcs.size).toBe(i?i+1:13); // One ornate disc with a 12-petal ring
    if(i)expect(bamboo.bands()).toBe((i+1)*6);
    else expect(bamboo.arcs.size).toBeGreaterThan(1); // Sparrow
    expect(wan.words).toEqual([r,'萬']);
  });
});
it.each([true,false])('shows the player and their faces only when participating (%s)',playing=>{
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(()=>paint().ctx);
  const available:Seat[]=['xiaoq','tao',-1,-2],seats:Seat[]=playing?['me','xiaoq','tao',-1]:available;
  const {game}=resumeRound({seed:12,log:[],rules:'sichuan',seats},available);
  const snapshot=game.getSnapshot();
  const scene=new T.Scene(),center={x:2,z:-.9},board=gardenTable(scene,center,seats);
  board.paint({snapshot,seats,guests:[],paused:false},.1);
  const person=scene.getObjectByName('yard-mahjong-me');
  expect(!!person?.visible).toBe(playing);
  const view=scene.getObjectByName('home-mahjong-game-view')!;
  const tiles=view.userData.snapshot.tiles as {text:string|null;actorId:number;x:number;z:number}[];
  const visible=tiles.filter(t=>t.text);
  expect(visible.map(t=>t.text)).toEqual(playing?snapshot.players[0].hand:[]);
  scene.updateMatrixWorld(true);
  for(const t of tiles){
    const p=view.localToWorld(new T.Vector3(t.x,1,t.z));
    const ray=new T.Raycaster(p,new T.Vector3(0,-1,0));
    expect(board.faceAt(ray)).toBe(t.text??undefined);
  }
  if(person){
    const camera=new T.PerspectiveCamera(50,2.14,.04,40);
    const pose=seatCamera(center,false);
    camera.position.set(pose.x,pose.height,pose.z);
    camera.rotation.set(pose.pitch,-pose.yaw,0,'YXZ');camera.updateMatrixWorld();
    const head=person.localToWorld(new T.Vector3(0,.74,-.05)).project(camera);
    expect(Math.max(Math.abs(head.x),Math.abs(head.y))).toBeLessThan(1);
    expect(visible[0].x).toBeGreaterThan(visible.at(-1)!.x);
  }
  board.dispose();expect(scene.children).toHaveLength(0);
});

it('keeps seats responsive at settlement without another move and respects reduced motion',()=>{
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(()=>paint().ctx);
  const seats:Seat[]=['me','xiaoq','tao',-1];
  const {game}=resumeRound({seed:16,log:Array(161).fill(null),rules:'sichuan',seats},seats.slice(1));
  const snapshot=game.getSnapshot();
  expect(snapshot.wallRemaining).toBe(21);
  expect(snapshot.settlement?.reason).toBe('three-winners');
  const scene=new T.Scene(),board=gardenTable(scene,{x:0,z:0},seats);
  const table={seats,snapshot,guests:[],paused:false};
  const reached=new Set();
  for(let i=0;i<160;i++){
    board.paint(table,.05);
    if(board.motion && board.motion.amount>.25)reached.add(board.motion.id);
  }
  expect(reached).toEqual(new Set(seats));
  board.paint(table,.05,true);
  expect(board.motion).toBeUndefined();
  expect(game.getSnapshot()).toBe(snapshot);
  board.dispose();
});

it('pinches between thumb and index on either side without extending a bone past its reach',()=>{
  const player=seatedPlayer();
  const hands=new Set();
  const v=new T.Vector3();
  for(const side of [-1,1])for(const draw of [false,true])for(const slot of [0,5,33,54]){
    const rack=new T.Vector3(side*.286,.446,.51);
    const sourceSide=Math.floor(slot/2)%4;
    const path={side:0,sourceSide,draw,from:draw?wallPosition(slot):rack,to:draw?rack:new T.Vector3(0,.444,0)};
    for(const t of [.29,.39,.49,.60]){
      // A remote stack is handed across the table before this seat grips it.
      const pose=tablePose(path,draw && sourceSide!==0?.46+.54*t:t);
      player.reach(0,pose,1);
      hands.add(pose.hand);
      const hand=player.root.getObjectByName(pose.hand>0?'player-right-hand':'player-left-hand')!;
      const thumb=hand.getObjectByName('thumb')!.getWorldPosition(v).sub(pose.point).clone();
      const index=hand.getObjectByName('fingertip')!.getWorldPosition(v).sub(pose.point);
      expect(thumb.z).toBeCloseTo(.039,3);
      expect(index.z).toBeCloseTo(-.035,3);
      expect(Math.max(Math.abs(thumb.x),Math.abs(index.x))).toBeLessThan(.005);
      expect(pose.grip).toBeCloseTo(1,4);
    }
    const done=tablePose(path,1);
    expect(done.point.distanceTo(path.to)).toBeLessThan(.0001);
    expect([done.amount,done.grip]).toEqual([0,0]);
  }
  expect(hands.size).toBe(2);
  player.dispose();
});
it('picks exposed wall backs first, with no reuse even when the near wall runs out',()=>{
  const wall=Array.from({length:55},(_,i)=>i);
  const seen=new Set();
  for(let i=0;i<55;i++){
    const taken=takeFromWall(wall,i%4)!;
    if(!(taken%2))expect(wall).not.toContain(taken+1);
    seen.add(taken);
  }
  expect(seen.size).toBe(55);
  expect(takeFromWall(wall,0)).toBeUndefined();
});
it('pauses a real draw and discard mid-transfer, then lands each exactly once and hides the draw face',()=>{
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(()=>paint().ctx);
  const seats:Seat[]=['me','xiaoq','tao',-1];
  const round=resumeRound({seed:16,log:[],rules:'sichuan',seats},seats.slice(1));
  const scene=new T.Scene(),board=gardenTable(scene,{x:0,z:0},seats);
  const transfer=scene.getObjectByName('mahjong-transfer')!;
  const seen=new Set();
  for(let i=0;i<80 && seen.size<2;i++){
    const snapshot=round.game.getSnapshot(),table={snapshot,seats,guests:[],paused:false};
    board.paint(table,.37);
    if(transfer.visible && snapshot.lastEvent?.actorId===1){
      const kind=snapshot.lastEvent.kind;
      seen.add(kind);
      expect(board.motion?.id).toBe('me');
      expect(transfer.children.some(c=>c.visible && c.userData.mahjongFaceOverlay)).toBe(kind==='discard');
      const point=transfer.position.clone(),time=board.clock;
      board.paint({...table,paused:true},5);
      expect(board.clock).toBe(time);
      expect(transfer.position.equals(point)).toBe(true);
    }
    board.paint(table,1);
    expect(transfer.visible).toBe(false);
    expect(round.game.getSnapshot()).toBe(snapshot);
    round.advance();
  }
  expect(seen).toEqual(new Set(['draw','discard']));
  board.dispose();round.game.dispose();
});

it('attaches the lifted tile to the posed paw in world space, then slides only along the felt',()=>{
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(()=>paint().ctx);
  const seats:Seat[]=['me','xiaoq','tao',-1],center={x:1.21,z:-1.9};
  const round=resumeRound({seed:16,log:[],rules:'sichuan',seats},seats.slice(1));
  const scene=new T.Scene(),board=gardenTable(scene,center,seats);
  const tile=scene.getObjectByName('mahjong-transfer')!;
  const seen=new Set();
  for(let i=0;i<60 && seen.size<4;i++){
    const snapshot=round.game.getSnapshot(),table={snapshot,seats,guests:[],paused:false};
    const e=snapshot.lastEvent;
    if(e && (e.actorId===2 || e.actorId===3) && (e.kind==='draw' || e.kind==='discard') && !seen.has(e.actorId+e.kind)){
      const id=e.actorId===2?'xiaoq':'tao',actor=sculptWalker(id);
      const turn=-(e.actorId-1)*Math.PI/2;
      actor.root.position.set(center.x+1.13*Math.sin(turn),0,center.z+1.13*Math.cos(turn));
      actor.root.rotation.set(.12,turn+Math.PI,0,'YXZ');
      scene.add(actor.root);
      let prev=0;
      for(const t of [.29,.34,.39,.44,.49,.54,.59,.60,.73]){
        board.paint(table,(t-prev)*1.02);
        prev=t;
        const motion=board.motion!;
        const grip=motion.grip!;
        expect(motion.id).toBe(id);
        expect(grip).toBeDefined();
        const bind=vi.spyOn(grip,'bind');
        actor.pose(0,0,1,{turn:0,nod:0,reach:motion.amount,grip});
        expect(tile.visible).toBe(true);
        if(t<=.60){
          expect(bind).toHaveBeenCalledTimes(1);
          const [paw,offset]=bind.mock.calls[0];
          const centerOfTile=tile.getWorldPosition(new T.Vector3());
          expect(paw.localToWorld(offset).distanceTo(centerOfTile)).toBeLessThan(.00001);
          expect(centerOfTile.distanceTo(grip.target)).toBeLessThan(.00001);
          if(e.kind==='draw')expect(tile.userData.mahjongFaceExposed).toBe(false);
        }else{
          expect(bind).not.toHaveBeenCalled();
          if(e.kind==='discard')expect(tile.position.y).toBeLessThanOrEqual(.446);
        }
      }
      seen.add(e.actorId+e.kind);
      actor.root.removeFromParent();
    }
    board.paint(table,1);
    round.advance();
  }
  expect(seen.size).toBe(4);
  board.dispose();round.game.dispose();
});
it('a far draw is passed from the near seat to the drawer on the table, never airborne without a grip',()=>{
  for(let side=0;side<4;side++)for(let sourceSide=0;sourceSide<4;sourceSide++){
    if(sourceSide===side)continue;
    const from=wallPosition(41+2*sourceSide);
    const to=new T.Vector3(.11,.462,.51).applyAxisAngle(new T.Vector3(0,1,0),-side*Math.PI/2);
    const path={draw:true,side,sourceSide,from,to};
    expect(tablePose(path,0).point.distanceTo(from)).toBeLessThan(.00001);
    const holders=new Set();
    let prev=from;
    for(let i=1;i<=200;i++){
      const t=i/200,pose=tablePose(path,t);
      if(pose.grip===1)holders.add(pose.side);
      else if(t>.276 && t<.60)expect(pose.point.y).toBeCloseTo(.446,6);
      expect(pose.point.distanceTo(prev)).toBeLessThan(.04);
      prev=pose.point;
    }
    expect(holders).toEqual(new Set([side,sourceSide]));
    expect(prev.distanceTo(to)).toBeLessThan(.00001);
  }
});
