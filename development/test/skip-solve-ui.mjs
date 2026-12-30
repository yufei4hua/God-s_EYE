// 在完整离线页面上模拟实时首遍失败，保留真实录像、离线推理和存储流程。
import assert from 'node:assert/strict'
import {run,pause} from './edge.mjs'
import {parseBackup} from '../src/storage/archive.js'

await run('GodsEye-Wired-Blind.html',async page=>{
  await page.evaluateOnNewDocument(()=>{
    window.stops=0
    window.Worker=class extends Worker{
      postMessage(msg,...args){
        if(msg.type==='end'){
          const cb=this.onmessage
          this.onmessage=e=>{
            if(e.data.id!==msg.id)return cb(e)
            this.onmessage=cb
            cb({data:{id:msg.id,type:'error',message:'模拟遮挡'}})
          }
        }
        if(msg.type==='video'){
          this.offline=true
          const cb=this.onmessage
          // 固定在复查阶段，防止较快设备先于测试点击完成解算。
          this.onmessage=e=>{
            if(e.data.type==='progress')cb({data:{...e.data,label:'复查 · 定位整段轨迹'}})
          }
        }
        super.postMessage(msg,...args)
      }
      terminate(){
        if(this.offline)window.stops++
        super.terminate()
      }
    }
  })
  await page.reload()
  const wait=selector=>page.waitForSelector(selector,{visible:true,timeout:15000})
  const press=delay=>page.keyboard.press('Space',{delay})
  const clickName=name=>page.evaluate(name=>{
    const button=[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&b.innerText.trim()===name)
    if(!button)throw Error('找不到 '+name)
    button.click()
  },name)
  const read=()=>page.evaluate(async()=>{
    const get=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})
    const db=await get(indexedDB.open('GodsEYE.modular.v1'))
    const rows=await get(db.transaction('rows').objectStore('rows').getAll())
    for(const r of rows)r.size=(await get(db.transaction('media').objectStore('media').get(r.record_id)))?.size
    db.close()
    return rows.sort((a,b)=>a.num-b.num)
  })
  await wait('#practiceGroup:enabled')
  await page.select('#practiceGroup','standard')
  await wait('#engineStatus[data-state=ready]')
  await page.click('#usb')
  await page.waitForSelector('#cameraList option')
  await clickName('连接所选相机')
  await wait('.camera-view')
  await clickName('返回计时器')
  await page.click('#track')
  await press()
  await pause(450)
  assert(await page.$eval('#skipSolve',b=>b.hidden))
  await press(255)
  await wait('body[data-phase=running]')
  await pause(1200)
  await press()
  const time=await page.$eval('#digits',e=>e.getAttribute('aria-label'))
  assert(await page.$eval('#skipSolve',b=>b.hidden))
  await wait('#skipSolve')
  await wait('#reviewDialog .skip-solve')
  await page.waitForFunction(()=>document.querySelector('#captureHint').innerText.includes('复查'))
  await page.screenshot({path:'assets/skip-solve.png'})
  const [before]=await read()
  const timeout=process.env.GE_TIMEOUT==='1'
  await page.click('#reviewDismiss')
  if(!timeout)await page.click('#skipSolve')
  await page.waitForFunction(label=>document.querySelector('.score .badge').innerText===label,
    {timeout:35000},timeout?'解算超时':'已跳过')
  if(timeout){
    const elapsed=await page.evaluate(()=>performance.timeOrigin+performance.now())-before.stopped_at
    console.log('自动解算截止',Math.round(elapsed),'ms')
    assert(elapsed>=29950&&elapsed<32000)
  }
  await wait('#verification[data-status=tracking]')
  assert.equal(await page.evaluate(()=>window.stops),1)
  assert.equal(await page.$eval('body',e=>e.dataset.phase),'idle')
  assert.equal(await page.$eval('#digits',e=>e.getAttribute('aria-label')),time)
  assert(await page.$eval('#skipSolve',b=>b.hidden))
  const [row]=await read()
  assert.equal(row.duration_ms,before.duration_ms)
  assert.equal(row.scramble,before.scramble)
  assert.equal(row.analysis,'skipped')
  assert.equal(row.stopCheck.status,'assumed')
  assert(!row.dnf&&!row.wrong&&row.size>0&&row.media==='ready')
  const [copy]=await parseBackup(JSON.stringify({version:1,records:[row]}))
  assert.equal(copy.analysis,'skipped')
  assert.equal(!!copy.solveTimedOut,timeout)
  await page.click('.score')
  await wait('.record-tools')
  await clickName('重新解算')
  await wait('#reviewDialog .skip-solve')
  await page.waitForFunction(()=>document.querySelector('#captureHint').innerText.includes('复查'))
  if(timeout){
    await pause(31000)
    assert.equal(await page.evaluate(()=>window.stops),1)
    assert(await page.$('#reviewDialog .skip-solve'))
  }
  await page.click('#reviewDialog .skip-solve')
  await wait('.record-tools')
  assert.equal(await page.evaluate(()=>window.stops),2)
  assert.deepEqual((await read())[0],row)
  await press()
  await wait('body[data-phase=inspection]')
  await page.keyboard.press('Escape')
  console.log('PASS 跳过录像复查、复盘重算中止、保留原计时和录像、恢复跟踪与下一把')
})
