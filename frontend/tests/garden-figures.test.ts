import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { clearToken, setToken } from '@/lib/auth';
import { gardenFigures } from '@/lib/garden-figures';
import { barriers, entrance } from '@/lib/garden-view';
import { privateImageBlob } from '@/lib/private-images';
import { loadPrivateMotionShared } from '@/lib/private-motion';

vi.mock('@/lib/private-images',()=>({privateImageBlob:vi.fn()}));
vi.mock('@/lib/private-motion',()=>({loadPrivateMotionShared:vi.fn()}));

afterEach(()=>{
  clearToken();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function create() {
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null);
  const scene = new T.Scene();
  const figures = gardenFigures(scene,()=>{
    const foot = new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({transparent:true}));
    scene.add(foot);
    return foot;
  });
  const eye=entrance();
  figures.sync([{id:9,name:'云朵',image_path:'portraits/cloud.png'}],barriers);
  const update=(hidden=false,dt=0)=>figures.update(eye,dt,false,hidden,1.25,[]);
  update();
  const body=scene.children.find(obj=>obj instanceof T.Sprite) as T.Sprite;
  return {figures,scene,eye,update,body};
}

it('lets a missing portrait be picked by identity but never through a wall or while arranging',()=>{
  const {figures,scene,eye,update,body}=create();
  const camera = new T.PerspectiveCamera(56,1,.04,40);
  camera.position.set(eye.x,1.52,eye.z);
  // The only visible target for missing art is the centred nameplate.
  expect(body.scale.x/body.scale.y).toBeCloseTo(320/84);
  const target=body.position.clone();
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const ray = new T.Raycaster();
  ray.setFromCamera(new T.Vector2(),camera);
  scene.updateMatrixWorld();
  expect(figures.pick(ray,eye)?.id).toBe(9);
  update(true);
  expect(figures.pick(ray,eye)).toBeUndefined();
  update();
  const wall=new T.Mesh(new T.BoxGeometry(2,2,.1),new T.MeshBasicMaterial());
  wall.position.lerpVectors(camera.position,target,.5);
  scene.add(wall);
  scene.updateMatrixWorld();
  expect(figures.pick(ray,eye)).toBeUndefined();
  expect(ray.far).toBe(Infinity);
  scene.remove(wall);
  figures.sync([],barriers);
  expect(scene.children).toHaveLength(0);
  figures.dispose();
});

it('uses only a matching walk sheet, holds its first frame at rest and clears media on account change',async()=>{
  setToken('garden-test');
  const dispose=vi.fn();
  vi.mocked(loadPrivateMotionShared).mockResolvedValueOnce({dispose,asset:{
    spriteUrl:'blob:walk',backgroundUrl:'blob:bg',activity:'walk',
    frameWidth:128,frameHeight:128,frameCount:4,fps:4,
  }});
  vi.stubGlobal('Image',class {naturalWidth=512;naturalHeight=128;async decode(){}});
  const {figures,scene,update,body}=create();
  const data=new Uint8ClampedArray(128*128*4);
  for(let i=0;i<128*128;i++) if(Math.hypot(i%128-64,Math.floor(i/128)-64)<48) data[4*i+3]=255;
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({
    drawImage:vi.fn(),clearRect:vi.fn(),getImageData:()=>({width:128,height:128,data}),
  } as unknown as CanvasRenderingContext2D);
  expect(body.visible).toBe(false);
  await vi.waitFor(()=>expect(dispose).toHaveBeenCalledOnce());
  expect(loadPrivateMotionShared).toHaveBeenCalledWith(9,'garden-test',expect.any(AbortSignal),'walk');
  update();
  expect(privateImageBlob).not.toHaveBeenCalled();
  expect(body.visible).toBe(false);
  const model=scene.children.find(o=>o instanceof T.Mesh && o.material.map) as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>;
  expect(model.visible).toBe(true);
  const map=model.material.map!;
  const first=model.geometry;
  expect(map.repeat.x).toBe(.25);
  expect(map.offset.x).toBe(0);
  for(let i=0;i<38;i++) update(false,.05);
  expect(map.offset.x).toBe(.25);
  expect(model.geometry).not.toBe(first);
  const yaw=model.rotation.y;
  expect(yaw).not.toBeCloseTo(0);
  update();
  expect(model.rotation.y).toBe(yaw);
  expect(model.material.map).toBe(map);
  expect(model.geometry).toBe(first);
  expect(map.offset.x).toBe(0);
  const release=vi.spyOn(map,'dispose');
  clearToken();
  expect(release).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
  figures.dispose();
});

it('keeps the fallback for a missing walk and never starts a late portrait after removal',async()=>{
  setToken('garden-test');
  vi.mocked(loadPrivateMotionShared).mockResolvedValue({asset:null,dispose:vi.fn()});
  vi.mocked(privateImageBlob).mockRejectedValue(new Error('no portrait'));
  const first=create();
  first.figures.dispose();
  const second=create();
  await vi.waitFor(()=>{
    second.update();
    expect(second.body.visible).toBe(true);
  });
  expect(privateImageBlob).toHaveBeenCalledTimes(1);
  expect(privateImageBlob).toHaveBeenCalledWith('/uploads/portraits/cloud.png','garden-test',expect.any(AbortSignal));
  second.figures.dispose();
});

it('builds a rig on first appearance without a pack, then releases it on redraw or sign-out',async()=>{
  setToken('garden-test');
  vi.mocked(loadPrivateMotionShared).mockResolvedValue({asset:null,dispose:vi.fn()});
  vi.mocked(privateImageBlob).mockResolvedValue(new Blob([],{type:'image/png'}));
  const revoke=vi.fn();
  vi.stubGlobal('URL',class extends URL {
    static createObjectURL(){return 'blob:private';}
    static revokeObjectURL=revoke;
  });
  vi.stubGlobal('Image',class {naturalWidth=100;naturalHeight=100;async decode(){}});
  const {figures,scene,update,body,eye}=create();
  const ctx={drawImage:vi.fn(),putImageData:vi.fn(),getImageData(){
    const data=new Uint8ClampedArray(40000);
    for(let i=0;i<10000;i++) if(Math.hypot(i%100-50,Math.floor(i/100)-50)<40) data[4*i+3]=255;
    return {width:100,height:100,data};
  }};
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(ctx as unknown as CanvasRenderingContext2D);
  const find=()=>scene.children.find(o=>o instanceof T.SkinnedMesh) as T.SkinnedMesh;
  await vi.waitFor(()=>expect(find()).toBeDefined());
  update();
  const rig=find();
  expect(body.visible).toBe(false);
  expect(rig.visible).toBe(true);
  const camera=new T.PerspectiveCamera(56,1,.04,40);
  camera.position.set(eye.x,1.52,eye.z);
  camera.lookAt(rig.position.clone().add(new T.Vector3(0,.5,0)));
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  const ray=new T.Raycaster();
  ray.setFromCamera(new T.Vector2(),camera);
  expect(figures.pick(ray,eye)?.id).toBe(9);
  update(true);
  expect(rig.visible).toBe(false);
  const release=vi.spyOn(rig.geometry,'dispose');
  figures.sync([{id:9,name:'云朵',image_path:'portraits/new.png'}],barriers);
  expect(release).toHaveBeenCalledOnce();
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(ctx as unknown as CanvasRenderingContext2D);
  await vi.waitFor(()=>expect(find()).toBeDefined());
  expect(find()).not.toBe(rig);
  expect(privateImageBlob).toHaveBeenLastCalledWith('/uploads/portraits/new.png','garden-test',expect.any(AbortSignal));
  expect(revoke).toHaveBeenCalledTimes(2);
  clearToken();
  expect(scene.children).toHaveLength(0);
  figures.dispose();
});
