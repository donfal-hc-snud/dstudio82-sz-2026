import assert from 'node:assert/strict';
// 1.6.0: jing on every loop boundary and jeongju on every interval (of_v12 rules); nothing is cut.
import os from 'node:os';import {pathToFileURL} from 'node:url';
const {chromium}=await import('playwright').catch(()=>import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||`${os.homedir()}/node_modules/playwright/index.mjs`).href));
const base=process.env.TEST_URL||'http://127.0.0.1:5173';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']});const errors=[];
try{
 // A small window keeps software WebGL fast enough for the 25 ms audio scheduler.
 const page=await browser.newPage({viewport:{width:800,height:520}});page.on('pageerror',e=>errors.push(e.message));
 // Record every start/stop so a cut (stop after the strike began) is caught.
 await page.addInitScript(()=>{const P=AudioBufferSourceNode.prototype,start=P.start,stop=P.stop;window.__cuts=[];window.__starts=0;
  P.start=function(when=0,...r){this.__when=when;window.__starts++;return start.call(this,when,...r);};
  P.stop=function(...r){if(this.context.currentTime>=(this.__when??0)-1e-3)window.__cuts.push(this.context.currentTime);return stop.apply(this,r);};});
 await page.goto(base);await page.waitForFunction(()=>window.rhythmic?.frame>20);
 const box=id=>page.locator(id).boundingBox();const [jr,inv]=await Promise.all([box('#jeongju-row'),box('#invert')]);assert.ok(jr.y+jr.height<=inv.y,'jeongju row above Invert');
 assert.equal(await page.locator('#jeongju-row .volume-control span').textContent(),'jeongju volume');
 await page.locator('#audio-start').click();await page.waitForFunction(()=>rhythmic.audio.available.length===3&&rhythmic.audio.ctx.state==='running',{timeout:20000});
 // Draw a curve with mixed intervals (5 3 4 ... adding up to the meter) so the screen is not empty.
 await page.evaluate(()=>{const total=rhythmic.loop.active.total,v=[],pattern=total<=6?[3,1,2]:[5,3,4];let sum=0,i=0;while(sum<total){const n=Math.min(pattern[i++%3],total-sum);v.push(n);sum+=n;}document.getElementById('rhythm').value=v.join(' ');rhythmic.apply();});
 await page.waitForFunction(()=>{const d=rhythmic.shared.display(rhythmic.now());return !d.empty&&d.active.curves.length>1&&rhythmic.audio.scheduled.length>0;},{timeout:30000}).catch(async e=>{console.log(await page.evaluate(()=>{const d=rhythmic.shared.display(rhythmic.now());return JSON.stringify({empty:d.empty,n:d.active.curves.length,v:d.active.values,s:rhythmic.audio.scheduled.length,st:rhythmic.audio.ctx?.state,av:rhythmic.audio.available,arm:rhythmic.audio.armTime,t:rhythmic.now(),ep:d.epoch,du:d.duration});}));throw e;});
 // Collect strikes for one loop and a bit and check them against the curve on screen.
 const seen=await page.evaluate(async()=>{const out=new Map();const t0=performance.now(),span=Math.min(30000,1000*(2*rhythmic.shared.display(rhythmic.now()).duration+1));while(performance.now()-t0<span){const t=rhythmic.now(),d=rhythmic.shared.display(t);
   for(const s of rhythmic.audio.scheduled){const key=s.kind+s.at.toFixed(3);if(out.has(key))continue;const k=Math.floor((s.at-d.epoch+.03)/d.duration),base=d.epoch+k*d.duration;
    const i=d.active.curves.findIndex(c=>Math.abs(base+c.start-s.at)<.03);out.set(key,{kind:s.kind,at:s.at,sound:s.sound,interval:i,count:d.active.curves.length,loop:k});}
   await new Promise(r=>setTimeout(r,20));}return [...out.values()];});
 const jing=seen.filter(s=>s.kind==='jing'),jj=seen.filter(s=>s.kind==='jeongju').sort((a,b)=>a.at-b.at);
 assert.ok(jing.length>=1&&jing.every(s=>s.interval===0),'jing on loop boundaries '+JSON.stringify(jing));
 assert.ok(jj.length>=3&&jj.every(s=>s.interval>=0),'jeongju on interval starts '+JSON.stringify(jj));
 for(let i=1;i<jj.length;i++)if(jj[i].count>1)assert.notEqual(jj[i].sound,jj[i-1].sound,'neighbouring intervals differ');
 for(const j of jing)assert.ok(jj.some(x=>Math.abs(x.at-j.at)<.03&&x.interval===0),'first jeongju with the jing');
 assert.deepEqual(await page.evaluate(()=>window.__cuts),[],'no strike was cut');
 // OFF: no new jeongju; ringing ones continue (never stopped).
 await page.locator('#jeongju').click();assert.equal(await page.evaluate(()=>rhythmic.audio.jeongju),false);
 const started=await page.evaluate(async()=>{const n=rhythmic.audio.started;await new Promise(r=>setTimeout(r,600));return rhythmic.audio.scheduled.filter(s=>s.kind==='jeongju'&&s.at>rhythmic.now()+.01).length;});
 assert.equal(started,0,'no new jeongju after OFF');assert.deepEqual(await page.evaluate(()=>window.__cuts),[]);
 await page.locator('#jeongju').click();
 // Volumes are separate.
 await page.locator('#jeongju-volume').evaluate(e=>{e.value='0.25';e.dispatchEvent(new Event('input',{bubbles:true}));});
 assert.deepEqual(await page.evaluate(()=>[rhythmic.audio.volume,rhythmic.audio.jeongjuVolume,+rhythmic.audio.jeongjuGain.gain.value.toFixed(4)]),[1,.25,.1]);
 await page.screenshot({path:`${os.tmpdir()}/v12-1.6-sound.png`});
 // 1.8.4: on a phone (panels hidden, Enable sound out of sight) the first touch turns sound on.
 {const m=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});m.on('pageerror',e=>errors.push(e.message));await m.goto(base);await m.waitForFunction(()=>window.rhythmic?.frame>3,{timeout:60000});
  assert.equal(await m.evaluate(()=>rhythmic.audio.ctx),null,'silent before any touch');assert.equal(await m.locator('#audio-start').isVisible(),false);
  await m.locator('#tap').tap();
  await m.waitForFunction(()=>rhythmic.audio.ctx?.state==='running'&&rhythmic.audio.available.length===3&&!!rhythmic.audio.buffer,{timeout:20000});
  await m.waitForFunction(()=>rhythmic.audio.started>0||rhythmic.shared.display(rhythmic.now()).empty,{timeout:20000});
  assert.equal(await m.locator('#audio-start').textContent(),'Sound enabled');await m.close();}
 assert.deepEqual(errors,[]);console.log('PASS 1.8.4 sound',JSON.stringify({jing:jing.length,jeongju:jj.length,sounds:jj.map(s=>s.sound).join(''),names:await page.evaluate(()=>rhythmic.audio.frontNames())}));
}finally{await browser.close();}
