import * as T from 'three';
import { isolateFigure, type Silhouette } from './garden-silhouette';
import { bodyVolume, volumeMaterial } from './garden-volume';

const {smoothstep,clamp}=T.MathUtils;

// Both halves share the same joint weights along the outline.
export function bindGait(shape:Silhouette,pixels:ImageData,map:T.Texture) {
  const aspect=shape.width/shape.height;
  const geometry=bodyVolume(pixels,shape);
  map.colorSpace=T.SRGBColorSpace;
  map.offset.set(shape.left/pixels.width,1-(shape.top+shape.height)/pixels.height);
  map.repeat.set(shape.width/pixels.width,shape.height/pixels.height);
  const material=volumeMaterial(map);
  const mesh=new T.SkinnedMesh(geometry,material);
  const torso=new T.Bone();
  mesh.add(torso);
  function joint(x:number,y:number) {
    const bone=new T.Bone();
    bone.position.set((x-.5)*aspect,y,0);
    torso.add(bone);
    return bone;
  }
  const crest=joint(.5,.74);
  const sides=[joint(.26,.54),joint(.74,.54)];
  const legs=shape.supports.map(x=>joint(x,.26));
  const bones=[torso,crest,...sides,...legs];
  const indices=[],weights=[];
  const uv=geometry.attributes.uv;
  for(let i=0;i<uv.count;i++) {
    const u=uv.getX(i),v=uv.getY(i);
    const foot=shape.supports.reduce((best,x,k,all)=>Math.abs(x-u)<Math.abs(all[best]-u)?k:best,0);
    // Taper influence before the boundary with the next support to avoid
    // pulling connected pixels in opposite directions on broad shapes.
    const support=shape.supports[foot];
    const adjacent=shape.supports[foot+(u<support?-1:1)];
    const taper=adjacent===undefined?1:1-smoothstep(Math.abs((u-support)/(adjacent-support)),.32,.5);
    const leg=legs.length?(1-smoothstep(v,.065,.3))*taper:0;
    const tip=smoothstep(v,.77,.98);
    const side=smoothstep(Math.abs(u-.5),.24,.47)*smoothstep(v,.2,.38)*(1-smoothstep(v,.55,.74));
    const arm=side*(1-leg);
    indices.push(0,1,u<.5?2:3,legs.length?4+foot:0);
    weights.push(1-leg-tip-arm,tip,arm,leg);
  }
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  mesh.bind(new T.Skeleton(bones));
  mesh.boundingSphere=new T.Sphere(new T.Vector3(0,.5,0),Math.hypot(1,aspect)*.5+.35);
  const height=1.06/Math.max(1,aspect);
  mesh.scale.setScalar(height);
  const {gait}=shape;
  const stride=clamp(.68+.27*aspect,.78,1.2);
  function pose(distance:number,moving:boolean) {
    // Phase is measured in metres travelled, so pauses and a blocked path
    // cannot cause marching in place. Alternate lift and plant with the hips.
    const phase=distance*2*Math.PI/stride;
    const swing=moving?Math.sin(phase):0;
    const lift=moving?Math.cos(phase):0;
    const roll=gait==='rock' ? .105 : gait==='glide' ? .025 : .034;
    torso.rotation.set(.026*lift,.135*swing,roll*swing);
    torso.position.x=gait==='rock' ? .032*swing : 0;
    torso.position.y=gait==='glide' ? .06+.045*lift :
      gait==='rock' ? .036*Math.abs(swing)*aspect : .018*swing*swing;
    crest.rotation.z=-.065*lift;
    for(let i=0;i<sides.length;i++) {
      const sign=i===0?1:-1;
      sides[i].rotation.set(-sign*.23*swing,sign*.11*lift,-sign*.09*lift);
    }
    for(let i=0;i<legs.length;i++) {
      const sign=i%2===0?1:-1;
      const up=Math.max(0,lift*sign);
      const leg=legs[i];
      leg.rotation.x=sign*.48*swing;
      leg.rotation.z=sign*.23*swing;
      // Compensate the stance foot for body roll and foreshortening.
      leg.position.y=.26*Math.cos(leg.rotation.x)*Math.cos(leg.rotation.z)
        -torso.position.y-leg.position.x*torso.rotation.z+.092*up;
    }
  }
  return {mesh,height,pose,dispose(){
    mesh.skeleton.dispose();geometry.dispose();material.dispose();map.dispose();
  }};
}

export function autoWalk(image:HTMLImageElement) {
  const longest=Math.max(image.naturalWidth,image.naturalHeight);
  if(!longest) return;
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,320/longest);
  canvas.width=Math.round(image.naturalWidth*scale);
  canvas.height=Math.round(image.naturalHeight*scale);
  const ctx=canvas.getContext('2d');
  if(!ctx || !canvas.width || !canvas.height) return;
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  const shape=isolateFigure(pixels);
  if(!shape) return;
  ctx.putImageData(pixels,0,0);
  return bindGait(shape,pixels,new T.CanvasTexture(canvas));
}
