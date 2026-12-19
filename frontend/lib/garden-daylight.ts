import * as T from 'three';

// Each room's sun comes through its outside wall. Shear the height projection
// toward the aisle, with a second (vertical) map for contact shadows.
export const projectLight = `
vec2 projectLight(vec3 point,float slant) {
  vec2 ray=vec2(sign(point.x-1.)*1.45,.46)*slant;
  return (point.xz-ray*point.y+vec2(7.,12.4))/vec2(14.,13.6);
}`;

export function daylight() {
  const casters=new T.Scene();
  const target=()=>new T.WebGLRenderTarget(1536,1536,{
    format:T.RedFormat, minFilter:T.LinearFilter, magFilter:T.LinearFilter,
  });
  const vertical=target(), sun=target();
  const camera=new T.OrthographicCamera(-7,7,7,-7,.01,50);
  camera.position.set(0,12,-10.7);
  camera.up.set(0,0,-1);
  camera.lookAt(0,0,-10.7);
  const slant={value:0};
  const depth=new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{slant},
    vertexShader:`
      ${projectLight}
      uniform float slant;
      varying float height;
      void main(){
        vec3 point=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        height=point.y*.25;
        gl_Position=vec4(projectLight(point,slant)*2.-1.,1.-height*2.,1.);
      }`,
    fragmentShader:`
      varying float height;
      void main(){gl_FragColor=vec4(height,0.,0.,1.);}`,
  });
  return {
    casters,
    maps:{overhead:{value:vertical.texture},angled:{value:sun.texture}},
    bake(renderer:T.WebGLRenderer) {
      const previous=renderer.getRenderTarget();
      const oldClear=renderer.getClearColor(new T.Color()),alpha=renderer.getClearAlpha();
      casters.overrideMaterial=depth;
      try {
        renderer.setClearColor(0,1);
        for(const buffer of [vertical,sun]) {
          slant.value=buffer===sun?1:0;
          renderer.setRenderTarget(buffer);
          renderer.render(casters,camera);
        }
      } finally {
        casters.overrideMaterial=null;
        renderer.setRenderTarget(previous);
        renderer.setClearColor(oldClear,alpha);
      }
    },
    dispose() {vertical.dispose();sun.dispose();depth.dispose();},
  };
}
