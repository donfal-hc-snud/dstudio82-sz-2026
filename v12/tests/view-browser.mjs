import assert from 'node:assert/strict';
// 1.7.0: a visit opens with the last visitor's panel values (no defaults); two visitors at once both
// archive their curves with their values and the later save wins; the meter label is white on black
// and black on white.
import os from 'node:os';import {pathToFileURL} from 'node:url';
const {chromium}=await import('playwright').catch(()=>import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||`${os.homedir()}/node_modules/playwright/index.mjs`).href));
const base=process.env.TEST_URL||'http://127.0.0.1:5173';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});const errors=[];
const open=async()=>{const c=await browser.newContext({viewport:{width:900,height:560}});const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base);await p.waitForFunction(()=>window.rhythmic?.frame>5,{timeout:60000});return p;};
const set=(p,label,value)=>p.locator(`input[type=range][aria-label="${label}"]`).evaluate((e,v)=>{e.value=String(v);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));},value);
const server=async()=>(await (await fetch(base+'/api/traces')).json());
const labelInks=p=>p.evaluate(()=>{const c=document.getElementById('labels'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data,seen=new Set();for(let i=0;i<d.length;i+=4)if(d[i+3]>250)seen.add(`${d[i]},${d[i+1]},${d[i+2]}`);return [...seen];});
try{
 const a=await open();
 await a.evaluate(()=>{document.getElementById('rhythm').value='';rhythmic.apply();});await a.waitForFunction(()=>!rhythmic.shared.display(rhythmic.now()).empty,{timeout:30000});
 await set(a,'spectrum opacity',.07);await set(a,'Horizontal Interval',5.5);
 await a.evaluate(()=>{for(const [id,key,want] of [['invert','invert',false],['camera-mode','ortho',true],['history-toggle','history',false]])if(rhythmic.state[key]!==want)document.getElementById(id).click();});
 assert.deepEqual(await a.evaluate(()=>[rhythmic.state.opacity,rhythmic.state.px,rhythmic.state.invert,rhythmic.state.ortho,rhythmic.state.history]),[.07,5.5,false,true,false]);
 // Black background: the label is white (#f4f4f4) only.
 await a.waitForTimeout(1500);const near=(list,rgb)=>list.length>0&&list.every(c=>c.split(',').every((v,i)=>Math.abs(v-rgb[i])<=3));
 assert.ok(near(await labelInks(a),[244,244,244]),'white label on black');
 await a.waitForFunction(()=>true);await new Promise(r=>setTimeout(r,2500));
 let g=await server();assert.equal(g.view.opacity,.07);assert.equal(g.view.invert,false);assert.equal(g.view.ortho,true);
 // A new visit opens with these values, not the defaults.
 const b=await open();
 assert.deepEqual(await b.evaluate(()=>[rhythmic.state.opacity,rhythmic.state.px,rhythmic.state.invert,rhythmic.state.ortho,rhythmic.state.history,document.body.classList.contains('inverted'),document.querySelector('#camera-mode span').textContent,document.getElementById('history-toggle').textContent]),[.07,5.5,false,true,false,false,'ORTHOGRAPHIC','History visible']);
 assert.equal(await b.locator('input[type=range][aria-label="spectrum opacity"]').inputValue(),'0.07');
 // Two visitors at once: both curves are archived with their own values; the later change wins.
 await set(a,'white brightness',.8);await b.waitForTimeout(150);await set(b,'white brightness',1.2);
 await a.evaluate(()=>rhythmic.apply());await b.evaluate(()=>{document.getElementById('rhythm').value='';rhythmic.apply();});
 await new Promise(r=>setTimeout(r,9000));
 g=await server();assert.equal(g.view.brightness,1.2,'later save wins');
 const traces=g.figures.flatMap(f=>f.traces);assert.ok(traces.some(t=>t.view?.brightness===.8)&&traces.some(t=>t.view?.brightness===1.2),'both curves archived with their values '+JSON.stringify(traces.map(t=>t.view?.brightness)));
 assert.ok(g.figures.length<=8&&g.figures.every(f=>f.traces.length<=8),'history stays 8 x 8');
 // White background: the label is black (#17191d) only.
 await b.evaluate(()=>{if(!rhythmic.state.invert)document.getElementById('invert').click();});await b.waitForTimeout(1500);assert.ok(near(await labelInks(b),[23,25,29]),'black label on white');
 await b.screenshot({path:`${os.tmpdir()}/v12-1.7-view.png`});
 assert.deepEqual(errors,[]);console.log('PASS 1.7.0 view');
}finally{await browser.close();}
