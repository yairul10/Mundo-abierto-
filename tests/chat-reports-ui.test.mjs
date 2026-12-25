import {test} from 'node:test';
import assert from 'node:assert/strict';

test('la administración pide confirmación y permite navegar reportes',async()=>{
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.style={setProperty(){}};this.textContent='';this.hidden=false;}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=[...items]}
  setAttribute(){} addEventListener(){}
 }
 const body=new Element('body'),calls=[],confirmations=[];
 const globals={document:{body,createElement:tag=>new Element(tag),createTextNode:text=>text},window:{addEventListener(){},confirm(text){confirmations.push(text);return confirmations.length>1}},navigator:{language:'es'},innerWidth:1000,innerHeight:700,setInterval:()=>0};
 for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const {mountMapChat}=await import('../js/map-chat.js');
 const chat=mountMapChat({send:msg=>calls.push(msg),storage:{getItem:()=>null,setItem(){}}});
 chat.receive({type:'chatAdminReady'});
 const before={time:100,id:'cursor'},item={id:'report',author:'player-id',name:'Piloto',text:'hola',reason:'motivo',status:'open'};
 chat.receive({type:'chatReports',reports:[item],before:null,next:before});
 const find=(root,text)=>{if(root?.textContent===text)return root;for(const child of root?.children||[]){if(typeof child!=='object')continue;const found=find(child,text);if(found)return found}return null};
 const remove=find(body,'Eliminar reporte');assert.ok(remove);
 remove.onclick();assert.equal(calls.filter(x=>x.action==='purgeReport').length,0);
 remove.onclick();assert.equal(calls.at(-1).action,'purgeReport');assert.equal(calls.at(-1).reportId,'report');
 assert.match(confirmations[1],/definitivamente/);
 find(body,'Más antiguos').onclick();assert.deepEqual(calls.at(-1),{type:'chatAdminList',before});
 chat.receive({type:'chatReports',reports:[item],before,next:null});
 find(body,'Más recientes').onclick();assert.deepEqual(calls.at(-1),{type:'chatAdminList',before:null});
});
