import test from 'node:test';import assert from 'node:assert/strict';
import {intervalSounds,softLimit} from '../src/audio.js';
// 1.6.0: jeongju interval sounds follow of_v12 (neighbours differ, three in a row all differ, seam differs).
test('interval sounds',()=>{
 for(const order of [[0,1,2],[2,0,1],[1,2,0]])for(let n=2;n<=40;n++){const s=intervalSounds(n,order);assert.equal(s.length,n);
  for(let i=0;i<n;i++)assert.notEqual(s[i],s[(i+1)%n],`neighbours n=${n} i=${i}`);
  if(n%3!==1)for(let i=0;i+2<n;i++)assert.equal(new Set(s.slice(i,i+3)).size,3,`three in a row n=${n}`);}
 assert.deepEqual(intervalSounds(3,[2,0,1]),[2,0,1]);assert.deepEqual(intervalSounds(4,[2,0,1]),[2,0,1,0]);
 assert.deepEqual(intervalSounds(1,[1,0,2]),[1]);assert.deepEqual(intervalSounds(3,[1]),[1,1,1]);
});
test('soft limit',()=>{assert.equal(softLimit(.5),.5);assert.equal(softLimit(-.8),-.8);for(const x of [.9,1,2,4,50]){assert.ok(softLimit(x)<=1&&softLimit(x)>.8);assert.equal(softLimit(-x),-softLimit(x));}assert.ok(softLimit(1.2)>softLimit(1));});
