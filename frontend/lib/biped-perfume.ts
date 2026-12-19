import * as T from 'three';
import type { BipedDesign } from './biped-design';
import type { PortraitTools, proportions } from './biped-portrait';
import { sides, size, type skeleton } from './biped-motion';

// An opaque approximation of the internal bevel and tinted reservoir. Keeping
// both in the vessel's own coordinates lets every face respond to a turn,
// without a second render pass or a transparent sorting dependency.
function glassFinish(material:T.MeshStandardMaterial, width:number, depth:number) {
  material.customProgramCacheKey=()=>'perfume-glass';
  material.onBeforeCompile=shader=>{
    shader.uniforms.extents={value:new T.Vector3(width,.304,depth)};
    shader.vertexShader='varying vec3 vessel;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvessel=position;');
    shader.fragmentShader='varying vec3 vessel; uniform vec3 extents;\n'+
      shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 pos=vessel/extents;
      vec3 refl=reflect(-normalize(vViewPosition),normal);
      vec2 uv=vec2(abs(pos.z)>abs(pos.x)?pos.x:pos.z,pos.y);
      vec2 d=abs(uv-vec2(0.,.068))-vec2(.613,.567);
      float line=length(max(d,vec2(0)))+min(max(d.x,d.y),0.)-.172;
      float inside=1.-smoothstep(-.014,.012,line);
      float fres=pow(1.-abs(dot(normalize(vViewPosition),normal)),2.);
      float strip=1.-smoothstep(.02,.113,abs(uv.x+.38+.24*refl.x));
      vec3 blush=mix(diffuseColor.rgb,vec3(1.,.79,.62),.48-.4*uv.y);
      vec3 liquid=blush*(.76-.32*uv.y+.16*uv.x+.10*strip);
      liquid+=.24*(1.-smoothstep(.00,.095,abs(line+.028)))*(.73-.3*uv.y);
      vec3 refraction=mix(vec3(.082,.064,.106),vec3(1.,.96,.85),
           .5+.46*cos(18.*line+7.*refl.x+3.*uv.x));
      vec3 edge=mix(diffuseColor.rgb,refraction,.79);
      float bottom=1.-smoothstep(-.77,-.645,pos.y);
      edge=mix(edge,refraction*.93+vec3(.09,.09,.107),bottom);
      edge+=.41*(1.-smoothstep(0.,.055,abs(line-.016)));
      float bevel=1.-smoothstep(.011,.039,abs(line-.064));
      vec3 tint=mix(edge,liquid,inside)*(1.-.29*bevel);
      float glint=1.-smoothstep(.027,.137,abs(refl.x+.59));
      tint+=glint*(.34-.28*inside)+.12*strip;
      outgoingLight=mix(tint,clamp(outgoingLight,0.,1.),.13);
      outgoingLight=mix(outgoingLight,refraction,.51*fres);
      outgoingLight+=.48*smoothstep(.52,.87,refl.y)+.08*fres;
      outgoingLight*=1.-.43*smoothstep(.38,.88,fres);
      #include <opaque_fragment>
    `);
  };
  return material;
}

function polish(m:T.MeshStandardMaterial, strength:number){
  m.customProgramCacheKey=()=>'perfume-polish';
  m.onBeforeCompile=shader=>{
    shader.uniforms.strength={value:strength};
    shader.fragmentShader='uniform float strength;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 r=reflect(-normalize(vViewPosition),normal);
      float key=1.-smoothstep(.045,.21,abs(r.x+.52));
      float fill=1.-smoothstep(.008,.095,abs(r.x-.63));
      vec3 sky=mix(vec3(.54,.31,.32),vec3(.81,.91,1.),smoothstep(-.42,.39,r.y));
      float dark=1.-smoothstep(.084,.39,abs(r.x+.09+.21*r.y));
      vec3 light=sky*(.74-.68*dark)+.13*cos(r.x*13.);
      light+=key+.85*fill-.19*(1.-smoothstep(.01,.11,abs(r.y-.12)));
      vec3 shine=diffuseColor.rgb*light+vec3(.04+key*.33+fill*.28);
      outgoingLight=mix(min(outgoingLight,vec3(1.)),shine,strength);
      #include <opaque_fragment>
    `);
  };
  return m;
}

export function buildPerfume(spec:BipedDesign, rig:ReturnType<typeof skeleton>,
  style:ReturnType<typeof proportions>, tools:PortraitTools){
  const {head,chest,neck}=rig;
  const {finish,mount,box,oval,pipe,dial,white}=tools;
  const tint=(a:string,b:string|undefined,t:number)=>new T.Color(a).lerp(new T.Color(b??a),t);
  const silver=polish(finish(tint('#f4f7ff',spec.accent,.27).getHex(),.22),.91);
  const shadow=finish(0x583139,.6);
  const rose=tint('#ffc6ad',spec.art?.limb,.36);
  const pearl=polish(finish(rose.getHex(),.5),.57);
  const blush=finish(0xffb397,.59);
  const skin=tint('#ffe0c4',spec.art?.cheek,.19);
  const hand=finish(skin.getHex(),.7);
  const brown=finish(tint('#49201a',spec.art?.iris,.34).getHex(),.39);
  const ink=finish(0x351823,.48);
  function rim(parent:T.Object3D,y:number,r:number,t:number,mat:T.Material){
    mount(parent,new T.TorusGeometry(r,t,12,48),mat,0,y,0).rotation.x=Math.PI/2;
  }
  function lathe(parent:T.Object3D,mat:T.Material,outline:number[][]){
    const curve=new T.SplineCurve(outline.map(([y,r])=>new T.Vector2(r,y)));
    return mount(parent,new T.LatheGeometry(curve.getPoints(30),32),mat,0,0,0);
  }

  const w=style.radius, depth=w*.737;
  const base=tint(spec.body,spec.art?.core,.52);
  const glass=glassFinish(finish(base.getHex(),.32),w,depth);
  const shell=box(chest,glass,0,.136,0,w*2,.608,depth*2,.069);
  shell.name='glass-vessel';
  for(const s of sides){
    const collar=dial(chest,shadow,s*w,.264,0,.065,.037,'x');
    collar.name='shoulder-socket';
    dial(chest,silver,s*(w+.014),.264,0,.061,.047,'x');
  }
  dial(neck,silver,0,.12,0,.117,.13);
  rim(neck,.096,.116,.008,shadow);
  rim(neck,.142,.123,.012,silver);
  rim(neck,.179,.119,.008,shadow);
  head.position.y=.336;
  // The cap is set back so the cheeks break the silhouette in profile.
  oval(head,silver,0,.013,-.031,.199,.188,.174);
  lathe(head,silver,[[.091,.17],[.097,.179],[.169,.165],[.191,.153],[.204,.115],[.209,.002]]);
  rim(head,.098,.171,.007,shadow);
  for(const s of sides){
    dial(head,shadow,s*.177,.004,.006,.094,.035,'x');
    dial(head,silver,s*.204,.004,.006,.086,.043,'x');
    dial(head,shadow,s*.225,.004,.006,.065,.006,'x');
    oval(head,silver,s*.23,.004,.006,.019,.061,.061);
  }

  head.scale.setScalar(1+((spec.art?.head??81)-81)*.0019);
  const face=new T.SphereGeometry(1,64,48);
  const pos=face.getAttribute('position');
  const shades=new T.BufferAttribute(new Float32Array(pos.count*3),3);
  const cheek=new T.Color(0xff826f);
  const jaw=new T.Color(0xf6a184);
  const cheekFalloff=(x:number,y:number)=>Math.exp(-(((Math.abs(x)-.116)/.061)**2+((y+.057)/.042)**2));
  for(let i=0;i<pos.count;i++){
    const h=pos.getY(i), y=h*.166, x=pos.getX(i)*(.163-.022*h+.012*Math.exp(-((h+.35)**2)/.09));
    const glow=cheekFalloff(x,y);
    const z=.077+pos.getZ(i)*.137-.034*h+.018*glow;
    pos.setXYZ(i,x,y,z);
    const tone=skin.clone().lerp(jaw,.39*Math.max(0,-h)).lerp(cheek,glow*.81);
    shades.setXYZ(i,tone.r,tone.g,tone.b);
  }
  face.setAttribute('color',shades);face.computeVertexNormals();
  const porcelain=finish(0xffffff,.79);porcelain.vertexColors=true;
  porcelain.emissive.set(0x59322c).multiplyScalar(.59);
  mount(head,face,porcelain,0,0,0).name='cheeks';
  const eyes:T.Group[]=[];
  const spacing=.065+((spec.art?.eyes??92)-92)*.00025;
  const sclera=finish(0xfff6e7,.62), hazel=finish(0xb46a40);
  for(const s of sides){
    const eye=new T.Group();
    eye.name="blinking-eye";
    eye.position.set(spacing*s,.009,.199);
    eye.rotation.y=.306*s;
    eye.rotation.x=-.25;
    head.add(eye);eyes.push(eye);
    oval(eye,sclera,0,0,0,.038,.035,.012);
    const pupil=new T.Group();
    pupil.name='gaze';eye.add(pupil);
    oval(pupil,brown,-.002*s,.001,.009,.026,.032,.008);
    oval(pupil,hazel,-.002*s,-.015,.013,.019,.013,.005);
    oval(pupil,ink,-.002*s,.006,.016,.016,.023,.004);
    oval(pupil,white,-.011,.018,.02,.0075,.008,.002);
    oval(pupil,white,.008,.008,.021,.003,.003,.002);
    pipe(eye,ink,.0036,[[-.036*s,.006,.004],[-.022*s,.03,.007],[.006*s,.036,.007],[.027*s,.025,.006],[.039*s,.007,0]]);
    pipe(head,brown,.0058,[[s*.031,.064,.185],[s*.053,.076,.17],[s*.073,.076,.163],[s*.092,.067,.153]]).name='brow';
    for(const x of [.113,.104])oval(head,white,s*x,-.044,.203,.0035,.0029,.003);
  }
  oval(head,hand,0,-.023,.214,.019,.014,.015);
  for(const s of sides)oval(head,blush,.01*s,-.031,.226,.004,.002,.003);
  // The smile follows the muzzle, with raised corners and a visible lower lip.
  const smile=new T.Shape();
  smile.moveTo(-.047,0);smile.quadraticCurveTo(0,-.013,.047,0);
  smile.bezierCurveTo(.023,-.04,-.024,-.04,-.047,0);
  const smileGeo=new T.ShapeGeometry(smile,24);
  const lip=smileGeo.getAttribute('position');
  for(let i=0;i<lip.count;i++)lip.setZ(i,-2.1*lip.getX(i)**2+.24*lip.getY(i));
  mount(head,smileGeo,finish(0x772532),0,-.055,.222).name='speech-mouth';
  pipe(head,ink,.003,[[-.046,-.055,.218],[0,-.061,.222],[.046,-.055,.218]]).name='rest-smile';
  oval(head,finish(0xff9077),0,-.076,.218,.023,.006,.003).name='speech-lip';


  // Vary the cross-section along each bone. The joint caps stay inside
  // the ends of both segments when the elbow or knee bends.
  function taper(parent:T.Bone,length:number,r:number){
    lathe(parent,pearl,[[-length,r*.89],[-length*.91,r],[-length*.74,r*.79],
      [-length*.49,r*.66],[-length*.29,r*.74],[-length*.1,r],[0,r*.94]]);
  }
  for(const {side:s,shoulder,elbow,wrist,palm,hip,knee,ankle} of rig.limbs){
    taper(shoulder,size.upper,.035);
    taper(elbow,size.forearm,.031);
    oval(rig.root,pearl,s*size.stance,.036,0,.056,.04,.053);
    taper(hip,size.thigh,.047);
    taper(knee,size.shin,.043);
    for(const [node,r] of [[shoulder,.039],[elbow,.038],[wrist,.03],[hip,.055],[knee,.047]] as const){
      oval(node,pearl,0,0,0,r,r,r);
      if(node===elbow||node===knee)oval(node,silver,s*r*.86,0,0,r*.21,r*.48,r*.48);
    }
    oval(wrist,hand,0,-.026,0,.034,.044,.028);
    oval(palm,hand,0,0,0,.06,.063,.032);
    oval(palm,hand,s*.038,.003,.015,.028,.039,.022).rotation.z=-s*.39;
    oval(palm,hand,s*.068,-.012,.021,.019,.043,.019).rotation.z=s*1.18;
    for(const [i,len] of [.039,.05,.056,.048].entries()){
      const dx=(i-1.5)*s;
      const digit=oval(palm,hand,dx*.035,-.032-len,.004,.0158,len,.016);
      digit.rotation.set(-.14,0,dx*.22);
    }
    oval(ankle,pearl,0,-.005,0,.043,.037,.044);
    oval(ankle,hand,0,-.044,.003,.056,.061,.065);
    oval(ankle,hand,0,-.057,.053,.063,.041,.086).rotation.x=.215;
    oval(ankle,hand,0,-.073,.088,.074,.032,.054);
    for(let i=0;i<5;i++){
      const r=.019-i*.0017;
      oval(ankle,hand,s*(-.052+i*.029),r-size.ankle,.142-i*.006,r,r,r*1.54);
    }
  }
  return (time:number)=>{
    const blink=Math.max(0,1-Math.abs(time%3.63-2.52)/.095);
    for(const eye of eyes)eye.scale.y=1-.96*blink*blink*(3-2*blink);
  };
}
