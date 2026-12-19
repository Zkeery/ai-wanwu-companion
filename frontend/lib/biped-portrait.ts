import { buildPerfume } from './biped-perfume';
import * as T from 'three';
import type { BipedDesign } from './biped-design';
import { sides, size, type skeleton } from './biped-motion';

type Mount = (node:T.Object3D,m:T.Material,x:number,y:number,z:number,...dims:number[])=>T.Mesh;
export type PortraitTools = {
  finish:(color:number,roughness?:number,metalness?:number)=>T.MeshStandardMaterial;
  mount:(node:T.Object3D,g:T.BufferGeometry,m:T.Material,x:number,y:number,z:number)=>T.Mesh;
  box:Mount; oval:Mount;
  dial:(node:T.Object3D,m:T.Material,x:number,y:number,z:number,r:number,h:number,axis?:string)=>T.Mesh;
  pipe:(node:T.Object3D,m:T.Material,r:number,points:number[][])=>T.Mesh;
  green:T.MeshStandardMaterial;orange:T.MeshStandardMaterial;white:T.Material;
};

export function proportions(spec:BipedDesign){
  const glass=spec.form==='bottle' && spec.material==='gloss';
  const soft=['fruit','ears','plant','flower'].includes(spec.form)||spec.material==='soft';
  const width=1+((spec.art?.width??100)-100)*.005;
  const radius=(glass?.248:soft?.256:.237)*width;
  const compact=soft || spec.shape==='flat';
  return {perfume:glass && spec.shape==='box',glass,soft,radius,reach:radius+(glass?.032:.048),
    relax:glass?.265:soft?.18:.13,openness:glass?.16:soft?.15:.135,swing:glass?.41:compact?.36:.456,carry:glass?.63:soft?1.06:.82};
}

// Small moving highlights from the surface normal and eye direction.
// No environment file or expensive screen-space transmission pass is needed.
function enamel(m:T.MeshStandardMaterial, kind:'silver'|'crystal'|'rose'){
  m.customProgramCacheKey=()=>kind;
  m.onBeforeCompile=shader=>{
    if(kind==='crystal'){
      shader.vertexShader='varying vec3 surfacePoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nsurfacePoint = position;');
      shader.fragmentShader='varying vec3 surfacePoint;\n'+shader.fragmentShader;
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray = reflect(-normalize(vViewPosition),normal);
      float edge = pow(1.0-clamp(dot(normal,normalize(vViewPosition)),0.0,1.0),2.6);
      float windowLight = (1.0-smoothstep(0.06,0.18,abs(ray.x+0.61)))
                        + (1.0-smoothstep(0.02,0.09,abs(ray.x-0.55)));
      vec3 skyTint = mix(vec3(0.39,0.20,0.23),vec3(0.92,0.95,1.0),smoothstep(-0.23,0.62,ray.y));
      ${kind==='crystal'?`
        float y=surfacePoint.y;
        float u=surfacePoint.x+0.032*ray.x;
        float shade=0.54+0.21*cos(u*10.0-1.4)+0.17*cos(y*12.0+1.0);
        float base=smoothstep(-0.237,-0.144,y);
        vec3 glow=mix(vec3(1.,.84,.66),diffuseColor.rgb,base);
        vec3 enamelColor=glow*shade + vec3(.082,.045,.078);
        float streak=1.0-smoothstep(0.0,0.043,abs(u+0.141));
        float border=smoothstep(.206,.27,max(abs(surfacePoint.x),abs(y)));
        float sparkle=.4*windowLight*(.12+.88*border)+.46*streak*smoothstep(-.09,.12,y);
        outgoingLight = mix(enamelColor,min(outgoingLight,vec3(1.)),.12);
        outgoingLight += vec3(.23,.19,.14)*(1.-base)+sparkle;
        outgoingLight = mix(outgoingLight,skyTint,.63*edge)+.25*edge;
      `:`
        float stripes=0.18+0.75*smoothstep(-0.58,0.2,cos(10.0*ray.x+ray.y*2.0));
        float horizon=0.24+0.76*smoothstep(0.0,0.25,abs(ray.y+0.22));
        outgoingLight = 0.32*min(outgoingLight,vec3(1.)) + diffuseColor.rgb*skyTint*(0.25+stripes*horizon)
          + vec3(windowLight*0.85+edge*0.18);
      `}
      #include <opaque_fragment>
    `);
  };
  return m;
}

export function buildPortrait(spec:BipedDesign,rig:ReturnType<typeof skeleton>,
  style:ReturnType<typeof proportions>,tools:PortraitTools){
  if(style.perfume)return buildPerfume(spec,rig,style,tools);
  const {finish,oval,box,dial,pipe,mount,green,orange,white}=tools;
  const {head,neck,chest,root}=rig;
  const {art,form,variant}=spec;
  const {glass,soft,radius}=style;
  const mix=(hex:string,tone:string|undefined,f:number)=>new T.Color(hex).lerp(new T.Color(tone??hex),f);
  const paint=(c:T.Color,r=.55)=>finish(c.getHex(),r);
  const core=mix(spec.body,art?.core,.55);
  const body=paint(core,soft?.84:.46);
  const detail=paint(mix(spec.accent,art?.crown,.22));
  const flesh=glass?mix('#ffd0b2',art?.cheek,.31):mix(soft?'#ffdfb1':'#ffe0cb',art?.cheek??spec.body,art?.cheek?.52:.17);
  const skin=paint(flesh,.6);
  const paw=glass ? skin : paint(mix('#ffe0c1',art?.limb,.36));
  const iris=finish(0x512c26,.18),lash=finish(0x301c23,.72),blush=finish(0xf58e84);
  const mouth=finish(0x762e39),lip=finish(0xff9784);
  const rose=glass ? enamel(paint(mix('#ffc7bd',art?.limb,.28),.22),'rose') : body;
  const w=radius;
  function rim(node:T.Object3D,m:T.Material,y:number,r:number,t:number){
    mount(node,new T.TorusGeometry(r,t,10,48),m,0,y,0).rotation.x=Math.PI/2;
  }
  function taper(node:T.Object3D,m:T.Material,length:number,a:number,b:number){
    const points=[[a*.12,a*.8],[a*.86,a*.4],[a,0],[a*.94,-length*.23],[b*.96,-length*.72],
      [b,-length],[b*.8,-length-b*.46],[b*.12,-length-b*.9]].reverse();
    const curve=new T.SplineCurve(points.map(p=>new T.Vector2(...p)));
    mount(node,new T.LatheGeometry(curve.getPoints(16),20),m,0,0,0);
  }

  const mask=new T.Group();
  head.add(mask);
  const round=['plant','fruit','flower','ears'].includes(form)||spec.shape==='round';
  if(glass){
    const silver=enamel(paint(mix('#f6f6ff',spec.accent,.29),.14),'silver');
    const edge=enamel(finish(0xfff4ed,.18),'silver');
    const crystal=enamel(paint(core,.2),'crystal');

    const curved=spec.shape==='round';
    const depth=curved?.241:.186;
    // A single bevelled vessel forms the body, from the hips to the collar.
    const shell=box(chest,crystal,0,.139,0,w*2,.581,depth*2,curved?.233:.068);
    shell.name='glass-vessel';
    for(const s of sides){
      if(!curved){
        box(chest,edge,s*(w-.018),.14,0,.04,.505,depth*1.47,.02);
        oval(chest,white,s*(w-.06),.148,depth-.001,.006,.203,.006);
      }
    }
    box(chest,edge,0,-.118,0,w*1.86,.055,depth*1.84,.027);
    box(chest,edge,0,.402,0,w*1.83,.047,depth*1.77,.023);
    for(const s of sides)dial(chest,silver,s*w,.246,0,.064,.052,'x');
    dial(neck,silver,0,.109,0,.096,.143);
    for(const y of [.069,.131,.165])rim(neck,silver,y,.116,.016);
    // Small head set inside a polished stopper, with independent side caps.
    head.position.y=.327;
    head.scale.setScalar(1.08);
    oval(head,silver,0,.018,-.024,.198,.205,.184);
    dial(head,silver,0,.16,-.014,.17,.098);
    oval(head,silver,0,.205,-.014,.169,.024,.17);
    rim(head,silver,.117,.17,.012);
    for(const s of sides){
      dial(head,lash,s*.174,.006,.008,.098,.044,'x');
      dial(head,silver,s*.199,.006,.008,.091,.036,'x');
      oval(head,silver,s*.218,.006,.008,.014,.068,.068);
    }
    mask.position.set(0,-.017,.075);
    mask.scale.set(.728,.772,.81);
  }else{
    green.color.lerp(new T.Color(art?.crown??spec.body),.24);
    const scale=.96+((art?.head??100)-100)*.003;
    head.scale.set(scale*(spec.shape==='flat'?1.055:spec.shape==='tall'?.936:1),
      Math.min(1.035,scale)*(spec.shape==='flat'?.94:1),scale);
    const z=form==='cup'?.273:form==='clock'||form==='pages'||form==='screen'?.135:
      form==='camera'?.245:round?.21:.185;
    mask.position.set(0,-.024,z);
    const width=round?1.24:form==='pages'?1.15:form==='lamp'?.95:1.1;
    mask.scale.set(width,soft?1.07:1,.93);
    const family=art?.family;
    if(family==='sprite'||family==='dragon'){
      for(const s of sides){
        oval(head,detail,s*.279,.214,-.03,.066,.14,.064).rotation.z=-s*(family==='sprite'?1.08:.45);
        oval(head,paw,s*.289,.219,.007,.042,.1,.035).rotation.z=-s*(family==='sprite'?1.08:.45);
      }
    } else if(family==='cub' && form!=='ears' && !['clock','flower','headphones'].includes(form)){
      for(const s of sides)oval(head,body,s*.237,.211,-.028,.091,.105,.087);
    }
    oval(neck,body,0,-.005,0,.143,.152,.129);
    // One continuous profile joins the neck, shoulders, belly and both hips.
    const outline=[
      [0,-.204],[w*.75,-.153],[w*.94,-.075],[w,.049],[w*.94,.152],
      [style.reach,.22],[style.reach,.26],[w*.8,.321],[.104,.349],[0,.362]
    ];
    const curve=new T.SplineCurve(outline.map(p=>new T.Vector2(...p)));
    const torso=new T.LatheGeometry(curve.getPoints(36),40);
    const position=torso.getAttribute('position');
    for(let i=0;i<position.count;i++){
      const upper=T.MathUtils.smoothstep(position.getY(i),.066,.26);
      position.setZ(i,position.getZ(i)*T.MathUtils.lerp(.203/w,.143/style.reach,upper));
    }
    torso.computeVertexNormals();
    mount(chest,torso,body,0,0,0);
    if(soft)oval(chest,paw,0,.06,.103,w*.79,.2,.11);
    if(form==='camera'||form==='clock'||form==='speaker'){
      dial(chest,detail,0,.108,.19,.135,.068,'z');
      dial(chest,form==='clock'?paw:lash,0,.108,.226,.111,.023,'z');
      if(form==='clock')pipe(chest,lash,.009,[[-.051,.149,.243],[0,.108,.243],[.026,.184,.243]]);
      else {
        dial(chest,green,0,.108,.237,.085,.024,'z');
        oval(chest,white,-.033,.141,.25,.016,.016,.006);
      }
    }else if(form==='bag'||form==='pages'){
      box(chest,detail,0,.101,.197,.302,.176,.067,.033);
      box(chest,green,0,.144,.229,.288,.078,.024,.012);
      dial(chest,paw,0,.111,.244,.019,.01,'z');
    }else if(soft){
      for(const s of sides)oval(chest,detail,s*.073,.279,.121,.098,.048,.047).rotation.z=s*.35;
      oval(chest,green,0,.274,.157,.041,.045,.04);
      if(family==='cub'||family==='dragon')oval(root,detail,0,.119,-.17,.074,.081,.085);
    }else{
      rim(chest,detail,.314,.16,.035);
      oval(chest,detail,0,.171,.166,.035,.044,.03);
    }
    if(spec.pattern!=='plain' && form!=='cup'){
      const star=spec.pattern==='star', heart=spec.pattern==='heart';
      for(const side of sides){
        if(star||heart){
          const z=side*(form==='pages'?.183:round?.268:.231);
          for(let i=0;i<(star?5:2);i++){
            const a=star?i*Math.PI*.4:(i?1:-1)*.69;
            oval(head,orange,.113+.029*Math.sin(a),.047+.029*Math.cos(a),z,.021,.051,.018).rotation.z=-a;
          }
        }else for(let i=-1;i<=1;i++)oval(chest,detail,i*.061,.028,side*(.199-.013*Math.abs(i)),.017,spec.pattern==='dot'?.017:.055,.016);
      }
    }
  }

  // Rounded cheeks, inset irises and a short curved smile follow the head in 3D.
  const face=new T.SphereGeometry(1,48,36);
  const positions=face.getAttribute('position');
  for(let i=0;i<positions.count;i++){
    const y=positions.getY(i);
    positions.setX(i,positions.getX(i)*(.224-.031*y));
    positions.setY(i,y*.19);
    positions.setZ(i,positions.getZ(i)*.162-.021*y);
  }
  face.computeVertexNormals();
  mount(mask,face,skin,0,0,0);
  const spacing=art?.eyes ? .096+(art.eyes-100)*.00047 : .084+.004*(variant%6);
  const roundEye=soft || variant%3===0;
  const eyeHeight=glass?.054:(roundEye?.039:.049)+.002*(variant%4);
  iris.color.lerp(new T.Color(art?.iris??spec.body),art?.iris?.76:.095);
  const brow=variant%2===0?.009:.014;
  for(const s of sides){
    const x=s*spacing, y=.024;
    const eye=new T.Group(),pupil=new T.Group();
    eye.name='blinking-eye';pupil.name='gaze';
    eye.position.set(x,y,.141);mask.add(eye);eye.add(pupil);
    oval(eye,lash,0,.006,0,.044,eyeHeight+.004,.021).rotation.y=s*.23;
    oval(pupil,iris,0,0,.006,.04,eyeHeight,.021).rotation.y=s*.23;
    oval(pupil,lash,0,.005,.021,.029,eyeHeight*.73,.011);
    oval(pupil,white,-.012,.023,.032,.012,.014,.005);
    oval(pupil,white,.014,-.011,.032,.005,.006,.003);
    pipe(mask,iris,.008,[[x-.036,.097,.117],[x,.097+brow,.116],[x+.036,.097,.117]]).name='brow';
    oval(mask,blush,s*.145,-.046,.128,.039,.018,.008).rotation.y=s*.49;
    oval(mask,white,s*.14,-.041,.137,.007,.005,.003);
  }
  oval(mask,skin,0,-.035,.163,.025,.017,.019);
  pipe(mask,mouth,.005,[[-.053,-.073,.15],[0,-.087,.158],[.053,-.073,.15]]).name='rest-smile';
  if(glass||variant%2){
    oval(mask,mouth,0,-.089,.151,.041,.019,.008).name='speech-mouth';
    oval(mask,lip,0,-.099,.156,.028,.009,.004).name='speech-lip';
  } else {
    const speaking=oval(mask,mouth,0,-.087,.156,.036,.014,.005);
    speaking.name='speech-vowel';speaking.visible=false;
  }
  const limb=glass?rose:paint(mix(spec.body,art?.limb,.43));
  const thickness=glass?.046:soft?.079:.065;
  for(const {side:s,shoulder,elbow,wrist,palm,hip,knee,ankle} of rig.limbs){
    const t=thickness;
    oval(shoulder,limb,0,0,0,t*1.18,t*1.18,t*1.18);
    taper(shoulder,limb,size.upper,t,t*.77);
    taper(elbow,limb,size.forearm,t*.89,t*.65);
    oval(elbow,limb,0,0,0,t*.855,t*.94,t*.855);
    oval(wrist,paw,0,-.021,0,t*.8,.05,t*.83);
    oval(palm,paw,0,.005,0,glass?.036:.05,.069,.059);
    for(let i=0;i<4;i++){
      const len=[.04,.05,.047,.038][i];
      oval(palm,paw,0,-.03-len,.051-.034*i,.014,len,.014).rotation.x=(i-1.5)*.195;
    }
    oval(palm,paw,-s*.025,.009,.055,.021,.047,.022).rotation.x=-.63;
    taper(hip,limb,size.thigh,t*1.32,t*.87);
    taper(knee,limb,size.shin,t*.96,t*.68);
    oval(knee,limb,0,0,0,t*.95,t*1.06,t*.96);
    oval(ankle,paw,0,-.012,0,t*.91,.074,t*.96);
    const width=glass?.066:.086;
    oval(ankle,paw,0,-.057,.045,width,.048,.127);
    oval(ankle,paw,0,-.048,.005,width*.96,.057,.084);
    for(let i=0;i<4;i++)oval(ankle,paw,s*(i-1.5)*width*.434,-.071,.133-i*.006,width*.34,.034,.047);
  }
}
