// 构造旧版已分段的成绩，复盘时重算观察步，不回写数据库。
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {run} from './edge.mjs'
import {targetOf} from '../src/core/projects.js'
import {analyze} from '../src/adapters/puzzles/333/review/phases.js'
import {timePhases} from '../src/adapters/puzzles/333/review/phase-timing.js'
import {invert} from '../src/adapters/puzzles/333/blind/bld-cube.js'

globalThis.GE_PHASES=JSON.parse(readFileSync(new URL('../src/data/phases.json',import.meta.url)))
const moves=("D' U U' R U R' U U U U L' U' L U' U' U' U' R' U R U U2 U L U L' "+
  "U2 U' U' F R U R' U' F' U U' R U R' U' R' F R2 U' R' U' R U R' F' U'").split(' ')
const target=targetOf({},[...moves].reverse().map(invert).join(' '))
const events=moves.map((move,i)=>({move,ms:200*(i+1)}))
const current=await analyze(target.initial,events,10600,'D')
const phases=timePhases(current,events.map(({ms})=>({ms})),10600,25)
delete phases.executionSteps
for(const ch of phases.chapters)delete ch.observationEnds
const legacy={...target,num:1,record_id:crypto.randomUUID(),mode:'standard',stopped_at:Date.now(),
  analysis:'ready',media:'released',duration_ms:10600,sync:{start:0},tps:phases.tps,result:{events,phases,ok:true}}

await run('GodsEye-Wired-Blind.html',async page=>{
  await page.setViewport({width:2200,height:1150})
  await page.waitForSelector('#engineStatus[data-state=ready]')
  const record=async write=>page.evaluate(async({row,write})=>{
    const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
    const db=await read(indexedDB.open('GodsEYE.modular.v1'))
    const rows=db.transaction('rows',write?'readwrite':'readonly').objectStore('rows')
    if(write)await read(rows.add(row))
    const result=await read(rows.get(row.record_id))
    db.close()
    return result.result.phases
  },{row:legacy,write})
  await record(true)
  await page.reload()
  await page.waitForSelector('#engineStatus[data-state=ready]')
  await page.select('#practiceGroup','standard')
  await page.waitForSelector('.score')
  await page.click('.score')
  await page.waitForSelector('.phase-hit',{visible:true})
  const ticks=await page.$$eval('.observation-step',list=>list.map(el=>{
    const y=el.y1.baseVal.value
    const bands=el.parentNode.querySelectorAll('rect[fill="#fae4e5"]')
    return [...bands].some(r=>y>=r.y.baseVal.value&&y<=r.y.baseVal.value+r.height.baseVal.value)
  }))
  assert.equal(ticks.length,12)
  assert(ticks.every(Boolean))
  assert.deepEqual(await page.$$eval('.phase-summary strong',list=>list.map(e=>e.textContent)),['10.600','6.720','3.680','5.95'])
  assert.deepEqual(await page.$eval('.phase-row:nth-child(2)',tr=>[...tr.cells].slice(1).map(e=>e.innerText)),
    ['0.360','0.640','5','6.25'])
  assert.equal(await page.$$eval('.move',els=>els.map(e=>e.innerText).join(' ')),moves.join(' '))
  await page.click('.phase-row:nth-child(2) .chapter')
  await page.click('.watch [aria-label="下一步"]')
  assert.equal(await page.$eval('.watch .seek',e=>Number(e.value)),.4)
  assert.equal(await page.$eval('.move.current',e=>e.innerText),'U')
  await (await page.$('.split')).screenshot({path:'assets/cfop-observation.png'})
  assert.deepEqual(await record(false),phases)
  console.log('PASS 52 HTM, 12 observation ticks, 40 execution moves, preserved legacy phases and step replay')
})
