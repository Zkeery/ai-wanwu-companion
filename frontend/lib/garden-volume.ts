import * as T from 'three';

type Crop = {left:number;top:number;width:number;height:number};

// The original art belongs only to the front. The reverse has a separate
// colour field sampled from the rim, so no eyes or lettering are mirrored.
// Use the lighting direction in world space even as the character turns.
export function volumeMaterial(map:T.Texture) {
  const material=new T.MeshBasicMaterial({map,transparent:true,depthWrite:true});
  material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 surface; varying vec4 coat; varying vec3 localPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
        #include <begin_vertex>
        localPoint = position;
        #ifdef USE_SKINNING
          vec3 outward = normalize(mat3(modelMatrix) * objectNormal);
        #else
          vec3 outward = normalize(mat3(modelMatrix) * normal);
        #endif
        float key = max(dot(outward,normalize(vec3(-.52,.74,.42))),0.);
        vec3 viewOut = mat3(viewMatrix) * outward;
        float rim = pow(1. - clamp(viewOut.z,0.,1.),3.);
        vec3 pigment = surface.rgb * (.64 + .24 * outward.y + .53 * key);
        vec3 light = normalize(mat3(viewMatrix) * vec3(-.52,.74,.42));
        vec3 halfway = normalize(light + vec3(0.,0.,1.));
        float sheen = pow(max(dot(viewOut,halfway),0.),24.);
        // The portrait loses resolution at grazing angles on the mesh.
        // Use its rest normal, never the eye direction, to end the print.
        float printMask = surface.a * smoothstep(.12,.64,normal.z);
        coat = vec4(pigment + vec3(1.,.81,.52)*(.09*rim+.14*sheen),printMask);
      `);
    // Keep the fine grain attached to the material, independent of camera
    // movement.
    shader.fragmentShader=`
      varying vec4 coat;
      varying vec3 localPoint;
      float grain(vec2 p) {
        vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
        v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      float mottling(vec2 p) {
        vec2 i=floor(p), t=smoothstep(0.,1.,fract(p));
        return mix(mix(grain(i),grain(i+vec2(1,0)),t.x),
                   mix(grain(i+vec2(0,1)),grain(i+1.),t.x),t.y)-.5;
      }
    `+shader.fragmentShader.replace(
      '#include <map_fragment>',`
        vec4 art = texture2D(map, vMapUv);
        // Two projections avoid long drawn-out strokes at either flank.
        vec2 p=localPoint.xy, q=localPoint.zy;
        float fine=mottling(p*112.)+mottling(q*112.);
        float mid=mottling(p*43.)+mottling(q*43.);
        float variation=.12*mottling(p*19.)+.2*fine+.13*mid;
        vec3 finish=coat.rgb*(1.+variation)+vec3(.07*smoothstep(.45,.74,fine));
        diffuseColor.rgb *= mix(finish,art.rgb,coat.a*art.a);
      `);
  };
  return material;
}

// Average positions across the welded rim as well as the two faces. This
// rounds the profile instead of stretching a jagged pixel edge into a wall.
function roundRim(pos:Float32Array,indices:number[]) {
  const sums=new Float32Array(pos.length),weights=new Uint8Array(pos.length/3);
  for(const i of indices) weights[i]++;
  for(let pass=0;pass<6;pass++) {
    sums.fill(0);
    for(let k=0;k<indices.length;k++) {
      const i=3*indices[k],j=3*indices[k%3===2?k-2:k+1];
      sums[i]+=pos[j];sums[i+1]+=pos[j+1];sums[i+2]+=pos[j+2];
    }
    for(let i=0;i<weights.length;i++) if(weights[i]) {
      const weight=.62/weights[i];
      for(let j=i*3;j<i*3+3;j++) pos[j]=.38*pos[j]+weight*sums[j];
    }
  }
}

// Diffuse only perimeter pigments across the back. Local patches of colour
// (stems, hats, paws) survive, without copying facial features to the rear.
function soften(field:Float32Array,cols:number,rows:number,radius:number) {
  const span=radius*2+1;
  const tmp=new Float32Array(field.length);
  for(let pass=0;pass<3;pass++) {
    for(let y=0;y<rows;y++) for(let c=0;c<4;c++) {
      let sum=0;
      for(let x=-radius;x<cols;x++) {
        const k=(y*cols+x)*4+c;
        if(x+radius<cols) sum+=field[k+4*radius];
        if(x>radius) sum-=field[k-4*(radius+1)];
        if(x>=0) tmp[k]=sum/span;
      }
    }
    for(let x=0;x<cols;x++) for(let c=0;c<4;c++) {
      let sum=0;
      for(let y=-radius;y<rows;y++) {
        const k=(y*cols+x)*4+c;
        if(y+radius<rows) sum+=tmp[k+4*radius*cols];
        if(y>radius) sum-=tmp[k-4*(radius+1)*cols];
        if(y>=0) field[k]=sum/span;
      }
    }
  }
}

// Solve for squared half-thickness with a zero boundary at the silhouette.
// A disk has solution r² - x² - y², so it turns as a sphere. Holes and
// thin supports have their own boundaries rather than inheriting torso depth.
function inflate(distance:Float32Array,cols:number,dx:number,dy:number) {
  const field=new Float32Array(distance.length);
  const xx=dx*dx,yy=dy*dy,ax=yy/(2*(xx+yy)),ay=.5-ax,source=4*xx*ax;
  const end=distance.length-cols;
  for(let i=cols;i<end;i++) {
    const d=distance[i];
    field[i]=d*Math.max(d,.8-d);
  }
  // Warm start and bounded relaxation for the fixed 56 x 64 mask.
  for(let pass=0;pass<40;pass++) {
    for(let i=cols;i<end;i++) if(distance[i]) {
      const target=ax*(field[i-1]+field[i+1])+ay*(field[i-cols]+field[i+cols])+source;
      field[i]+=1.78*(target-field[i]);
    }
  }
  return field;
}

// Sample a padded grid, leaving a ring of empty cells around all four sides.
// Local +Z faces forward. Both skins converge at exactly the same contour.
export function bodyVolume(pixels:ImageData,crop:Crop,foot=0) {
  const {data,width}=pixels;
  const aspect=crop.width/crop.height;
  const nx=56,ny=64,cols=nx+3,rows=ny+3,n=cols*rows;
  const depth=new Float32Array(n);
  const border=new Float32Array(n*4);
  const mean=[0,0,0,0];
  const sample=new Int32Array(n);
  for(let y=1;y<rows-1;y++) for(let x=1;x<cols-1;x++) {
    const u=crop.left+Math.round((x-1)/nx*(crop.width-1));
    const v=crop.top+Math.round((y-1)/ny*(crop.height-1));
    const i=y*cols+x,p=(v*width+u)*4;
    if(data[p+3]<110) continue;
    sample[i]=p;
    depth[i]=Math.min(depth[i-1]+aspect/nx,depth[i-cols]+1/ny);
  }
  // Approximate distance to the outline, with diagonal passes to keep
  // limbs and narrow accessories separate from the rounded torso.
  const dx=aspect/nx,dy=1/ny,diagonal=Math.hypot(dx,dy);
  for(let i=n-cols-2;i>=cols+1;i--) if(depth[i]) {
    depth[i]=Math.min(depth[i],depth[i+1]+dx,depth[i+cols]+dy,
      depth[i+cols+1]+diagonal,depth[i+cols-1]+diagonal);
  }
  for(let i=cols+1;i<n-cols-1;i++) if(depth[i]) {
    depth[i]=Math.min(depth[i],depth[i-cols-1]+diagonal,depth[i-cols+1]+diagonal);
    if(depth[i]>.13) continue;
    for(let c=0;c<3;c++) {
      border[i*4+c]=data[sample[i]+c];
      mean[c]+=data[sample[i]+c];
    }
    mean[3]++;
    border[i*4+3]=1;
  }
  // Keep bands of local colour on narrow attachments and blend towards
  // the broader perimeter estimate only where the near samples run out.
  const local=border.slice();
  soften(local,cols,rows,2);
  soften(border,cols,rows,8);
  const squared=inflate(depth,cols,dx,dy);
  const pos=new Float32Array(n*6),uv=new Float32Array(n*4),surface=new Float32Array(n*8);
  const color=new T.Color();
  for(let y=0;y<rows;y++) {
    for(let x=0;x<cols;x++) {
      const i=y*cols+x,u=(x-1)/nx,v=1-(y-1)/ny;
      const d=depth[i];
      const k=4*i;
      const tone=border[k+3]>.001?border:mean;
      const offset=tone===mean?0:k;
      const scale=1/(255*Math.max(.001,tone[offset+3]));
      const weight=local[k+3];
      const near=.78*T.MathUtils.smoothstep(weight,0,.42);
      const a=scale*(1-near),b=near/(255*Math.max(.001,weight));
      color.setRGB(tone[offset]*a+local[k]*b,tone[offset+1]*a+local[k+1]*b,
        tone[offset+2]*a+local[k+2]*b,T.SRGBColorSpace);
      const z=Math.sqrt(Math.max(0,squared[i]))*.94;
      for(const j of [i,i+n]) {
        pos[3*j]=(u-.5)*aspect;pos[3*j+1]=v-foot;pos[3*j+2]=(j===i?z:-z);
        uv[2*j]=u;uv[2*j+1]=v;
        color.toArray(surface,4*j);
        surface[4*j+3]=j===i ? T.MathUtils.smoothstep(d,0,.065) : 0;
      }
    }
  }
  const indices:number[]=[];
  const rear=(i:number)=>depth[i]?i+n:i;
  function triangle(a:number,b:number,c:number) {
    if(!depth[a] && !depth[b] && !depth[c]) return;
    indices.push(a,b,c,rear(c),rear(b),rear(a));
  }
  for(let y=0;y<rows-1;y++) for(let x=0;x<cols-1;x++) {
    const i=y*cols+x;
    triangle(i,i+cols,i+1);
    triangle(i+1,i+cols,i+cols+1);
  }
  roundRim(pos,indices);
  const geo=new T.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  geo.setAttribute('surface',new T.BufferAttribute(surface,4));
  geo.computeVertexNormals();
  return geo;
}

// The sheet stays on the GPU. Read just one small alpha mask per new pose,
// reusing bounded geometry on subsequent cycles. Keep sheet registration so
// feet do not drift as the silhouette changes between frames.
export function volumeSequence(map:T.Texture,columns:number,rows:number,foot:number) {
  const image=map.image as HTMLImageElement;
  const w=image.naturalWidth/columns,h=image.naturalHeight/rows;
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(128*w/h));canvas.height=128;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx) return;
  const cache=new Map<number,T.BufferGeometry>();
  function frame(index:number) {
    const col=index%columns,row=Math.floor(index/columns);
    let geometry=cache.get(index);
    if(!geometry) {
      ctx!.clearRect(0,0,canvas.width,canvas.height);
      ctx!.drawImage(image,col*w,row*h,w,h,0,0,canvas.width,canvas.height);
      const pixels=ctx!.getImageData(0,0,canvas.width,canvas.height);
      geometry=bodyVolume(pixels,{left:0,top:0,width:pixels.width,height:pixels.height},foot);
      if(!geometry.index?.count) {geometry.dispose();return;}
      if(cache.size>=32) {
        const oldest=cache.keys().next().value!;
        cache.get(oldest)?.dispose();cache.delete(oldest);
      }
      cache.set(index,geometry);
    }
    map.repeat.set(1/columns,1/rows);
    map.offset.set(col/columns,1-(row+1)/rows);
    return geometry;
  }
  const first=frame(0);
  if(!first) return;
  const mesh=new T.Mesh(first,volumeMaterial(map));
  let last=0;
  return {mesh,show(index:number) {
    if(index===last) return;
    const geometry=frame(index);
    if(geometry) {mesh.geometry=geometry;last=index;}
  },dispose(){
    mesh.removeFromParent();
    for(const g of cache.values()) g.dispose();
    cache.clear();mesh.material.dispose();
  }};
}
