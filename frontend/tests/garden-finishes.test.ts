import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { daylight } from '@/lib/garden-daylight';
import { gardenTextures } from '@/lib/garden-scenery';
import { housewares } from '@/lib/garden-objects';
import { interior } from '@/lib/garden-interior';

function renderer(){
  return {
    getRenderTarget:()=>null, setRenderTarget:vi.fn(), getClearColor:()=>new T.Color('white'),
    getClearAlpha:()=>1,setClearColor:vi.fn(), render:vi.fn(),
  };
}

it('restores the render target and original materials even if shadow rendering is interrupted',()=>{
  const light=daylight(),gl=renderer();
  gl.render.mockImplementationOnce(()=>{throw new Error('interrupted');});
  expect(()=>light.bake(gl as unknown as T.WebGLRenderer)).toThrow('interrupted');
  expect(gl.setRenderTarget).toHaveBeenLastCalledWith(null);
  expect(light.casters.overrideMaterial).toBeNull();
  expect(gl.setClearColor).toHaveBeenLastCalledWith(new T.Color('white'),1);
  const release=vi.spyOn(T.WebGLRenderTarget.prototype,'dispose');
  try {
    light.dispose();
    expect(release).toHaveBeenCalledTimes(2);
  } finally {release.mockRestore();}
});

it.each([true,false])('keeps reading and lighting independent with atlas availability %s',async(available)=>{
  const loader=vi.spyOn(T.TextureLoader.prototype,'loadAsync').mockImplementation(async url=>{
    if(!available && url.endsWith('interior-atlas.png')) throw new Error('missing optional texture');
    return new T.Texture(document.createElement('img'));
  });
  try{
    const assets=await gardenTextures();
    const scene=new T.Scene(),gl=renderer();
    const room=interior(scene,assets,()=>new T.Mesh());
    const uniforms=new Set<T.ShaderMaterial['uniforms']>();
    scene.traverse(item=>{
      if(item instanceof T.InstancedMesh && item.material instanceof T.ShaderMaterial)
        uniforms.add(item.material.uniforms);
    });
    expect(uniforms.size).toBeGreaterThan(5);
    for(const [mine,shared] of [[false,false],[true,false],[false,true],[true,true]]) {
      room.update(gl as unknown as T.WebGLRenderer,{lounge:{mine,shared}});
      for(const u of uniforms){
        expect(u.available.value).toBe(Number(available));
        expect(u.reading.value).toBe(Number(shared));
        expect(u.openBook.value).toBe(Number(mine));
      }
    }
    expect(gl.render).toHaveBeenCalledTimes(8);
    room.dispose();
  }finally{loader.mockRestore();}
});

it('has finite UVs and normals on all curved props, including the spine of the spread',()=>{
  for(const geometry of Object.values(housewares())){
    for(const key of ['position','normal','uv'])
      expect(geometry.getAttribute(key).array.every(Number.isFinite)).toBe(true);
    geometry.dispose();
  }
});
