import assert from 'node:assert/strict';
// 1.5.0: panel names, separate Rhythm panel, arrow keys beside Tap rhythm, Korean hint, phone layout.
import os from 'node:os';import {pathToFileURL} from 'node:url';
const {chromium}=await import('playwright').catch(()=>import(pathToFileURL(process.env.PLAYWRIGHT_MODULE||`${os.homedir()}/node_modules/playwright/index.mjs`).href));
const base=process.env.TEST_URL||'http://127.0.0.1:5173';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});const errors=[];
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.waitForFunction(()=>window.rhythmic?.frame>20);
 const heads=await page.locator('#controls h2').allTextContents();assert.deepEqual(heads.map(h=>h.replace('−','')),['Light adjusting','Distances adjusting','Rhythm']);
 const box=id=>page.locator(id).boundingBox();
 const [dist,rgui,tap,ki,km,note,right]=await Promise.all(['#distance-panel','#rhythm-gui','#tap','#keys-invert','#keys-meter','#tap-note','.panel.left'].map(box));
 assert.ok(rgui.y>=dist.y+dist.height,'rhythm below distances');
 assert.ok(ki.x+ki.width<=tap.x&&km.x>=tap.x+tap.width,'bottom row order');
 // 1.8.1: the hint is under the left-panel buttons; the right panel shows its dark panels before the text.
 {const ac=await box('#all-clear');assert.ok(note.y>=ac.y+ac.height&&note.x>=right.x&&note.x+note.width<=right.x+right.width,'hint under the left buttons');}
 assert.ok(await page.evaluate(()=>{const order=['meter-info','audio-note','shared-status','active-status','diagnostics'].map(id=>document.getElementById(id).getBoundingClientRect().top);return order.every((y,i)=>!i||y>=order[i-1]);}),'right panel order');
 assert.ok(Math.abs(ki.y-tap.y)<1&&Math.abs(km.y-tap.y)<1,'same row');
 assert.equal(await page.locator('#tap-note').textContent(),'Press the space bar at irregular intervals to create the rhythm shape you want.');
 await page.locator('#key-down').click();assert.equal(await page.evaluate(()=>rhythmic.state.invert),false);
 await page.locator('#key-up').click();assert.equal(await page.evaluate(()=>rhythmic.state.invert),true);
 const before=await page.locator('#selected-meter').textContent();await page.locator('#key-right').click();await page.waitForTimeout(100);
 const after=await page.locator('#selected-meter').textContent();assert.notEqual(after,before,'right steps meter');
 await page.locator('#key-left').click();await page.waitForTimeout(100);assert.equal(await page.locator('#selected-meter').textContent(),before,'left steps back');
 await page.keyboard.down('ArrowRight');assert.ok(await page.locator('#key-right').evaluate(e=>e.classList.contains('pressed')));await page.keyboard.up('ArrowRight');
 assert.ok(!(await page.locator('#key-right').evaluate(e=>e.classList.contains('pressed'))));
 await page.waitForTimeout(1500);await page.screenshot({path:`${os.tmpdir()}/v12-1.5-desktop.png`});
// 1.8.2: a phone held sideways (wider than 650 px) still opens with both sides hidden, already at the first
 // paint, and keeps Tap and the arrow keys.
 {const l=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,screen:{width:390,height:844}});await l.goto(base,{waitUntil:'domcontentloaded'});
  assert.ok(await l.evaluate(()=>document.documentElement.classList.contains('mobile')&&document.body.classList.contains('left-hidden')&&document.body.classList.contains('right-hidden')),'hidden before the app starts');
  await l.waitForFunction(()=>window.rhythmic?.frame>3,{timeout:60000});
  assert.equal(await l.locator('.panel.left').isVisible(),false);assert.equal(await l.locator('.panel.right').isVisible(),false);
  for(const id of ['#tap','#key-up','#key-right'])assert.ok(await l.locator(id).isVisible(),id+' visible sideways');
  assert.equal(await l.locator('#ui-toggle-left').textContent(),'Show left UI');await l.close();}
  const m=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});m.on('pageerror',e=>errors.push(e.message));
 await m.goto(base);await m.waitForFunction(()=>window.rhythmic?.frame>20);
 // 1.5.2: phone opens with UI hidden, but Tap and arrow keys stay usable.
 assert.ok(await m.evaluate(()=>document.body.classList.contains('left-hidden')&&document.body.classList.contains('right-hidden')));assert.equal(await m.locator('.panel.left').isVisible(),false);
 for(const id of ['#tap','#key-up','#key-down','#key-left','#key-right'])assert.ok(await m.locator(id).isVisible(),id+' visible while hidden');
 await m.locator('#key-down').tap();assert.equal(await m.evaluate(()=>rhythmic.state.invert),false);await m.locator('#key-up').tap();
 await m.locator('#tap').tap();
 await m.locator('#ui-toggle-left').click();await m.locator('#ui-toggle-right').click();
 const [mt,mi,mm]=await Promise.all(['#tap','#keys-invert','#keys-meter'].map(id=>m.locator(id).boundingBox()));
 assert.ok(mi.x>=0&&mi.x+mi.width<=mt.x&&mm.x>=mt.x+mt.width&&mm.x+mm.width<=390,'mobile fits '+JSON.stringify([mi,mt,mm]));
 await m.screenshot({path:`${os.tmpdir()}/v12-1.5-mobile.png`});
 assert.deepEqual(errors,[]);// desktop Hide UI still hides everything
 // 1.8.3: left buttons in the agreed order.
 assert.deepEqual(await page.locator('.actions button').evaluateAll(b=>b.map(x=>x.id)),['apply','clear-all','camera-reset','camera-mode','history-toggle','random-toggle','invert','all-clear']);
 // 1.8.3: All clear empties the screen at once, even when the server answers slowly.
 await page.evaluate(()=>{document.getElementById('rhythm').value='';rhythmic.apply();});await page.waitForFunction(()=>!rhythmic.shared.display(rhythmic.now()).empty,{timeout:30000});
 await page.route('**/api/traces',async r=>{if(r.request().method()==='DELETE')await new Promise(res=>setTimeout(res,3000));await r.continue();});
 await page.evaluate(()=>{if(rhythmic.state.invert)document.getElementById('invert').click();});
 const instant=await page.evaluate(()=>{document.getElementById('all-clear').click();return [rhythmic.shared.display(rhythmic.now()).empty,rhythmic.state.invert,document.getElementById('all-clear').disabled];});
 assert.deepEqual(instant,[true,true,false],'All clear acts at once');
 await page.waitForFunction(()=>!rhythmic.shared.pendingClear,{timeout:20000});await page.unroute('**/api/traces');
 assert.equal((await (await fetch(base+'/api/traces')).json()).figures.length,0,'server cleared too');
 assert.ok(await page.evaluate(()=>rhythmic.shared.display(rhythmic.now()).empty));
 // 1.8.0: Hide left UI hides the left panel and the hint; Hide right UI the right panel; both hide the Tap row.
 await page.locator('#ui-toggle-left').click();assert.equal(await page.locator('.panel.left').isVisible(),false);assert.equal(await page.locator('#tap-note').isVisible(),false);assert.ok(await page.locator('.panel.right').isVisible()&&await page.locator('#tap').isVisible());assert.equal(await page.locator('#ui-toggle-left').textContent(),'Show left UI');
 await page.locator('#ui-toggle-right').click();assert.equal(await page.locator('.panel.right').isVisible(),false);for(const id of ['#tap','#keys-invert','#keys-meter'])assert.equal(await page.locator(id).isVisible(),false,id+' hidden on desktop');
 await page.locator('#ui-toggle-left').click();assert.ok(await page.locator('.panel.left').isVisible()&&await page.locator('#tap').isVisible()&&!(await page.locator('.panel.right').isVisible()));
 // Invert and Camera are left-panel buttons; the descriptions are in the right panel.
 for(const id of ['#invert','#camera-mode'])assert.equal(await page.locator('.panel.left '+id).count(),1,id);for(const id of ['#meter-info','#active-status','#input-status','#diagnostics'])assert.equal(await page.locator('.panel.right '+id).count(),1,id);
 console.log('PASS 1.8.3 layout');
}finally{await browser.close();}
