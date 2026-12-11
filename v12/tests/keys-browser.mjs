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
 const [dist,rgui,tap,ki,km,note,right]=await Promise.all(['#distance-panel','#rhythm-gui','#tap','#keys-invert','#keys-meter','#tap-note','.panel.right'].map(box));
 assert.ok(rgui.y>=dist.y+dist.height,'rhythm below distances');
 assert.ok(ki.x+ki.width<=tap.x&&km.x>=tap.x+tap.width&&note.x>=km.x+km.width&&note.x+note.width<=right.x,'bottom row order');
 assert.ok(Math.abs(ki.y-tap.y)<1&&Math.abs(km.y-tap.y)<1,'same row');
 assert.equal(await page.locator('#tap-note').textContent(),'스페이스 버튼을 불규칙적으로 눌러서 원하는 리듬꼴을 생성하세요');
 await page.locator('#key-down').click();assert.equal(await page.evaluate(()=>rhythmic.state.invert),false);
 await page.locator('#key-up').click();assert.equal(await page.evaluate(()=>rhythmic.state.invert),true);
 const before=await page.locator('#selected-meter').textContent();await page.locator('#key-right').click();await page.waitForTimeout(100);
 const after=await page.locator('#selected-meter').textContent();assert.notEqual(after,before,'right steps meter');
 await page.locator('#key-left').click();await page.waitForTimeout(100);assert.equal(await page.locator('#selected-meter').textContent(),before,'left steps back');
 await page.keyboard.down('ArrowRight');assert.ok(await page.locator('#key-right').evaluate(e=>e.classList.contains('pressed')));await page.keyboard.up('ArrowRight');
 assert.ok(!(await page.locator('#key-right').evaluate(e=>e.classList.contains('pressed'))));
 await page.waitForTimeout(1500);await page.screenshot({path:`${os.tmpdir()}/v12-1.5-desktop.png`});
 const m=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});m.on('pageerror',e=>errors.push(e.message));
 await m.goto(base);await m.waitForFunction(()=>window.rhythmic?.frame>20);
 // 1.5.2: phone opens with UI hidden, but Tap and arrow keys stay usable.
 assert.ok(await m.evaluate(()=>document.body.classList.contains('controls-hidden')));assert.equal(await m.locator('.panel.left').isVisible(),false);
 for(const id of ['#tap','#key-up','#key-down','#key-left','#key-right'])assert.ok(await m.locator(id).isVisible(),id+' visible while hidden');
 await m.locator('#key-down').tap();assert.equal(await m.evaluate(()=>rhythmic.state.invert),false);await m.locator('#key-up').tap();
 await m.locator('#tap').tap();
 await m.locator('#ui-toggle').click();
 const [mt,mi,mm]=await Promise.all(['#tap','#keys-invert','#keys-meter'].map(id=>m.locator(id).boundingBox()));
 assert.ok(mi.x>=0&&mi.x+mi.width<=mt.x&&mm.x>=mt.x+mt.width&&mm.x+mm.width<=390,'mobile fits '+JSON.stringify([mi,mt,mm]));
 assert.equal(await m.locator('#tap-note').isVisible(),false);await m.screenshot({path:`${os.tmpdir()}/v12-1.5-mobile.png`});
 assert.deepEqual(errors,[]);// desktop Hide UI still hides everything
 await page.locator('#ui-toggle').click();for(const id of ['#tap','#keys-invert','#keys-meter'])assert.equal(await page.locator(id).isVisible(),false,id+' hidden on desktop');
 console.log('PASS 1.5.2 layout');
}finally{await browser.close();}
