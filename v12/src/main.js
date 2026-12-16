import {setupOFControls,paintMeter} from './of-controls.js';
import {SharedGallery,preloadGallery,lastMeter,localView,rememberView} from './shared.js';import {normalizeView} from './shared-model.js';
import * as T from 'three';import {Loop,meters,meterOrder,meterPosition,defaults,layerViews,clamp,generate} from './model.js';import {View} from './renderer.js';import {makeSvg,downloadSvg} from './export.js';import {AudioEngine} from './audio.js';
const $=id=>document.getElementById(id),now=()=>performance.now()/1000;
// v12 defaults. Layout is SHIFT RIGHT, light is RAINBOW, spectrum is Area: Alternating.
// 1.4.0: brightness .3, opacity .05, resolution .2 (no longer on the panel), P.z (Depth Interval) .3;
// P.y keeps -5 but is no longer on the panel. 1.5.1: spectrum opacity .02. 1.6.0: .03.
export const state={brightness:.3,opacity:.03,spread:250,softness:1,resolution:.2,px:3,py:-5,pz:.3,history:true,random:false,colorSeed:0,invert:true,ortho:false};
// Load the shared history before the first frame, so a visit opens on everyone's curves
// (never a local default drawing that is then replaced) and on the last chosen meter.
const initial=await preloadGallery();
// 1.7.0: no defaults on a visit: the panel values (light, distances, history, colours, invert, camera
// projection) open as the last visitor left them, kept on the server; offline, as last seen here.
const viewOf=s=>({brightness:s.brightness,opacity:s.opacity,spread:s.spread,softness:s.softness,px:s.px,pz:s.pz,history:s.history,random:s.random,colorSeed:s.colorSeed,invert:s.invert,ortho:s.ortho});
const startView=normalizeView(initial.gallery.view)??normalizeView(localView());if(startView){Object.assign(state,startView);rememberView(viewOf(state));}
const loop=new Loop(now(),Math.random,lastMeter(initial.gallery)??defaults.meter);let view,lastFigure=loop.figureId,lastRevision=loop.revision,frame=0,lastStats=0,held=new Set(),repeatAt=0,recordingText='',completeInk=null,completeTime=null,stopped=false;const labelCanvas=$('labels'),ink=labelCanvas.getContext('2d');
const announce=(text,error=false)=>{$('input-status').textContent=text;$('input-status').classList.toggle('invalid',error);};
let shared;
const audio=new AudioEngine(t=>shared?.display(t)??loop,text=>announce(text,true));
// 1.6.0: the jeongju plays the queued rhythm (or a queued meter's default rhythm) from its boundary on.
let upcomingMeter=null;audio.upcoming=()=>{const p=loop.pending,m=loop.pendingMeter;if(m&&(!p||m.time<=p.time)){if(upcomingMeter?.index!==m.index||upcomingMeter.time!==m.time)upcomingMeter={index:m.index,time:m.time,active:generate({...loop.active.settings,meter:m.index,rhythm:''})};return upcomingMeter;}return p?{time:p.time,active:p.geometry}:null;};// Text entry and menus own the keyboard. Buttons and sliders never swallow the global shortcuts.
const textEntry=el=>!!el&&(el.isContentEditable||el.tagName==='TEXTAREA'||el.tagName==='SELECT'||(el.tagName==='INPUT'&&!['range','button','checkbox','radio'].includes(el.type)));
const blocked=()=>textEntry(document.activeElement);
const shortcut=code=>['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(code);
function controls(){const range=(container,key,label,min,max,step)=>{const wrapper=document.createElement('label');wrapper.className='slider';wrapper.innerHTML=`<span class="slider-head"><span>${label}</span><input type="number" min="${min}" max="${max}" step="${step}" value="${state[key]}" aria-label="${label} value"></span><input type="range" min="${min}" max="${max}" step="${step}" value="${state[key]}" aria-label="${label}">`;const [number,slider]=wrapper.querySelectorAll('input');number.value=Number(state[key].toFixed(6));wrapper.style.setProperty('--fill',`${(state[key]-min)/(max-min)*100}%`);const change=event=>{let value=Number(event.target.value);if(!Number.isFinite(value))return;value=clamp(value,min,max);state[key]=value;slider.value=value;wrapper.style.setProperty('--fill',`${(value-min)/(max-min)*100}%`);if(event.target!==number)number.value=Number(value.toFixed(6));};slider.addEventListener('input',change);number.addEventListener('change',change);$(container).append(wrapper);};
 for(const args of [['brightness','white brightness',0,3,.01],['opacity','spectrum opacity',0,1,.001],['spread','spectrum spread',0,1200,1],['softness','spectrum softness',0,1,.01]])range('light-controls',...args);
 for(const args of [['px','Horizontal Interval',0,40,.1],['pz','Depth Interval',0,20,.1]])range('position-controls',...args);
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
// SVG of the whole current view, orthographic or from the current perspective camera.
function exportSvg(perspective){try{const xml=makeSvg(shared?.display(now())??loop,{...state,cameraTarget:view.controls.target.toArray()},now(),perspective?view.camera:null,view.width/view.height);downloadSvg(xml,perspective);announce(`${perspective?'Perspective':'Orthographic'} SVG saved · 1920 x 1080`);}catch(e){announce(e.message,true);}}
// The export buttons stay hidden from visitors; Ctrl+Alt+Shift+E shows or hides them.
function toggleExport(){const tools=$('export-tools');tools.hidden=!tools.hidden;if(!tools.hidden)setSide('right',false);}
// The button names what it does: History hide while the history is shown, History visible while hidden.
function setHistory(value){state.history=value;$('history-toggle').setAttribute('aria-pressed',value);$('history-toggle').textContent=value?'History hide':'History visible';}
function events(){
 $('rhythm').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(!e.repeat)apply();}});$('apply').onclick=()=>apply();$('meter-select').onchange=e=>choose(e.target.value);$('meter-dial').oninput=e=>choose(meterOrder[Number(e.target.value)]);$('tap').onclick=tap;
 $('camera-reset').onclick=()=>view.frameCamera(shared?.display(now())??loop,state,now());$('clear-all').onclick=()=>{loop.clear(now());shared?.publish(loop.active.settings);$('rhythm').value='';recordingText='';view.frameCamera(shared?.display(now())??loop,state,now());announce('Drawing the current meter’s default rhythm. Shared records are saved.');audio.tick();};
 // All clear always ends on a white screen (Invert ON), here and on every other screen.
 $('all-clear').onclick=()=>{shared.clearAll();if(!state.invert)setInvert(true);loop.clear(now());$('rhythm').value='';recordingText='';view.frameCamera(shared.display(now()),state,now());announce('All clear · every screen starts empty. Archived records are kept.');audio.tick();};
 $('history-toggle').onclick=()=>setHistory(!state.history);// Each time RANDOM is switched on, every curve gets a freshly drawn colour.
 $('random-toggle').onclick=()=>{if(!state.random)state.colorSeed=(Math.random()*2**32)>>>0;toggle('random-toggle','random','RANDOM','WHITE');};$('invert').onclick=()=>setInvert(!state.invert);
 $('camera-mode').onclick=()=>{state.ortho=!state.ortho;view.setProjection(state.ortho);$('camera-mode').querySelector('span').textContent=state.ortho?'ORTHOGRAPHIC':'PERSPECTIVE';};
 $('orthographic-export').onclick=()=>exportSvg(false);$('perspective-export').onclick=()=>exportSvg(true);
 for(const side of ['left','right'])$('ui-toggle-'+side).onclick=()=>setSide(side,!document.body.classList.contains(side+'-hidden'));
 const startAudio=async()=>{try{$('audio-start').disabled=true;$('audio-start').textContent='Loading sounds…';await audio.unlock();$('audio-start').textContent='Sound enabled';$('audio-note').textContent='音 · Jing on each new ripple, jeongju on every interval.';}catch(e){$('audio-start').textContent='Retry audio';announce(e.message,true);}finally{$('audio-start').disabled=false;}};
$('audio-start').onclick=startAudio;
// 1.8.4: browsers only allow sound after a touch, click or key press. On phones the right panel (with
// Enable sound) starts hidden, so the first touch anywhere (Tap, an arrow, the picture) turns sound on;
// a later touch wakes it again if the phone suspended it (screen lock, call, another app).
for(const type of ['pointerup','touchend','click','keydown'])addEventListener(type,e=>{if(e.target?.id==='audio-start')return;if(!audio.ctx)startAudio();else if(audio.ctx.state!=='running'&&audio.ctx.state!=='closed'){audio.ctx.resume().catch(()=>{});audio.keepAlive?.play().catch(()=>{});}},{capture:true,passive:true});
 for(const [id,key] of [['jing','jing'],['jeongju','jeongju']])$(id).onclick=async()=>{audio[key]=!audio[key];$(id).setAttribute('aria-pressed',audio[key]);audio.updateGains();if(!audio.ctx){try{await audio.unlock();$('audio-start').textContent='Sound enabled';}catch(e){announce(e.message,true);}}};
 $('volume').oninput=e=>{audio.volume=Number(e.target.value);audio.updateGains();};$('jeongju-volume').oninput=e=>{audio.jeongjuVolume=Number(e.target.value);audio.updateGains();};
 addEventListener('keydown',e=>{if(e.ctrlKey&&e.altKey&&e.shiftKey&&e.code==='KeyE'){e.preventDefault();if(!e.repeat)toggleExport();return;}if(blocked())return;if(shortcut(e.code)){e.preventDefault();const el=document.activeElement;if(el instanceof HTMLElement&&el!==document.body)el.blur();}if(e.repeat)return;held.add(e.code);if(e.code==='Space')tap();if(e.code==='ArrowRight'||e.code==='ArrowLeft'){loop.stepMeter(e.code==='ArrowRight'?1:-1,now());repeatAt=now()+.45;}if(e.code==='ArrowUp')setInvert(true);if(e.code==='ArrowDown')setInvert(false);if(e.code==='KeyR')view.frameCamera(shared?.display(now())??loop,state,now());});addEventListener('keyup',e=>{held.delete(e.code);if(!blocked()&&e.code==='Space')e.preventDefault();});
 // 1.5.0: on-screen arrow keys beside Tap rhythm. Up/Down set invert; Left/Right step the meter
 // and, held down, repeat like the keyboard arrows (.45 s, then every .18 s). Real key presses light them up.
 const keyButton={ArrowUp:'key-up',ArrowDown:'key-down',ArrowLeft:'key-left',ArrowRight:'key-right'};
 $('key-up').onclick=()=>setInvert(true);$('key-down').onclick=()=>setInvert(false);
 for(const code of ['ArrowLeft','ArrowRight']){const b=$(keyButton[code]),step=()=>loop.stepMeter(code==='ArrowRight'?1:-1,now());
  b.addEventListener('pointerdown',e=>{if(e.button!==0)return;b.setPointerCapture?.(e.pointerId);held.add(code);step();repeatAt=now()+.45;});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,()=>held.delete(code));
  b.addEventListener('click',e=>{if(e.detail===0)step();});}
 addEventListener('keydown',e=>{if(keyButton[e.code]&&!blocked())$(keyButton[e.code]).classList.add('pressed');});addEventListener('keyup',e=>{if(keyButton[e.code])$(keyButton[e.code]).classList.remove('pressed');});addEventListener('blur',()=>{for(const id of Object.values(keyButton))$(id).classList.remove('pressed');});
 // A mouse click must not leave focus on a button: Space would press it again.
 addEventListener('click',e=>{const b=e.target.closest?.('button');if(b&&e.detail>0)b.blur();});addEventListener('blur',()=>held.clear());
 $('stage').addEventListener('pointerdown',()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();});
 addEventListener('pagehide',()=>audio.dispose());
}
// 1.7.0: the meter label is white on the black background and black on the white (Invert ON)
// background, never sampled from the light under it.
const fallbackInk=()=>state.invert?'#17191d':'#f4f4f4';
function labels(now,display=loop){if(labelCanvas.width!==view.width||labelCanvas.height!==view.height){labelCanvas.width=view.width;labelCanvas.height=view.height;}ink.clearRect(0,0,view.width,view.height);
 const figures=layerViews(display,state,now).filter(v=>v.depth===0);for(const v of figures){const p=view.project(view.world([0,0,0],v,state));if(!p)continue;const [x,y]=p.p;if(x<-100||x>view.width+100||y<-100||y>view.height+100)continue;const size=25*view.width/Math.max(innerWidth,1),m=meters[v.g.settings.meter],top=y-56*size/25;ink.font=`${size}px Georgia, 'Times New Roman', serif`;const width=Math.max(ink.measureText(String(m.total)).width,ink.measureText(String(m.division)).width)+10;const color=fallbackInk();ink.fillStyle=color;ink.textAlign='center';ink.textBaseline='alphabetic';ink.fillText(m.total,x,top);ink.fillRect(x-width/2,top+7,width,1.3);ink.fillText(m.division,x,top+35*size/25);
  if(v.live){const tap=loop.taps,opacity=tap.finished!==null?clamp(1-(now-tap.finished)/4):1;ink.globalAlpha=opacity;ink.fillStyle=color;ink.font=`${size*5/3}px Georgia, 'Times New Roman', serif`;let yy=y+50*size/25;if(tap.text()){ink.fillText(tap.text(),x,yy);yy+=size*2;}if(tap.recording)ink.fillText(tap.count(now),x,yy);ink.globalAlpha=1;}}
}
function stats(now){const m=meters[loop.active.settings.meter],selected=meters[loop.selectedMeter];$('active-status').textContent='Active: '+(loop.active.settings.rhythm||`Auto ${m.division} x ${m.total/m.division}`);$('meter-info').innerHTML=`${m.label} / ${m.total/m.division} beats<br>${loop.duration.toFixed(3)}s / unit 1/3s / max 6`;$('beats').textContent=`${selected.total/selected.division} beats`;$('selected-meter').textContent=selected.label;$('meter-select').value=loop.selectedMeter;$('meter-dial').value=meterPosition(loop.selectedMeter);paintMeter(meterPosition(loop.selectedMeter));$('meter-status').textContent=loop.pendingMeter?'next loop':'active';$('meter-order').textContent=loop.pendingMeter?`${Math.max(0,loop.pendingMeter.time-now).toFixed(2)}s`:'40/4 -> 4/4';const displayed=shared?.display(now)??loop,shown=displayed.empty?0:1;$('diagnostics').innerHTML=`Figures ${displayed.figures.length+shown}/8 / depth ${displayed.history.length+shown}/8<br>Opacity 1 / Render ${view.width} x ${view.height}<br>Max 1920 x 1080 / AA ${view.samples}x<br>Spectrum ${view.specTarget?.width||0} x ${view.specTarget?.height||0}<br>Polyline points ${loop.active.path.length}`;
 if(loop.error)announce(loop.error,true);else if(loop.pending)announce(`Pending: ${loop.pending.geometry.values.join(' ')} · ${Math.max(0,loop.pending.time-now).toFixed(2)}s`);else if(loop.taps.recording)announce(`Recording · ${loop.taps.sum}/${loop.active.total} · ${loop.active.total-loop.taps.sum} remaining`);else if($('input-status').textContent.startsWith('Pending:'))announce('Rhythm applied.');}
// Buttons and labels for the values the visit opened with.
function applyView(){setInvert(state.invert);setHistory(state.history);$('random-toggle').setAttribute('aria-pressed',state.random);$('random-toggle').querySelector('span').textContent=state.random?'RANDOM':'WHITE';view.setProjection(state.ortho);$('camera-mode').querySelector('span').textContent=state.ortho?'ORTHOGRAPHIC':'PERSPECTIVE';}
// Any change (slider, button, key, All clear) is kept here at once and sent to the server .6 s
// after the last change; when several visitors change values together the latest change wins.
function watchView(){let saved=JSON.stringify(viewOf(state)),timer=0;setInterval(()=>{const v=viewOf(state),json=JSON.stringify(v);if(json===saved)return;saved=json;rememberView(v);const at=Date.now()+shared.clockOffset;clearTimeout(timer);timer=setTimeout(()=>shared.saveView(viewOf(state),at),600);},250);}
// 1.8.0: Hide left UI / Hide right UI. With both sides hidden the Tap row goes too (phones keep it).
function setSide(side,hidden){document.body.classList.toggle(side+'-hidden',hidden);const b=$('ui-toggle-'+side);b.setAttribute('aria-expanded',!hidden);b.textContent=(hidden?'Show ':'Hide ')+side+' UI';}
function animate(){if(stopped)return;requestAnimationFrame(animate);try{const t=now();loop.update(t);syncTap();if(loop.figureId!==lastFigure){lastFigure=loop.figureId;$('rhythm').value=loop.active.settings.rhythm;recordingText='';}lastRevision=loop.revision;if(!blocked()&&t>=repeatAt&&(held.has('ArrowLeft')!==held.has('ArrowRight'))){loop.stepMeter(held.has('ArrowRight')?1:-1,t);repeatAt=t+.18;}const display=shared?.display(t)??loop;view.render(display,state,t);labels(t,display);if(t-lastStats>.1){stats(t);lastStats=t;}frame++;}catch(e){stopped=true;console.error(e);$('error').hidden=false;$('error').textContent='Rendering stopped: '+e.message;}}
controls();
try{view=await View.create($('stage'));events();const sharedStatus=document.createElement('p');sharedStatus.id='shared-status';$('descriptions').before(sharedStatus);shared=new SharedGallery(loop,text=>sharedStatus.textContent=text,()=>view.frameCamera(shared.display(now()),state,now()),initial);shared.onClear=()=>{if(!state.invert)setInvert(true);};view.frameCamera(shared.display(now()),state,now());applyView();shared.currentView=()=>viewOf(state);watchView();$('clear-all').textContent='Restart my rhythm';if(document.documentElement.classList.contains('mobile')){setSide('left',true);setSide('right',true);}window.rhythmic={loop,state,view,audio,shared,viewOf,apply,tap,choose,makeSvg,layerViews,now,get frame(){return frame;},get stopped(){return stopped;}};animate();}catch(e){console.error(e);$('error').hidden=false;$('error').textContent='WebGL 2 is required. '+e.message;}
