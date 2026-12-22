// npm run build:full && node tools/build-test-pages.mjs && node test/cfop-video.mjs
import {run} from './edge.mjs'
import {writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

await run('render.html',async page=>{
  const meta=await page.evaluate(()=>generate({rate:25,hold:5,
    words:"D' R U R' L' U' L R' U R L U L' F R U R' U' F' R U R' U' R' F R2 U' R' U' R U R' F' U'"}))
  const data=await page.evaluate(()=>new Promise(resolve=>{
    const r=new FileReader()
    r.onload=()=>resolve(r.result.split(',')[1])
    r.readAsDataURL(movie.file)
  }))
  const file=resolve('assets/cfop25.mp4')
  writeFileSync(file,Buffer.from(data,'base64'))
  await page.goto(pathToFileURL(resolve(process.env.GE_HTML||'dist/GodsEYE.html')).href)
  await page.waitForSelector('#engineStatus[data-state=ready]',{timeout:32000})
  await page.select('#practiceGroup','standard')
  await page.waitForSelector('#importVideo:enabled')
  await page.click('#importVideo')
  await (await page.waitForSelector('#movieFile')).uploadFile(file)
  await page.waitForFunction(()=>document.querySelector('.input-preview').readyState>=1)
  await page.evaluate(meta=>{
    document.querySelector('#importScramble').value=meta.scramble
    document.querySelector('#importStart').value='1.400'
    document.querySelector('#importEnd').value=meta.at.toFixed(3)
  },meta)
  await page.click('#submitVideo')
  await page.waitForFunction(()=>document.querySelector('#manualStop')&&!document.querySelector('.score .busy'),{timeout:65000})
  const row=await page.evaluate(async()=>{
    const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
    const db=await read(indexedDB.open('GodsEYE.modular.v1'))
    const [row]=await read(db.transaction('rows').objectStore('rows').getAll())
    db.close()
    return row
  })
  const {events,info,phases,reason}=row.result
  console.log(row.analysis,row.stopCheck.status,info?.frames,info?.hz,events?.length,events?.[0],reason)
  assert.equal(row.analysis,'ready')
  assert.equal(row.media,'ready')
  assert.equal(row.initial,meta.initial)
  assert.equal(info.frames,meta.N)
  assert(Math.abs(info.hz-25)<.01)
  assert(events[0].ms<0&&!row.dnf&&!row.prestart)
  assert(phases.timed&&phases.executionTps>0)
  assert(phases.chapters.every(ch=>!ch.steps||ch.ms>0&&ch.pauseMs>=0&&Number.isFinite(ch.tps)))
  await page.waitForSelector('.phase-table')
  await page.screenshot({path:'assets/cfop-video.png'})
  console.log('PASS 25 FPS import, model, solver, recording and pre-start moves')
})
