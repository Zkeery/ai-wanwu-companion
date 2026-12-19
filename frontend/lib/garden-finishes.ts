import * as T from 'three';
import { projectLight, type daylight } from './garden-daylight';
import { furniture } from './garden-floor';

// World-space finishes stay fixed when the viewer moves. Window light and
// furniture occlusion use the same metre scale as the walkable floor plan.
const vertexShader = `
varying vec3 p, n, tint;
varying vec2 st;
void main() {
  mat4 m=modelMatrix*instanceMatrix;
  mat3 b=mat3(m);
  n=normalize(b*(normal/vec3(dot(b[0],b[0]),dot(b[1],b[1]),dot(b[2],b[2]))));
  p=(m*vec4(position,1.)).xyz;
  tint=instanceColor;
  st=uv;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const fragmentShader = `
uniform sampler2D timber, garden, facade, atlas, overhead, angled;
uniform float available;
${projectLight}
uniform float reading,openBook;
uniform vec3 centres[COUNT], sizes[COUNT];
varying vec3 p,n,tint;
varying vec2 st;

float grain(vec2 q){
  vec3 a=fract(vec3(q.xyx)*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float band(float x, float width){return 1.-smoothstep(width,width+.055,abs(x));}
// Mirror tiling avoids sampling the neighbouring swatch at the seams.
vec2 tile(vec2 q){return 1.-abs(mod(q,2.)-1.);}
vec3 swatch(float col, float row, vec2 uv){
  vec2 local=.019+.962*clamp(uv,0.,1.);
  return texture2D(atlas,(vec2(col,2.-row)+local)/3.,-.35).rgb;
}
float visibility(sampler2D tex, vec2 coord, float y, float radius){
  float sum=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    vec2 at=coord+vec2(float(i),float(j))*radius/vec2(14.,13.6);
    float h=texture2D(tex,at).r*4.;
    sum+=smoothstep(.012,.06,h-y);
  }
  return 1.-sum/9.;
}
vec3 relief(vec3 normal,float height){
  vec3 dx=dFdx(p),dy=dFdy(p);
  vec3 tangent=cross(dy,normal),bitangent=cross(normal,dx);
  float det=dot(dx,tangent);
  vec3 gradient=tangent*dFdx(height)+bitangent*dFdy(height);
  return normalize(max(1e-9,abs(det))*normal-sign(det)*gradient);
}
vec3 finish() {
  vec3 normal=normalize(n);
  vec3 eye=normalize(cameraPosition-p);
  float side=sign(p.x-1.);
  float row=p.z< -10.7?-13.2:-8.2;
  float dz=p.z-row;
  float depth=6.6-abs(p.x);
  vec3 axis=abs(normal);
  vec2 q=axis.y>.65?p.xz:(axis.x>axis.z?p.zy:p.xy);
  vec3 color=tint;
  float shine=.052;
  float fine=grain(floor(q*815.))-.5;
  float speck=grain(floor(q*154.))-.5;
  #if FINISH==1
    // Long grain on cabinet rails and continuous boards underfoot.
    vec3 floorWood=texture2D(timber,p.xz*vec2(.33,.21)).rgb;
    if(p.y<.046 && axis.y>.95){
      color*=clamp(floorWood*vec3(2.24,3.7,5.0),.12,1.84);
    }else{
      vec2 along=axis.y>.65?p.zx:vec2(q.x,q.y);
      if(axis.x>.62 && p.x>2. && p.y<1.) along=along.yx;
      vec3 wood=swatch(0.,0.,tile(along*vec2(.61,.94)+.23));
      color*=mix(vec3(1.),wood*vec3(1.58,3.15,5.08)+vec3(.19,.212,.237),available);
      normal=relief(normal,wood.g*.0036*available);
    }
    shine=p.y<.046?.046:.104;
  #elif FINISH==2
    vec3 fibers=swatch(1.,0.,tile(q*1.83));
    color*=mix(vec3(.92),.35+fibers*vec3(.94,1.22,1.69),available);
    normal=relief(normal,fibers.g*.0015*available);
    color+=.038*pow(1.-max(0.,dot(normal,eye)),3.);
  #elif FINISH==3
    color*=.96+.07*speck+.046*fine;
    shine=.45;
  #elif FINISH==4
    vec3 r=reflect(-eye,normal);
    vec3 reflected=texture2D(garden,clamp(vec2(.6+.3*r.z,.62+.32*r.y),.02,.98),2.).rgb;
    color*=.28+reflected*1.8+.51*abs(r.y)+.195*sin(18.*r.y);
    shine=1.25;
  #elif FINISH==10
    vec3 fabric=swatch(1.,1.,st);
    color*=mix(vec3(.95),fabric*vec3(1.18,1.38,1.68)+.095,available);
    normal=relief(normal,fabric.g*.0075*available);
  #elif FINISH==11
    vec3 printed=swatch(0.,2.,tile(q*1.62));
    color=mix(color,printed*1.31,available);
    normal=relief(normal,printed.g*.0011*available);
  #elif FINISH==12
    vec3 stone=swatch(2.,1.,tile(q*.66));
    color*=mix(vec3(1.),.2+stone*vec3(.92,1.17,1.51),available);
    normal=relief(normal,stone.g*.0017*available);
    shine=.22;
  #elif FINISH==13
    vec3 glaze=swatch(1.,2.,tile(q*vec2(.81,.73)));
    color*=mix(vec3(1.),.14+glaze*vec3(1.34,1.56,2.32),available);
    normal=relief(normal,glaze.g*.003*available);
    shine=.5;
  #elif FINISH==14
    vec2 shelf=st;
    if(p.x> -4.) shelf.x=1.-st.x;
    if(p.y>1.25) shelf.x=.15+.817*shelf.x;
    color=mix(color,swatch(2.,0.,shelf)*1.11,available);
    shine=.016;
  #elif FINISH==15
    color=mix(color,swatch(2.,2.,st)*1.12,available);
  #elif FINISH==16
    // Painted plate on one page, archival cream paper on the other.
    float gutter=smoothstep(0.,.055,abs(st.x-.5));
    vec2 plate=(st-vec2(.573,.228))/vec2(.354,.565);
    if(min(plate.x,plate.y)>0. && max(plate.x,plate.y)<1.)
      color=mix(color,swatch(2.,2.,plate),available);
    color*=(.58+.42*gutter)*(.976+fine*.057);
    shine=.012;
  #elif FINISH==5
    // Existing desk view, projected only through the wooden casement.
    vec2 outdoor=vec2(.38+.455*st.x,.454+.54*st.y);
    if(p.x>0.) outdoor=vec2(.56+.291*st.x,.512+.455*st.y);
    if(p.z< -11.) outdoor=vec2(.377+.346*st.x,.574+.409*st.y);
    outdoor.x+=.028*eye.z;
    vec3 view=texture2D(garden,outdoor,-.45).rgb;
    return view*1.27+vec3(.045,.037,.021);
  #elif FINISH==6
    vec3 carpet=swatch(0.,1.,st);
    if(p.z< -11.) carpet=mix(vec3(.328,.273,.206),vec3(dot(carpet,vec3(.21,.69,.1))),.58);
    color=mix(color,carpet*1.14,available);
    shine=.005;
    normal=relief(normal,color.g*.0015);
  #elif FINISH==7
    return texture2D(facade,vec2((p.x< -4.7?.635:.13)+.246*st.x,.435+.525*st.y)).rgb*.74;
  #elif FINISH==8
    vec3 r=reflect(-eye,normal);
    vec3 reflection=texture2D(garden,clamp(vec2(.63+.28*r.z,.54+.44*r.y),.01,.99),4.).rgb;
    return reflection*.69+vec3(.096,.113,.113);
  #elif FINISH==9
    float pleat=sin(p.z*68.+.45*sin(p.y*3.));
    vec3 weave=swatch(1.,0.,tile(p.zy*1.9));
    float dapple=texture2D(garden,.60+.103*vec2(p.z-row,p.y),2.).g;
    return color*(.41+.194*pleat+.03*speck+.19*weave.r+.063*sin(p.z*37.)+.395*dapple)+.039;
  #else
    color*=.98+.072*fine+.046*speck;
  #endif
  // Soft corners and contact at the base of furniture. Ignore the inside of
  // each object's own volume so the seat and cupboard fronts don't go black.
  float edge=min(depth,min(2.5-abs(dz),min(p.y,3.32-p.y)));
  float ambient=.62+.38*smoothstep(.0,.82,max(.0,edge));
  if(axis.y>.9) ambient=.64+.36*smoothstep(.0,1.,min(depth,2.5-abs(dz)));
  if(axis.x>.93 || axis.z>.93){
    ambient*=.52+.48*smoothstep(.06,1.22,p.y);
    ambient*=.7+.3*smoothstep(.0,.68,3.36-p.y);
    if(axis.z>.93) ambient*=.53+.47*smoothstep(.03,1.5,depth);
  }
  float contact=1.;
  vec3 sun=normalize(vec3(side*1.45,1.,.46));
  for(int i=0;i<COUNT;i++) {
    vec3 d=p-centres[i];
    vec3 delta=abs(d)-sizes[i];
    float dist=length(max(delta,vec3(0.)));
    float outside=step(.002,max(delta.x,max(delta.y,delta.z)));
    float weight=clamp(dot(normal,normalize(-d+.0001))+.38,0.,1.);
    contact=min(contact,1.-outside*weight*.9*exp(-dist*4.));
  }
  vec3 samplePoint=p+normal*.019;
  float sunBlock=visibility(angled,projectLight(samplePoint,1.),p.y,.024);
  float nearShadow=visibility(overhead,projectLight(samplePoint,0.),p.y,.048);
  contact*=mix(1.,mix(.5,1.,nearShadow),smoothstep(.0,.7,normal.y));
  float paneX=dz+depth*.317;
  float paneY=p.y+depth/1.45;
  float panes=band(paneX,1.36)*band(paneY-2.05,.82);
  panes*=(1.-band(abs(paneX)-.49,.018))*(1.-band(paneY-2.32,.018));
  float leaves=texture2D(garden,vec2(.63+paneX*.123,.84+(paneY-2.)*.144),1.2).g;
  float sunlight=panes*(.28+2.2*smoothstep(.03,.58,leaves))*sunBlock;
  if(p.y<.11) {
    float groundShadow=1.;
    for(int i=0;i<COUNT;i++){
      vec2 outside=max(abs(p.xz-centres[i].xz)-sizes[i].xz,0.);
      groundShadow=min(groundShadow,.19+.81*smoothstep(0.,.43,length(outside)));
    }
    contact=min(contact,groundShadow);
    if(p.x<0. && row> -11.) {
      vec2 leg=abs(abs(p.xz-vec2(-4.19,-8.2))-vec2(.36,.61));
      contact*=.15+.85*smoothstep(.03,.149,length(leg));
    }
  }
  if(p.x<0. && row> -11. && p.y>.56 && p.y<.58){
    float bookWidth=openBook>.5?.412:.21;
    vec2 edgeDist=max(abs(p.xz-vec2(-4.106,-8.13))-vec2(.265,bookWidth),0.);
    contact*=.68+.32*smoothstep(.0,.066,length(edgeDist));
    contact*=.34+.66*smoothstep(.03,.142,length(p.xz-vec2(-4.19,-7.585)));
    contact*=.27+.73*smoothstep(.04,.123,length(p.xz-vec2(-4.39,-8.69)));
  }
  vec3 lightDir=normalize(vec3(side*max(depth,.65),2.38-p.y,-dz+.44));
  float diffuse=max(0.,dot(normal,lightDir));
  float skylight=(.21+.4*diffuse)*(.86+max(normal.y,0.)*.35);
  float ceilingGlow=.31/(1.+.44*dot(p-vec3(side<0.?-3.5:4.,2.55,row),p-vec3(side<0.?-3.5:4.,2.55,row)));
  vec3 indirect=vec3(.134,.119,.109)+skylight*vec3(.96,.99,1.)+ceilingGlow*vec3(1.,.78,.51);
  if(row< -11. && side>0.) indirect*=1.25;
  if(row< -11. && p.x<0. && p.y<.12 && p.x< -4.) sunlight=0.;
  // Warm side light from the garden wall.
  float windowBeam=band(p.x+4.63-(p.z+8.2)*.37,1.5)*band(p.y-(p.z+8.2)*.42-1.06,.93);
  if(row> -11. && p.x<0.) {
    float pattern=texture2D(garden,vec2(.58+.072*(p.x+4.63),.71+.061*(p.z+p.y+8.2)),2.).g;
    sunlight+=windowBeam*(.17+.83*sunBlock)*(.22+1.18*smoothstep(.055,.48,pattern));
  }
  vec3 lampPos=row< -11.?vec3(-5.9,1.38,-14.83):vec3(-5.83,1.78,-6.47);
  vec3 lamp=lampPos-p;
  float warm=(row< -11.?1.:reading)*(.24+max(0.,dot(normal,normalize(lamp))))/(.28+dot(lamp,lamp)*1.85);
  if(p.x>1. && row> -11.) {
    // Counter pools under both pendants and a recessed light under the cupboards.
    vec3 pool=p-vec3(4.91,2.25,-8.25);
    pool.z=abs(pool.z)-.58;
    warm+=.67*exp(-2.8*dot(pool.xz,pool.xz))*max(.0,normal.y+.37);
    warm+=.89*smoothstep(5.6,6.31,p.x)*smoothstep(1.,1.44,abs(dz))*exp(-5.*abs(p.y-1.25));
  }
  if(p.x>4. && row< -11.) {
    vec3 pool=vec3(p.x-6.375,p.y-2.1,abs(p.z+12.82)-.8);
    warm+=.31/(.175+2.7*dot(pool,pool));
  }
  vec3 direct=vec3(1.,.75,.435)*sunlight*(.09+max(0.,dot(normal,sun)))*1.53;
  vec3 reflectedRay=reflect(-eye,normal);
  float glint=(1.-smoothstep(.18,1.74,abs(reflectedRay.z*depth+dz)))*
    (1.-smoothstep(.09,1.4,abs(p.y+depth*reflectedRay.y-2.)));
  glint*=max(0.,reflectedRay.x*side)*sunBlock;
  float spec=pow(max(0.,dot(normal,normalize(eye+lightDir))),38.)+.62*glint;
  vec3 lit=color*(indirect*ambient*contact+direct*sqrt(contact)+vec3(1.,.56,.25)*warm)
    +shine*spec*contact*vec3(.95,.87,.71);
  // Compress the brightest highlights, leaving the wood grain visible in sun.
  return lit/(1.+max(lit-.5,vec3(0.))*.73);
}
void main(){
  gl_FragColor=vec4(finish(),1.);
  #include <colorspace_fragment>
}`;

export function finishes(timber:T.Texture,garden:T.Texture,facade:T.Texture,atlas:T.Texture,light:ReturnType<typeof daylight>){
  const heights:Record<keyof typeof furniture,number>={
    sofa:1.06,table:.54,lamp:.04,shelf:2.4,counter:.96,island:1,bed:.7,bedside:.72,wardrobe:2.5,
    vanity:.97,bath:.73,toilet:.69,
  };
  const centres:T.Vector3[]=[],sizes:T.Vector3[]=[];
  for(const id of Object.keys(furniture) as (keyof typeof furniture)[]) {
    const [x,z,w,d]=furniture[id],h=heights[id];
    centres.push(new T.Vector3(x,h/2,z));
    sizes.push(new T.Vector3(w/2,h/2,d/2));
  }
  const reading={value:0},openBook={value:0};
  const make=(kind:number)=>new T.ShaderMaterial({
    vertexShader,fragmentShader,defines:{FINISH:kind,COUNT:centres.length},
    uniforms:{...light.maps,atlas:{value:atlas},available:{value:atlas.image?1:0},timber:{value:timber},garden:{value:garden},facade:{value:facade},
      reading,openBook,centres:{value:centres},sizes:{value:sizes}},
  });
  return {paint:make(0),grain:make(1),cloth:make(2),ceramic:make(3),metal:make(4),glass:make(5),
    carpet:make(6),picture:make(7),mirror:make(8),linen:make(9),cotton:make(10),botanical:make(11),stone:make(12),
    tile:make(13),books:make(14),landscape:make(15),paper:make(16),openBook,reading};
}
