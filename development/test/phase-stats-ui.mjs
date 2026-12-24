import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {run} from './edge.mjs'
import {targetOf} from '../src/core/projects.js'
import {analyze} from '../src/adapters/puzzles/333/review/phases.js'
import {invert} from '../src/adapters/puzzles/333/blind/bld-cube.js'

globalThis.GE_PHASES=JSON.parse(readFileSync(new URL('../src/data/phases.json',import.meta.url)))
const moves=("R U R' F2 U2 L B D R' U L' F U2 D2 L' B2 F' R2 U2 B "+
  "R' F U L' D2 B2 ").trim().split(' ').concat(
  "D' R U R' L' U' L R' U R L U L' F R U R' U' F' R U R' U' R' F R2 U' R' U' R U R' F' U'".split(' '))
const target=targetOf({},[...moves].reverse().map(invert).join(' '))
const template=await analyze(target.initial,moves.map((move,i)=>({move,ms:i*200})),13000,'D')
const rows=[]
for(let num=1;num<=61;num++){
  const events=[]
  let ms=0
  for(const [i,ch] of template.chapters.entries()){
    if(!ch.steps)continue
    const noise=Math.sin(num/6+i)+Math.cos(num*7+i*14)+Math.sin(num*58+i*33)
    const pause=num===61?[205,365,324,585,103,390,400,110][i]:Math.round(330+noise*91)
    const length=num===61?[3400,910,843,997,880,744,1430,40][i]:
      Math.round([3590,850,860,900,930,1290,1520,40][i]+noise*120)
    ms+=pause
    for(let j=ch.start;j<ch.end;j++){
      ms+=j===ch.start?40:(length-40)/(ch.steps-1)
      events.push({ms,move:moves[j],frameMs:40})
    }
  }
  const duration=ms+151,phases=await analyze(target.initial,events,duration,'D')
  rows.push({...target,record_id:crypto.randomUUID(),num,mode:'standard',stopped_at:Date.now()+num,
    duration_ms:duration,tps:phases.tps,media:'released',analysis:'ready',result:{ok:true,events,phases}})
}
// 将第 60 把替换为随十字带入两对的真实手序，剩余两对照常参加统计。
const xxc=moves.slice(26,33).concat(moves.slice(39))
const initial=targetOf({},[...xxc].reverse().map(invert).join(' '))
const events=xxc.map((move,i)=>({move,ms:680+290*i}))
const duration=events.at(-1).ms+420
const phases=await analyze(initial.initial,events,duration,'D')
assert.equal(phases.chapters[0].name,'XXC')
Object.assign(rows[59],initial,{duration_ms:duration,tps:phases.tps,result:{ok:true,events,phases}})

await run('GodsEye-Wired-Blind.html',async page=>{
  await page.setViewport({width:1920,height:1080})
  const ready=async()=>{
    await page.waitForSelector('#engineStatus[data-state=ready]')
    await page.select('#practiceGroup','standard')
  }
  await ready()
  await page.evaluate(async rows=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('GodsEYE.modular.v1');r.onsuccess=()=>resolve(r.result)})
    const tx=db.transaction('rows','readwrite')
    for(const row of rows)tx.objectStore('rows').add(row)
    await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail})
    db.close()
  },rows)
  await page.reload()
  await ready()
  await page.waitForSelector('.score')
  await page.click('.score')
  const select='.phase-threshold'
  await page.waitForSelector(select)
  assert.deepEqual(await page.$eval(select,e=>[e.value,...Array.from(e.options,o=>o.value)]),['1','0.5','1','1.5','2','2.5','3'])
  const count=()=>page.$$eval('[data-deviation=fast],[data-deviation=slow]',list=>list.length)
  await page.waitForSelector('[data-pause="3"][data-deviation=slow]',{timeout:4000})
  assert(await page.$('[data-pause="4"][data-deviation=fast]'))
  assert(await page.$('.phase-row:nth-child(6) [data-deviation=fast]'))
  const player=await page.$('.model-view')
  const before=await count()
  await page.select(select,'3')
  assert(await count()<before)
  await page.select(select,'1')
  await page.click('#openAnalysis')
  await page.click('#statsTab')
  await page.waitForSelector('#bandChart .std-band')
  assert(await player.evaluate(e=>e.isConnected))
  assert.equal(await page.$eval('#phaseMetrics [data-key=f] td:nth-child(2)',e=>e.innerText),'242')
  for(const key of ['cross','cf'])assert.equal(await page.$eval('#phaseMetrics [data-key='+key+'] td:nth-child(2)',e=>e.innerText),'60')
  assert.equal(await page.$$eval('#phaseMetrics tr',l=>l.length),10)
  await page.click('#phaseMetrics [data-key=o] button')
  assert.match(await page.$eval('#bandName',n=>n.textContent),/OLL/)
  await page.click('[data-pause="3"]')
  await page.waitForSelector('#bandChart .band-reference')
  assert.match(await page.$eval('#bandReference',e=>e.innerText),/F2L 3 停滞 0.585/)
  assert.match(await page.$eval('#bandName',n=>n.textContent),/F2L 停滞/)
  assert(await page.$eval('#bandChart svg',root=>[...root.querySelectorAll('.std-band,.band-reference')].every(el=>{
    const b=el.getBBox()
    return b.y>=0&&b.y+b.height<=root.viewBox.baseVal.height
  })))
  await page.mouse.move(2,2)
  await page.screenshot({path:'assets/stats-wide.png'})
  await page.hover('[data-pause="3"]')
  await page.waitForSelector('.phase-compare:not([hidden])')
  assert.match(await page.$eval('.phase-compare',e=>e.innerText),/F2L 停滞/)
  await page.mouse.move(2,2)
  for(const width of [1420,1200]){
    await page.setViewport({width,height:960})
    await new Promise(r=>setTimeout(r,150))
    await page.screenshot({path:'assets/stats-'+width+'.png'})
    for(const sel of ['#analytics','#reviewDialog','.phase-panel','#phaseStats']){
      assert(await page.$eval(sel,e=>e.scrollWidth<=e.clientWidth+1),sel+' at '+width)
    }
  }
  await page.click('.score:nth-child(2)')
  await page.waitForFunction(()=>document.querySelector('#reviewTitle').innerText.includes('60'))
  assert(!await page.$('.band-reference'))
  await page.click('#trendTab')
  await page.waitForSelector('#totalChart svg',{visible:true})
  await page.click('#backTimer')
  await page.select(select,'2.5')
  await page.click('.score')
  await page.waitForFunction(()=>document.querySelector('#reviewTitle').innerText.includes('61'))
  assert.equal(await page.$eval(select,e=>e.value),'2.5')
  await page.reload()
  await ready()
  await page.waitForSelector('.score')
  await page.click('.score')
  await page.waitForSelector(select)
  assert.equal(await page.$eval(select,e=>e.value),'2.5')
  await page.click('.score:nth-child(2)')
  await page.waitForFunction(()=>document.querySelector('.chapter-title')?.textContent==='XXC')
  await page.hover('.phase-row:first-child .phase-value')
  assert.match(await page.$eval('.phase-compare',e=>e.innerText),/Cross \+ 2 × F2L 执行/)
  await page.setViewport({width:390,height:900})
  await page.waitForSelector('#reviewDialog:modal')
  await (await page.$('.phase-panel')).screenshot({path:'assets/stats-mobile.png'})
  assert(await page.$eval('.phase-panel',e=>e.scrollWidth<=e.clientWidth+1))
  console.log('PASS 10 metrics, rolling bands, thresholds, pause and execution highlights, dock and persistence')
})
