// 构造旧版观察期误识别记录，确认读取修正不改写 IndexedDB。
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
const events=['F',"F'",...moves].map((move,i)=>{
  const ms=i===0?-4553:i===1?-2500:(i-1)*220
  return {ms,sec:9.4+ms/1000,frameMs:40,move}
})
const phases=await analyze(target.initial,events,13630,'D')
phases.spanMs=18223
const id=crypto.randomUUID()
const legacy={...target,num:147,record_id:id,mode:'standard',stopped_at:Date.now(),analysis:'ready',media:'released',
  duration_ms:13630,inspection_ms:9400,sync:{start:9.4},tps:62000/13630,result:{events,phases,ok:true}}
await run('GodsEye-Wired-Blind.html',async page=>{
  await page.waitForSelector('#engineStatus[data-state=ready]')
  const record=async row=>page.evaluate(async({row,id})=>{
    const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
    const db=await read(indexedDB.open('GodsEYE.modular.v1'))
    const store=db.transaction('rows',row?'readwrite':'readonly').objectStore('rows')
    if(row)await read(store.add(row))
    const result=await read(store.get(id))
    db.close()
    return result
  },{row,id})
  await record(legacy)
  await page.reload()
  await page.waitForSelector('#engineStatus[data-state=ready]')
  await page.select('#practiceGroup','standard')
  await page.waitForSelector('.score')
  await page.click('.score')
  await page.waitForSelector('.phase-table')
  assert.match(await page.$eval('.record-info',e=>e.innerText),/60 HTM/)
  assert.match(await page.$eval('.review-alerts',e=>e.innerText),/相互抵消的 2 步/)
  assert.equal(await page.$eval('.score .value',e=>e.innerText),'13.630')
  assert.equal(await page.$eval('.score .badge',e=>e.innerText),'4.40 TPS')
  assert.equal(await page.$$eval('.move',els=>els.length),60)
  assert.equal(await page.$eval('.phase-table tfoot td:last-child',e=>e.textContent),'13.630')
  await page.$eval('.phase-table',t=>t.scrollIntoView({block:'center'}))
  await page.screenshot({path:'assets/inspection-history.png'})
  await page.setViewport({width:1920,height:1080})
  await page.waitForFunction(()=>document.querySelector('.phase-hit')?.clientHeight>100)
  await page.$eval('.cfop-replay',t=>t.scrollIntoView({block:'center'}))
  await (await page.$('#reviewDialog')).screenshot({path:'assets/cfop-dock.png'})
  const grip=await (await page.$('#reviewGrip')).boundingBox()
  await page.mouse.move(grip.x+5,grip.y+120)
  await page.mouse.down()
  for(const delta of [290,-220]){
    await page.mouse.move(grip.x+5+delta,grip.y+120,{steps:5})
    await page.waitForFunction(stacked=>{
      const watch=document.querySelector('.watch').getBoundingClientRect()
      const split=document.querySelector('.split').getBoundingClientRect()
      const height=selector=>document.querySelector(selector).getBoundingClientRect().height
      return (stacked?split.top>=watch.bottom:Math.abs(watch.width/(watch.width+split.width)-.4)<.005)
        &&Math.abs(height('.phase-hit')+8-height('.phase-table tbody'))<1
    },{timeout:3000},delta>0)
  }
  await page.mouse.up()
  const saved=await record(null)
  assert.equal(saved.result.phases.spanMs,18223)
  assert.equal(saved.result.events.length,62)
  console.log('PASS legacy history: 62 -> 60 HTM, 18.223 -> 13.630, original row preserved')
})
