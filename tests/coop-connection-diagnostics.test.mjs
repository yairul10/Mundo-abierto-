import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCoopDiagnostics} from '../js/coop-connection-diagnostics.mjs';

test('records a frame stall and inactive session once, then recovery',()=>{
 let clock=0;const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const d=createCoopDiagnostics({storage,now:()=>clock,wall:()=>new Date('2026-01-01T00:00:00Z'),build:'test'});
 const frame=(socket,hasPilot,age)=>d.frame({socket,hasPilot,age,hidden:false});
 frame(1,true,0);clock=3500;frame(1,true,3500);clock=3550;frame(1,true,3550);clock=3650;frame(1,true,10);
 const report=d.report();assert.match(report,/Pausa entre fotogramas: 3500 ms/);assert.match(report,/Sesión inactiva: sin mensajes durante 3500 ms/);assert.equal((report.match(/Sesión inactiva/g)||[]).length,1);assert.match(report,/Sesión recuperada tras 150 ms/);
 assert.match(createCoopDiagnostics({storage}).report(),/Pausa entre fotogramas/);d.clear();assert.match(d.report(),/Todavía no hay interrupciones/);
});

test('limits the stored history and does not fail if storage is unavailable',()=>{
 const d=createCoopDiagnostics({storage:{getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}}});
 for(let i=0;i<45;i++)d.record('evento '+i);
 assert.doesNotMatch(d.report(),/evento 0\b/);assert.match(d.report(),/evento 44/);assert.doesNotThrow(()=>d.clear());
});
