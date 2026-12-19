import {drawFace} from './mahjong-art';
import * as THREE from 'three';

const NUMERALS=['一','二','三','四','五','六','七','八','九'];
const FACES=new Set([...NUMERALS.flatMap(n=>[n+'万',n+'筒',n+'条']),'东风','南风','西风','北风','红中','发财','白板']);
const NAME='home-mahjong-face-overlay';

function localTileBounds(tile:THREE.Object3D):THREE.Box3 {
  const bounds=new THREE.Box3();
  function visit(object:THREE.Object3D,matrix:THREE.Matrix4){
    if(object.userData.mahjongFaceOverlay)return;
    if(object instanceof THREE.Mesh){const position=object.geometry.getAttribute('position');if(position)bounds.union(new THREE.Box3().setFromBufferAttribute(position).applyMatrix4(matrix));}
    for(const child of object.children){const local=child.matrixAutoUpdate?new THREE.Matrix4().compose(child.position,child.quaternion,child.scale):child.matrix.clone();visit(child,new THREE.Matrix4().multiplyMatrices(matrix,local));}
  }
  visit(tile,new THREE.Matrix4());return bounds;
}

function disposeOverlay(overlay:THREE.Mesh){
  overlay.removeFromParent();overlay.geometry.dispose();
  for(const material of Array.isArray(overlay.material)?overlay.material:[overlay.material]){const map=(material as THREE.MeshStandardMaterial).map;if(map?.userData.mahjongFaceOwned)map.dispose();material.dispose();}
}

/** Original tile stays intact; this owned local face follows the tile when lifted by an arm. */
export function applyHomeMahjongFace(tile:THREE.Object3D,text:string):boolean{
  if(!FACES.has(text))return false;
  const previous=tile.children.find(child=>child instanceof THREE.Mesh&&child.name===NAME&&child.userData.mahjongFaceOverlay) as THREE.Mesh|undefined;
  if(previous?.userData.mahjongFace===text&&tile.userData.mahjongFace===text)return true;
  const bounds=localTileBounds(tile),size=bounds.getSize(new THREE.Vector3());
  if(bounds.isEmpty()||![...bounds.min.toArray(),...bounds.max.toArray()].every(Number.isFinite)||size.x<=0||size.z<=0)return false;
  let canvas:HTMLCanvasElement,context:CanvasRenderingContext2D|null;
  try{if(typeof document==='undefined')return false;canvas=document.createElement('canvas');canvas.width=256;canvas.height=384;context=canvas.getContext('2d');if(!context)return false;drawFace(context,text);}catch{return false;}
  let texture:THREE.CanvasTexture|undefined,geometry:THREE.PlaneGeometry|undefined,material:THREE.MeshStandardMaterial|undefined;
  try{
    texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=THREE.LinearFilter;texture.magFilter=THREE.LinearFilter;texture.userData.mahjongFaceOwned=true;
    geometry=new THREE.PlaneGeometry(size.x*.9,size.z*.9);geometry.rotateX(-Math.PI/2);
    material=new THREE.MeshStandardMaterial({map:texture,color:'#ffffff',roughness:.84,metalness:0,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
    const overlay=new THREE.Mesh(geometry,material);overlay.name=NAME;overlay.position.set((bounds.min.x+bounds.max.x)/2,bounds.max.y+.0006,(bounds.min.z+bounds.max.z)/2);overlay.receiveShadow=true;overlay.castShadow=false;overlay.userData.mahjongFaceOverlay=true;overlay.userData.mahjongFace=text;overlay.visible=tile.userData.mahjongFaceExposed!==false;
    tile.add(overlay);tile.userData.mahjongFace=text;if(previous)disposeOverlay(previous);return true;
  }catch{texture?.dispose();geometry?.dispose();material?.dispose();return false;}
}

/** Concealed proxy keeps its original green back; the private face is not rendered. */
export function setHomeMahjongFaceExposed(tile:THREE.Object3D,exposed:boolean):void{
  tile.userData.mahjongFaceExposed=exposed;
  for(const child of tile.children)if(child.name===NAME&&child.userData.mahjongFaceOverlay)child.visible=exposed;
}
