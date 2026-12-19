import * as T from 'three';
import {afterEach,expect,it,vi} from 'vitest';
import {GET} from '@/app/local-blender-home/assets/[asset]/route';
import {gardenActor} from '@/lib/garden-actors';
import {bodyVolume,volumeMaterial} from '@/lib/garden-volume';

afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});

it.each(['xiaoq','tao'] as const)('turns the complete %s without stretching parts or losing click identity',id=>{
  const actor=gardenActor(id);
  const {root}=actor;
  actor.update(.04,true,1);
  const meshes:T.Mesh[]=[];
  root.traverse(o=>{if(o instanceof T.Mesh) meshes.push(o);});
  expect(meshes.length).toBeGreaterThan(30);
  const original=meshes.map(m=>m.scale.clone());
  for(const yaw of [0,.5,Math.PI/2,2.4,Math.PI,4.8]) {
    root.rotation.y=yaw;
    root.updateMatrixWorld(true);
    const ray=new T.Raycaster(new T.Vector3(0,.47,3),new T.Vector3(0,0,-1));
    expect(ray.intersectObject(root)[0].object.userData.walker).toBe(id);
    expect(meshes.every((m,i)=>m.getWorldScale(new T.Vector3()).distanceTo(original[i])<1e-6)).toBe(true);
  }
  const paw=meshes.at(-1)!;
  const start=paw.getWorldPosition(new T.Vector3());
  root.position.z+=.13;
  actor.update(.05,false,.6);
  expect(paw.getWorldPosition(new T.Vector3()).sub(root.position).distanceTo(start)).toBeGreaterThan(.01);
  const release=vi.spyOn(paw.geometry,'dispose');
  actor.dispose();
  expect(release).toHaveBeenCalledOnce();
});

it('inflates round shapes with a full centre and taper, with no view-driven artwork remapping',()=>{
  const data=new Uint8ClampedArray(101*101*4);
  for(let y=0;y<=100;y++) for(let x=0;x<=100;x++)
    if(Math.hypot(x-50,y-50)<45) data[4*(y*101+x)+3]=255;
  const g=bodyVolume({width:101,height:101,data} as ImageData,{width:101,height:101,top:0,left:0});
  const map=new T.Texture(),m=volumeMaterial(map);
  const mesh=new T.Mesh(g,m);
  expect(g.attributes.surface.array.every(Number.isFinite)).toBe(true);
  for(const x of [0,.15,.3,.4]) {
    const ray=new T.Raycaster(new T.Vector3(x,.5,2),new T.Vector3(0,0,-1));
    const z=ray.intersectObject(mesh)[0].point.z;
    expect(Math.abs(z-Math.sqrt(.45**2-x*x))).toBeLessThan(.045);
  }
  const shader={vertexShader:'#include <begin_vertex>',fragmentShader:'#include <map_fragment>'};
  m.onBeforeCompile(shader as T.WebGLProgramParametersWithUniforms,{} as T.WebGLRenderer);
  expect(shader.vertexShader).toContain('surface.a');
  expect(shader.vertexShader).not.toMatch(/cameraPosition|vMapUv\s*=/);
  g.dispose();m.dispose();map.dispose();
});

it('keeps the articulated fallback on a missing development model',async()=>{
  vi.stubEnv('NODE_ENV','development');
  const fetcher=vi.fn().mockResolvedValue({ok:false});
  vi.stubGlobal('fetch',fetcher);
  const actor=gardenActor('xiaoq');
  await Promise.resolve();
  expect(fetcher).toHaveBeenCalledOnce();
  actor.update(.04,false,1);
  expect(actor.root.children[0].children.length).toBeGreaterThan(1);
  actor.dispose();
});

it('keeps the frozen sample local and rejects unknown keys',async()=>{
  for(const [env,asset] of [['production','garden-xiaoq'],['development','constructor'],['development','../a']]) {
    vi.stubEnv('NODE_ENV',env);
    expect((await GET(new Request('http://localhost/'),{params:Promise.resolve({asset})})).status).toBe(404);
  }
});
