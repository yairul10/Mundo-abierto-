// Local, bounded diagnostics. Never record account identifiers, room codes or tokens.
export function createCoopDiagnostics({storage,now=()=>performance.now(),wall=()=>new Date(),build='desconocida'}={}){
 const key='cosmos.coopConnectionDiagnostics.v1',limit=40;
 let events=[];try{const saved=JSON.parse(storage?.getItem(key)||'[]');if(Array.isArray(saved))events=saved.filter(e=>e&&typeof e.text==='string').slice(-limit)}catch{}
 let lastFrame=null,previousStatus=null,inactiveAt=null;
 function record(text){
  events.push({time:wall().toISOString(),text:String(text).slice(0,180)});events=events.slice(-limit);
  try{storage?.setItem(key,JSON.stringify(events))}catch{}
 }
 function frame({socket,hasPilot,age,hidden}){
  const t=now();if(lastFrame!==null&&t-lastFrame>=1000)record('Pausa entre fotogramas: '+Math.round(t-lastFrame)+' ms; mensajes sin procesar: '+Math.round(age)+' ms; app '+(hidden?'oculta':'visible'));
  lastFrame=t;
  const status=socket===1&&hasPilot&&age<3000?'activa':socket!==1?'conexión no abierta':!hasPilot?'piloto ausente':'sin mensajes durante '+Math.round(age)+' ms';
  const active=status==='activa';
  if(previousStatus===true&&!active){inactiveAt=t;record('Sesión inactiva: '+status+'; WebSocket '+socket+'; último mensaje '+Math.round(age)+' ms')}
  if(previousStatus===false&&active){record('Sesión recuperada'+(inactiveAt===null?'':' tras '+Math.round(t-inactiveAt)+' ms'));inactiveAt=null}
  previousStatus=active;
 }
 function report(){return ['Cosmos Legacy · Diagnóstico cooperativo','Versión: '+build,'Registro local; no incluye cuenta ni código de sala.','',...(events.length?events.map(e=>e.time+' · '+e.text):['Todavía no hay interrupciones registradas.'])].join('\n')}
 function clear(){events=[];try{storage?.removeItem(key)}catch{}}
 return {record,frame,report,clear};
}

export function mountCoopDiagnostics(diagnostics,anchor){
 if(!anchor)return;
 const button=document.createElement('button');button.type='button';button.textContent='Diagnóstico';button.title='Ver interrupciones del cooperativo';button.style.cssText='position:absolute;top:calc(100% + 23px);left:0;border:1px solid #80c6ff;border-radius:5px;background:#061527dd;color:#d3ecff;font:10px system-ui;padding:4px 6px;pointer-events:auto';anchor.append(button);
 button.addEventListener('click',()=>{
  const dialog=document.createElement('dialog');dialog.setAttribute('aria-label','Diagnóstico del cooperativo');dialog.style.cssText='max-width:90vw;width:620px;max-height:80vh;background:#101b30;color:white;border:1px solid #80c6ff;border-radius:12px;padding:14px';
  const title=document.createElement('strong');title.textContent='Diagnóstico del cooperativo';
  const info=document.createElement('p');info.textContent='Si ocurre una interrupción, copia el informe o envía capturas. Se guarda solo en este dispositivo.';
  const report=document.createElement('textarea');report.readOnly=true;report.rows=8;report.value=diagnostics.report();report.style.cssText='display:block;box-sizing:border-box;width:100%;color:white;background:#071221;font:12px monospace';
  const copy=document.createElement('button');copy.type='button';copy.textContent='Copiar informe';copy.onclick=async()=>{try{await navigator.clipboard.writeText(report.value);copy.textContent='Copiado'}catch{report.focus();report.select();copy.textContent='Selecciona y copia el texto'}};
  const clear=document.createElement('button');clear.type='button';clear.textContent='Borrar registro';clear.onclick=()=>{diagnostics.clear();report.value=diagnostics.report()};
  const close=document.createElement('button');close.type='button';close.textContent='Cerrar';close.onclick=()=>dialog.close();
  for(const b of [copy,clear,close])b.style.cssText='margin:8px 8px 0 0;padding:8px;background:#17375c;color:white;border:1px solid #80c6ff;border-radius:6px';
  for(const event of ['pointerdown','touchstart','keydown','keyup'])dialog.addEventListener(event,e=>e.stopPropagation());
  dialog.append(title,info,report,copy,clear,close);dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();
 });
}
