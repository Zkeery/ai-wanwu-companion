import * as T from 'three';

// Profiles run up the outer wall, over the lip, then back into the bowl.
// This keeps the rim and the hollow interior visible when looking down.
function turned(points:number[][]) {
  return new T.LatheGeometry(points.map(([r,y])=>new T.Vector2(r,y)),48);
}

export function housewares(){
  const cup=turned([[0,0],[.051,0],[.057,.007],[.058,.015],[.068,.022],[.08,.052],[.083,.146],
    [.085,.154],[.083,.16],[.076,.16],[.075,.154],[.073,.056],[.052,.025],[0,.024]]);
  const handle=new T.TorusGeometry(.045,.01,12,30).rotateY(Math.PI/2);
  const dish=turned([[0,0],[.141,0],[.149,.008],[.181,.013],[.228,.045],[.226,.052],[.218,.055],
    [.182,.031],[.139,.021],[0,.021]]);
  const basin=turned([[0,0],[.136,0],[.15,.008],[.211,.047],[.263,.118],[.284,.177],
    [.287,.194],[.277,.201],[.267,.194],[.251,.127],[.205,.066],[.136,.029],[0,.029]]);
  const tap=new T.TubeGeometry(new T.CatmullRomCurve3([
    [0,0],[0,.29],[-.018,.371],[-.084,.438],[-.168,.452],[-.256,.411],[-.3,.335],[-.3,.28],
  ].map(([x,y])=>new T.Vector3(x,y,0))),48,.016,12,false);
  const pot=turned([[0,0],[.092,0],[.104,.008],[.141,.201],[.152,.204],[.152,.239],
    [.149,.245],[.135,.245],[.13,.236],[.124,.21],[0,.21]]);
  // Broad, bent leaves with a central fold, distributed around each stem.
  const leaf=new T.PlaneGeometry(1,1,8,16);
  const pos=leaf.attributes.position;
  for(let i=0;i<pos.count;i++){
    const u=pos.getX(i),v=pos.getY(i)+.5;
    const width=Math.sin(v*Math.PI);
    pos.setXYZ(i,u*width,v-.5,.33*width+.3*Math.abs(u)*width);
  }
  leaf.computeVertexNormals();
  const lampShade=turned([[.281,-.18],[.284,-.17],[.18,.165],[.174,.17],[.171,.164],[.269,-.18]]);
  const foot=turned([[0,0],[.198,0],[.2,.013],[.186,.029],[.093,.045],[.04,.066],[.031,.095]]);
  const flask=turned([[.001,0],[.061,0],[.069,.011],[.069,.213],[.066,.231],[.031,.251],[.03,.276],[0,.276]]);
  // Two convex paper stacks meet at the binding. Local UVs follow the paper.
  const spread=new T.PlaneGeometry(1,1,80,12);
  const page=spread.attributes.position;
  for(let i=0;i<page.count;i++) {
    const u=page.getX(i),v=page.getY(i), d=Math.abs(u)*2;
    const rise=.023*Math.sin(Math.PI*Math.pow(d,.63))+.009*d+.0014*Math.sin(15*v+u*7);
    page.setXYZ(i,-v,rise,-u);
  }
  spread.computeVertexNormals();
  return {spread,cup,handle,dish,basin,tap,pot,leaf,lampShade,foot,flask};
}
