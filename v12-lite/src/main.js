import {setupOFControls,paintMeter} from './of-controls.js';
import {SharedGallery,preloadGallery,lastMeter} from './shared.js';
import * as T from 'three';import {Loop,meters,meterOrder,meterPosition,defaults,layerViews,clamp,curveColor} from './model.js';import {View} from './renderer.js';import {AudioEngine} from './audio.js';
const $=id=>document.getElementById(id),now=()=>performance.now()/1000;
// v12-lite defaults. Layout is SHIFT RIGHT, light is RAINBOW, spectrum is Area: Alternating,
// camera is PERSPECTIVE. Only brightness, opacity and P.x stay adjustable.
export const state={brightness:.3,opacity:.05,spread:280,softness:1,resolution:.1,px:3,py:-5,pz:.8,history:true,random:false,colorSeed:0,invert:true,ortho:false};
// Load the shared history before the first frame, so a visit opens on everyone's curves
// (never a local default drawing that is then replaced) and on the last chosen meter.
const initial=await preloadGallery();
const loop=new Loop(now(),Math.random,lastMeter(initial.gallery)??defaults.meter);let view,lastFigure=loop.figureId,lastRevision=loop.revision,frame=0,lastStats=0,held=new Set(),repeatAt=0,recordingText='',completeInk=null,completeTime=null,stopped=false;
const announce=(text,error=false)=>{$('input-status').textContent=text;$('input-status').classList.toggle('invalid',error);};
let shared;
const audio=new AudioEngine(t=>shared?.display(t)??loop,text=>announce(text,true));// Text entry and menus own the keyboard. Buttons and sliders never swallow the global shortcuts.
const textEntry=el=>!!el&&(el.isContentEditable||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||(el.tagName==='INPUT'&&!['range','button','checkbox','radio'].includes(el.type)));
const blocked=()=>textEntry(document.activeElement);
const shortcut=code=>['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(code);
function controls(){const range=(container,key,label,min,max,step)=>{const wrapper=document.createElement('label');wrapper.className='slider';wrapper.innerHTML=`<span class="slider-head"><span>${label}</span><input type="number" min="${min}" max="${max}" step="${step}" value="${state[key]}" aria-label="${label} value"></span><input type="range" min="${min}" max="${max}" step="${step}" value="${state[key]}" aria-label="${label}">`;const [number,slider]=wrapper.querySelectorAll('input');number.value=Number(state[key].toFixed(6));wrapper.style.setProperty('--fill',`${(state[key]-min)/(max-min)*100}%`);const change=event=>{let value=Number(event.target.value);if(!Number.isFinite(value))return;value=clamp(value,min,max);state[key]=value;slider.value=value;wrapper.style.setProperty('--fill',`${(value-min)/(max-min)*100}%`);if(event.target!==number)number.value=Number(value.toFixed(6));};slider.addEventListener('input',change);number.addEventListener('change',change);$(container).append(wrapper);};
 for(const args of [['brightness','white brightness',0,3,.01],['opacity','spectrum opacity',0,1,.001]])range('light-controls',...args);
 for(const args of [['px','P.x',0,40,.1]])range('position-controls',...args);
 for(const i of meterOrder){const m=meters[i],option=document.createElement('option');option.value=i;option.textContent=`${m.label} · ${m.total/m.division} beats`;$('meter-select').append(option);}$('meter-select').value=loop.selectedMeter;
 // The dial works in display order (40/4 ... 4/4); stored traces keep meter indexes.
 setupOFControls(position=>choose(meterOrder[position]),()=>meterPosition(loop.selectedMeter));
}
function apply(text=true){const ok=loop.submit({...loop.active.settings,rhythm:$('rhythm').value},now(),text);announce(ok?'Queued for the next loop boundary.':loop.error,!ok);audio.tick();return ok;}
function choose(index){loop.selectMeter(Number(index),now());audio.tick();}
function tap(){loop.tap(now());syncTap();audio.tick();}
function syncTap(){if(loop.taps.text()!==recordingText){recordingText=loop.taps.text();if(recordingText)$('rhythm').value=recordingText;}}
function toggle(id,key,on,off){state[key]=!state[key];$(id).setAttribute('aria-pressed',state[key]);$(id).querySelector('span').textContent=state[key]?on:off;}
function setInvert(value){state.invert=value;document.body.classList.toggle('inverted',value);$('invert').setAttribute('aria-pressed',value);$('invert').querySelector('span').textContent=value?'ON (#F4F4F4)':'OFF';}
function events(){
 $('rhythm').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(!e.repeat)apply();}});$('apply').onclick=()=>apply();$('meter-select').onchange=e=>choose(e.target.value);$('meter-dial').oninput=e=>choose(meterOrder[Number(e.target.value)]);$('tap').onclick=tap;$('start-window').onclick=openStartWindow;
 $('camera-reset').onclick=()=>view.frameCamera(shared?.display(now())??loop,state,now());// One history control (lite): hides or shows the depth history; shared records are kept either way.
 $('clear-history').onclick=()=>{state.history=!state.history;$('clear-history').textContent=state.history?'Hide depth history':'Show depth history';$('clear-history').setAttribute('aria-pressed',!state.history);announce(state.history?'Depth history shown.':'Depth history hidden. Shared records are saved.');};$('clear-all').onclick=()=>{loop.clear(now());shared?.publish(loop.active.settings);$('rhythm').value='';recordingText='';view.frameCamera(shared?.display(now())??loop,state,now());announce('Drawing the current meter’s default rhythm. Shared records are saved.');audio.tick();};
 // All clear always ends on a white screen (Invert ON), here and on every other screen.
 $('all-clear').onclick=async()=>{const button=$('all-clear');button.disabled=true;try{await shared.clearAll();if(!state.invert)setInvert(true);loop.clear(now());$('rhythm').value='';recordingText='';view.frameCamera(shared.display(now()),state,now());announce('All clear · every screen starts empty. Archived records are kept.');audio.tick();}catch(e){announce(e.message,true);}finally{button.disabled=false;}};
 // Each time RANDOM is switched on, every curve gets a freshly drawn colour.
 $('random-toggle').onclick=()=>{if(!state.random)state.colorSeed=(Math.random()*2**32)>>>0;toggle('random-toggle','random','RANDOM','WHITE');};$('invert').onclick=()=>setInvert(!state.invert);
 
 
 $('ui-toggle').onclick=()=>{const hidden=document.body.classList.toggle('controls-hidden');$('ui-toggle').setAttribute('aria-expanded',!hidden);$('ui-toggle').textContent=hidden?'Show UI':'Hide UI';};
 $('audio-start').onclick=async()=>{try{$('audio-start').disabled=true;$('audio-start').textContent='Loading sounds…';await audio.unlock();$('audio-start').textContent='Sound enabled';$('audio-note').textContent='音 · The jing sounds with each new ripple.';}catch(e){$('audio-start').textContent='Retry audio';announce(e.message,true);}finally{$('audio-start').disabled=false;}};
 for(const [id,key] of [['jing','jing']])$(id).onclick=async()=>{audio[key]=!audio[key];$(id).setAttribute('aria-pressed',audio[key]);audio.updateGains();if(!audio.ctx){try{await audio.unlock();$('audio-start').textContent='Sound enabled';}catch(e){announce(e.message,true);}}};
 $('volume').oninput=e=>{audio.volume=Number(e.target.value);audio.updateGains();};
 addEventListener('keydown',e=>{if(blocked())return;if(shortcut(e.code)){e.preventDefault();const el=document.activeElement;if(el instanceof HTMLElement&&el!==document.body)el.blur();}if(e.repeat)return;held.add(e.code);if(e.code==='Space')tap();if(e.code==='ArrowRight'||e.code==='ArrowLeft'){loop.stepMeter(e.code==='ArrowRight'?1:-1,now());repeatAt=now()+.45;}if(e.code==='ArrowUp')setInvert(true);if(e.code==='ArrowDown')setInvert(false);if(e.code==='KeyR')view.frameCamera(shared?.display(now())??loop,state,now());});addEventListener('keyup',e=>{held.delete(e.code);if(!blocked()&&e.code==='Space')e.preventDefault();});
 // A mouse click must not leave focus on a button: Space would press it again.
 addEventListener('click',e=>{const b=e.target.closest?.('button');if(b&&e.detail>0)b.blur();});addEventListener('blur',()=>held.clear());
 $('stage').addEventListener('pointerdown',()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();});
 addEventListener('pagehide',()=>audio.dispose());
}
// Label colour follows the light under it. The pixel is read back asynchronously so the
// GPU never stalls the frame; until it arrives the previous colour is kept.
const inkReads=new Set(),fallbackInk=()=>state.invert?'#17191d':'#f4f4f4';
function inkFrom(array,half){let l=0;for(let i=0;i<3;i++){let c=half?T.DataUtils.fromHalfFloat(array[i]):array[i]/255;if(state.invert)c=244/255*(1-clamp((c-[3,4,7][i]/255)/(1-[3,4,7][i]/255)));l+=c*[.2126,.7152,.0722][i];}return l>.45?'#17191d':'#f4f4f4';}
function labelInk(key,x,y,w,h){if(inkReads.has(key)||!view.renderer.readRenderTargetPixelsAsync)return;try{const x0=clamp(Math.floor(x-w/2),0,view.width-1),y0=clamp(Math.floor(view.height-y-h/2),0,view.height-1);const half=view.targetType===T.HalfFloatType,array=half?new Uint16Array(4):new Uint8Array(4);inkReads.add(key);view.renderer.readRenderTargetPixelsAsync(view.sceneTarget,x0,y0,1,1,array).then(()=>inkCache.set(key,inkFrom(array,half))).catch(()=>{}).finally(()=>inkReads.delete(key));}catch{inkReads.delete(key);}}
let inkCache=new Map(),lastInk=0;const pruneInk=()=>{if(inkCache.size>64)inkCache.clear();};
// Meter labels and tap counts are HTML text over the stage, at screen resolution: the 3D view
// may render at 960 x 540 and be scaled up, but these stay as sharp as the panel text.
// Only their position comes from the 3D projection (render pixels -> CSS pixels).
const labelLayer=document.createElement('div');labelLayer.id='meter-labels';labelLayer.setAttribute('aria-hidden','true');document.body.insertBefore(labelLayer,$('ui-toggle'));
const labelEls=new Map();
function labelEl(key){let e=labelEls.get(key);if(!e){e=document.createElement('div');e.className='meter-label';e.innerHTML='<span class="stack"><span class="n"></span><span class="rule"></span><span class="d"></span></span><span class="taps"><span class="tap-text"></span><span class="tap-count"></span></span>';const stack=e.children[0],taps=e.children[1];e.parts={n:stack.children[0],d:stack.children[2],taps,text:taps.children[0],count:taps.children[1]};labelLayer.append(e);labelEls.set(key,e);}return e;}
const setText=(el,text)=>{text=String(text);if(el.textContent!==text)el.textContent=text;};
function labels(now,display=loop){const refresh=now-lastInk>.2;if(refresh){lastInk=now;pruneInk();}
 const sx=innerWidth/view.width,sy=innerHeight/view.height,seen=new Set();
 const figures=layerViews(display,state,now).filter(v=>v.depth===0);for(const v of figures){const p=view.project(view.world([0,0,0],v,state));if(!p)continue;const [x,y]=p.p;if(x<-100||x>view.width+100||y<-100||y>view.height+100)continue;
  const m=meters[v.g.settings.meter],e=labelEl(v.figure);seen.add(v.figure);
  if(refresh||!inkCache.has(v.figure))labelInk(v.figure,x,y-35*view.width/innerWidth,40*view.width/innerWidth,70*view.width/innerWidth);const color=inkCache.get(v.figure)??fallbackInk();
  setText(e.parts.n,m.total);setText(e.parts.d,m.division);e.style.color=color;e.style.transform=`translate(${(x*sx).toFixed(1)}px,${(y*sy).toFixed(1)}px)`;e.hidden=false;
  if(v.live){const tap=loop.taps,opacity=tap.finished!==null?clamp(1-(now-tap.finished)/4):1;if(tap.finished!==completeTime){completeTime=tap.finished;completeInk=color;}
   setText(e.parts.text,tap.text());setText(e.parts.count,tap.recording?tap.count(now):'');e.parts.taps.style.opacity=opacity;e.parts.taps.style.color=tap.finished!==null?completeInk:color;e.parts.taps.hidden=false;}
  else e.parts.taps.hidden=true;}
 for(const [key,e] of labelEls){if(!seen.has(key)){if(labelEls.size>16){e.remove();labelEls.delete(key);}else e.hidden=true;}}
}
function stats(now){const m=meters[loop.active.settings.meter],selected=meters[loop.selectedMeter];$('active-status').textContent='Active: '+(loop.active.settings.rhythm||`Auto ${m.division} x ${m.total/m.division}`);$('meter-info').innerHTML=`${m.label} / ${m.total/m.division} beats<br>${loop.duration.toFixed(3)}s / unit 1/3s / max 6`;$('beats').textContent=`${selected.total/selected.division} beats`;$('selected-meter').textContent=selected.label;$('meter-select').value=loop.selectedMeter;$('meter-dial').value=meterPosition(loop.selectedMeter);paintMeter(meterPosition(loop.selectedMeter));$('meter-status').textContent=loop.pendingMeter?'next loop':'active';$('meter-order').textContent=loop.pendingMeter?`${Math.max(0,loop.pendingMeter.time-now).toFixed(2)}s`:'40/4 -> 4/4';const displayed=shared?.display(now)??loop,shown=displayed.empty?0:1;$('diagnostics').innerHTML=`Figures ${displayed.figures.length+shown}/5 / depth ${displayed.history.length+shown}/5<br>Opacity 1 / Render ${view.width} x ${view.height}<br>Max 1920 x 1080 / AA ${view.samples}x<br>Spectrum ${view.specTarget?.width||0} x ${view.specTarget?.height||0}<br>Polyline points ${loop.active.path.length}`;
 if(loop.error)announce(loop.error,true);else if(loop.pending)announce(`Pending: ${loop.pending.geometry.values.join(' ')} · ${Math.max(0,loop.pending.time-now).toFixed(2)}s`);else if(loop.taps.recording)announce(`Recording · ${loop.taps.sum}/${loop.active.total} · ${loop.active.total-loop.taps.sum} remaining`);else if($('input-status').textContent.startsWith('Pending:'))announce('Rhythm applied.');}
function animate(){if(stopped)return;requestAnimationFrame(animate);try{const t=now();loop.update(t);syncTap();if(loop.figureId!==lastFigure){lastFigure=loop.figureId;$('rhythm').value=loop.active.settings.rhythm;recordingText='';}lastRevision=loop.revision;if(!blocked()&&t>=repeatAt&&(held.has('ArrowLeft')!==held.has('ArrowRight'))){loop.stepMeter(held.has('ArrowRight')?1:-1,t);repeatAt=t+.18;}const display=shared?.display(t)??loop;view.render(display,state,t);labels(t,display);if(t-lastStats>.1){stats(t);lastStats=t;}frame++;}catch(e){stopped=true;console.error(e);$('error').hidden=false;$('error').textContent='Rendering stopped: '+e.message;}}
// Start size 960 x 540 (lite). A page cannot resize an ordinary browser tab, so a window this
// page opened itself (the "960 x 540 window" button, or ?window) sizes its view area to
// 960 x 540 at start; after that the render resolution follows the window as it is resized.
const startSize={width:960,height:540};
function fitStartSize(){try{const dw=startSize.width-innerWidth,dh=startSize.height-innerHeight;if(dw||dh)window.resizeTo(outerWidth+dw,outerHeight+dh);}catch{}}
if(window.opener||new URLSearchParams(location.search).has('window')){fitStartSize();setTimeout(fitStartSize,150);}
function openStartWindow(){const url=new URL(location.href);url.searchParams.set('window','960x540');const w=window.open(url.href,'rhythmic-lite',`popup,width=${startSize.width},height=${startSize.height}`);if(w)announce('Opened a 960 × 540 window. Resize it freely; the rendering follows.');else announce('The browser blocked the new window. Allow pop-ups for this site and try again.',true);}
controls();
try{view=await View.create($('stage'));events();const sharedStatus=document.createElement('p');sharedStatus.id='shared-status';document.querySelector('.help').append(sharedStatus);shared=new SharedGallery(loop,text=>sharedStatus.textContent=text,()=>view.frameCamera(shared.display(now()),state,now()),initial);shared.onClear=()=>{if(!state.invert)setInvert(true);};view.frameCamera(shared.display(now()),state,now());$('clear-history').textContent='Hide depth history';$('clear-all').textContent='Restart my rhythm';if(innerWidth<650){document.body.classList.add('controls-hidden');$('ui-toggle').setAttribute('aria-expanded','false');$('ui-toggle').textContent='Show UI';}window.rhythmic={loop,state,view,audio,shared,apply,tap,choose,now,get frame(){return frame;},get stopped(){return stopped;}};animate();}catch(e){console.error(e);$('error').hidden=false;$('error').textContent='WebGL 2 is required. '+e.message;}
