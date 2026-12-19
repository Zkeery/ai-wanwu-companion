export const forms=['camera','cup','clock','headphones','lamp','screen','bag','pages','bottle','speaker','flower','plant','fruit','coat','ears','other'] as const;
const finishes=['metal','soft','wood','gloss','satin'] as const;
const shapes=['round','tall','flat','box','natural'] as const;
const patterns=['stripe','dot','check','heart','star','plain'] as const;
const families=['cub','dragon','sprite','element','neutral'] as const;
type Art={eyes?:number;iris?:string;crown:string;cheek:string;core:string;limb:string;head:number;width:number;family:typeof families[number]};
function readArt(raw:unknown):Art|undefined {
  if(!raw || typeof raw!=='object')return;
  const {crown,cheek,core,limb,head,width,family,eyes,iris}=raw as Art;
  if(!families.includes(family)||![width,head].every(n=>Number.isInteger(n)&&n>=76&&n<=122)
    ||![crown,cheek,core,limb].every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)))return;
  const validEyes=typeof eyes==='number' && Number.isInteger(eyes) && eyes>=76 && eyes<=122 &&
    typeof iris==='string' && /^#[0-9a-f]{6}$/i.test(iris);
  return {crown,cheek,core,limb,head,width,family,...(validEyes?{eyes,iris}:{})};
}
export type BipedDesign={
  art?:Art;
  version:1; form:typeof forms[number]; material:typeof finishes[number]; body:string; accent:string;
  shape:typeof shapes[number]; pattern:typeof patterns[number]; variant:number;
};

export function readBiped(value:unknown):BipedDesign|undefined {
  if(!value || typeof value!=='object') return;
  const {version,form,material,body,accent,shape,pattern,variant}=value as BipedDesign;
  if(version!==1 || !forms.includes(form) || !finishes.includes(material) ||
    !shapes.includes(shape) || !patterns.includes(pattern) || !Number.isInteger(variant) || variant<0 || variant>255 ||
    ![body,accent].every(s=>typeof s==='string' && /^#[0-9a-f]{6}$/i.test(s))) return;
  const art=readArt((value as BipedDesign).art);
  return {version,form,material,body,accent,shape,pattern,variant,...(art?{art}:{})};
}

export function bipedFields(value:unknown) {
  const biped=readBiped(value);
  return biped?{biped}:{};
}
