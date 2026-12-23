// npm run build:full && node tools/build-test-pages.mjs && node test/plus-two-ui.mjs
import {run} from './edge.mjs'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {defaultScheme,walk} from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {clock} from '../src/station/timing.js'

await run('render.html',async page=>{
  const movies=[]
  for(const [suffix,rate,status] of [['U',25,'plus2'],['U2',29,'plus2'],['L',25,'plus2'],['R U',29,'unsolved']]){
    const meta=await page.evaluate(async({rate,suffix})=>{
      const meta=await generate({rate,hold:4,yaw:-126,words:"D' R U R' L' U' L "+suffix,cut:7})
      const reader=new FileReader()
      const data=await new Promise(resolve=>{
        reader.onload=()=>resolve(reader.result.split(',')[1])
        reader.readAsDataURL(movie.file)
      })
      return {...meta,data}
    },{rate,suffix})
    const file=resolve('assets/stop-'+suffix.replace(' ','')+'.mp4')
    writeFileSync(file,Buffer.from(meta.data,'base64'))
    movies.push({file,status,suffix,expected:meta.expected,at:meta.at,scramble:meta.scramble})
  }
  await page.goto(pathToFileURL(resolve(process.env.GE_HTML||'dist/GodsEYE.html')).href)
  await page.waitForSelector('#engineStatus[data-state=ready]',{timeout:32000})
  await page.select('#practiceGroup','standard')
  for(const [index,meta] of movies.entries()){
    await page.waitForSelector('#importVideo:enabled')
    await page.click('#importVideo')
    await (await page.waitForSelector('#movieFile')).uploadFile(meta.file)
    await page.waitForFunction(()=>document.querySelector('.input-preview').readyState>=1)
    await page.evaluate(meta=>{
      document.querySelector('#importScramble').value=meta.scramble
      document.querySelector('#importStart').value='0.500'
      document.querySelector('#importEnd').value=meta.at.toFixed(3)
    },meta)
    await page.click('#submitVideo')
    await page.waitForFunction(count=>document.querySelectorAll('.score').length===count&&
      document.querySelector('#manualStop')&&!document.querySelector('.score .busy'),{timeout:65000},index+1)
    const row=await page.evaluate(async()=>{
      const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
      const db=await read(indexedDB.open('GodsEYE.modular.v1'))
      const rows=await read(db.transaction('rows').objectStore('rows').getAll())
      db.close()
      return rows.sort((a,b)=>b.num-a.num)[0]
    })
    console.log(meta.file,row.stopCheck,row.duration_ms,await page.$eval('.score',s=>s.innerText))
    assert.equal(row.stopCheck.status,meta.status)
    assert.equal(row.media,'ready')
    console.log(row.result.reason,row.result.method,row.result.attempts,row.result.events?.map(e=>e.move))
    if(row.dnf)assert.equal(row.result.info.search,0)
    assert.equal(!!row.dnf,meta.status==='unsolved')
    const value=clock(row.duration_ms+2000)
    if(!row.dnf){
      assert.equal(await page.$eval('.score .value',s=>s.innerText),value)
      assert.equal(await page.$eval('.record-info strong',s=>s.innerText),value)
      assert((await page.$eval('.review-alerts',s=>s.innerText)).includes(
        '原计时 '+clock(row.duration_ms)+' + 2.000 = '+value))
      assert.equal(row.analysis,'ready')
      assert(row.result.ok&&row.result.phases.unfinished)
      const path=walk(row.initial,row.result.events,defaultScheme())
      assert.equal(path.final,row.result.final)
      assert.equal(path.steps.map(e=>e.display).join(' '),meta.expected)
      assert.equal(row.result.phases.htm,7)
      assert.equal(row.tps,7000/row.duration_ms)
      const raw=(row.duration_ms/1000).toFixed(3)
      assert.equal(await page.$eval('.phase-summary strong',e=>e.textContent),raw)
      assert.equal(await page.$eval('.phase-hit',e=>e.getAttribute('aria-valuemax')),raw)
      await page.waitForSelector('.model-view canvas',{visible:true})
      await page.evaluate(()=>[...document.querySelectorAll('.move')].at(-1).click())
      await page.waitForFunction(()=>!document.querySelector('.model-view').dataset.turn)
      assert.equal(await page.$eval('.model-caption strong',e=>e.innerText),'还差 '+meta.suffix+' · +2')
      assert.match(await page.$eval('.phase-table',t=>t.innerText),/未完成/)
      await page.screenshot({path:'assets/plus-two.png'})
    }else{
      await page.click('#manualPlusTwo')
      await page.waitForFunction(v=>document.querySelector('.score .value').textContent===v,{timeout:5000},value)
      await page.waitForFunction(()=>document.querySelector('#manualStop')?.innerText==='撤销手动核验')
      await page.click('#manualStop')
      await page.waitForFunction(()=>document.querySelector('.score .value').textContent==='DNF')
    }
  }
  // 在隔离的浏览器中模拟旧版只存 +2 判定和录像、没有手序的一把。
  await page.evaluate(async()=>{
    const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
    const db=await read(indexedDB.open('GodsEYE.modular.v1'))
    const rows=db.transaction('rows','readwrite').objectStore('rows')
    const row=(await read(rows.getAll())).find(r=>r.num===1)
    await read(rows.put({...row,analysis:'skipped',tps:null,result:{ok:false},stopCheck:{status:'plus2'}}))
    db.close()
  })
  await page.reload()
  await page.waitForSelector('.score.dnf')
  assert.deepEqual(await page.$$eval('.score .badge',nodes=>nodes.map(el=>el.innerText)),['未复原','+2','+2','+2'])
  await page.waitForSelector('#engineStatus[data-state=ready]')
  await page.evaluate(()=>[...document.querySelectorAll('.score')].at(-1).click())
  await page.waitForSelector('.record-tools')
  assert.equal(await page.$('.model-view'),null)
  await page.evaluate(()=>[...document.querySelectorAll('.record-tools button')].find(b=>b.innerText==='重新解算').click())
  await page.waitForSelector('.model-view canvas',{visible:true,timeout:60000})
  await page.evaluate(()=>[...document.querySelectorAll('.move')].at(-1).click())
  assert.equal(await page.$eval('.model-caption strong',e=>e.innerText),'还差 U · +2')
  await page.click('#exportModel')
  await page.waitForSelector('#exportFormat')
  console.log('PASS +2 replay and DNF, 25/29 FPS, manual correction, undo, legacy reanalysis and export panel')
})
