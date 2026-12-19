import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyEspectroSkin,resetEspectroSkin} from '../js/espectro-skins.mjs';
function fixture(){
 let resolve, reject;const pending=[];
 const THREE={SRGBColorSpace:'srgb',TextureLoader:class{load(url,ok,_,fail){resolve=ok;reject=fail;pending.push(url);return {}}}};
 const base={clone(){return {color:{set(){}},emissive:{set(){}},isCopy:true}}};
 const mesh={isMesh:true,material:base};const body={traverse(fn){fn(mesh)}};
 const root={userData:{},getObjectByName(name){return name==='espectro-skin-body'?body:null}};
 return {THREE,base,mesh,root,pending,resolve:()=>resolve(),reject:()=>reject()};
}
test('lava preserves the hull and restoring returns its original material',()=>{
 const f=fixture();applyEspectroSkin(f.THREE,f.root,'lava');assert.equal(f.mesh.material,f.base);f.resolve();
 assert.notEqual(f.mesh.material,f.base);assert.equal(f.mesh.material.emissiveIntensity,.75);
 applyEspectroSkin(f.THREE,f.root,'original');assert.equal(f.mesh.material,f.base);
});
test('a late texture load cannot override an original selection',()=>{
 const f=fixture();applyEspectroSkin(f.THREE,f.root,'lava');applyEspectroSkin(f.THREE,f.root,'original');f.resolve();assert.equal(f.mesh.material,f.base);
});
test('reset restores a clone to the original material',()=>{
 const f=fixture();applyEspectroSkin(f.THREE,f.root,'lava');f.resolve();resetEspectroSkin(f.root);assert.equal(f.mesh.material,f.base);
});
test('a failed load leaves the original material and permits a later retry',()=>{
 const f=fixture();let errors=0;applyEspectroSkin(f.THREE,f.root,'lava',()=>errors++);f.reject();assert.equal(errors,1);assert.equal(f.mesh.material,f.base);
 applyEspectroSkin(f.THREE,f.root,'lava');assert.equal(f.pending.length,2);f.resolve();assert.notEqual(f.mesh.material,f.base);
});
