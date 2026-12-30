// 构建完整版和测试页后运行。模拟 720p 摄像头，在导入解算期间连续完成两把。
import {readPose} from '../src/adapters/puzzles/333/vision/view-evidence.js'
import {clock} from '../src/station/timing.js'
import {run,pause} from './edge.mjs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

await run('render.html',async page=>{
  // GE_PLUS_TWO=1 保留末尾 U' 未做，验证连续两把实时判罚和计时器显示。
  const plusTwo=process.env.GE_PLUS_TWO==='1'
  const meta=await page.evaluate(cut=>generate({rate:29,hold:6,cut,
    words:"D' R U R' L' U' L R' U R L U L' F R U R' U' F' R U R' U' R' F R2 U' R' U' R U R' F' U'"}),plusTwo?33:null)
  const data=await page.evaluate(()=>new Promise(resolve=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.readAsDataURL(movie.file)
  }))
  const file=resolve('assets/live29.mp4')
  writeFileSync(file,Buffer.from(data,'base64'))
  // 可选压力测试只延迟观察期首批帧的确认，录像与后续手序仍完整采集。
  const skipReview=process.env.GE_SKIP_REVIEW==='1'
  const pressure=skipReview||process.env.GE_PRESSURE==='1'
  if(pressure)await page.evaluateOnNewDocument(()=>{
    window.Worker=class extends Worker{
      postMessage(msg,...rest){
        if(msg.type==='begin'&&!window.delayed){
          window.delayed=true
          const listener=this.onmessage
          const until=performance.now()+2200
          this.onmessage=e=>{
            const ms=until-performance.now()
            if(ms>0&&e.data.type==='done'&&e.data.id>msg.id)setTimeout(()=>listener(e),ms)
            else listener(e)
          }
        }
        return super.postMessage(msg,...rest)
      }
    }
  })
  // 从真实键盘事件独立记录起停时刻，核对补录不会延长成绩。
  await page.evaluateOnNewDocument(()=>{
    window.marks=[]
    for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
      if(e.code==='Space')marks.push([type,e.timeStamp])
    },true)
  })
  await page.goto(pathToFileURL(resolve(process.env.GE_HTML||'dist/GodsEYE.html')).href)
  await page.waitForSelector('#engineStatus[data-state=ready]',{timeout:32000})
  await page.select('#practiceGroup','standard')
  await page.evaluate(()=>{
    const input=document.createElement('input')
    input.id='fixture';input.type='file';input.hidden=true;document.body.append(input)
    const source=window.source=document.createElement('video')
    source.muted=true;source.playsInline=true
    const device={kind:'videoinput',deviceId:'fixture',label:'USB 测试视频'}
    navigator.mediaDevices.enumerateDevices=async()=>[device]
    navigator.mediaDevices.getUserMedia=async({video})=>{
      if(video.width.ideal!==1280||video.height.ideal!==720||video.frameRate.ideal!==29)throw Error('请求规格不匹配')
      const canvas=document.createElement('canvas')
      canvas.width=1280;canvas.height=720
      const ctx=canvas.getContext('2d',{alpha:false})
      const stream=canvas.captureStream(29)
      const track=stream.getVideoTracks()[0]
      const settings=track.getSettings()
      track.getSettings=()=>({...settings,frameRate:29,deviceId:device.deviceId})
      Object.defineProperty(track,'label',{value:device.label})
      const timer=setInterval(()=>{
        if(!stream.active){clearInterval(timer);return}
        ctx.drawImage(source,0,0,1280,720)
        ctx.fillRect(0,0,1,1)
      },15)
      return stream
    }
  })
  await (await page.$('#fixture')).uploadFile(file)
  await page.evaluate(()=>new Promise((resolve,reject)=>{
    source.onloadeddata=resolve;source.onerror=reject
    source.src=URL.createObjectURL(document.querySelector('#fixture').files[0])
  }))
  const button=async text=>assert(await page.evaluate(text=>{
    const b=[...document.querySelectorAll('button')].find(e=>e.offsetWidth&&e.innerText.trim()===text)
    if(b){b.click();return true}
  },text))
  await page.click('#usb')
  await page.waitForSelector('#connectExternal:enabled')
  assert.equal(await page.$eval('#usbFormat',e=>e.value),'1280x720x29')
  await page.click('#connectExternal')
  await page.waitForSelector('.camera-view',{timeout:8000})
  await button('返回计时器')
  await page.click('#importVideo')
  await (await page.waitForSelector('#movieFile')).uploadFile(file)
  await page.waitForFunction(()=>document.querySelector('.input-preview').readyState>=1)
  await page.$eval('#importScramble',(e,v)=>{e.value=v},meta.scramble)
  await page.click('#submitVideo')
  await page.waitForSelector('#reviewDialog.review[open] .review-alerts')
  await page.click('#reviewDismiss')
  await page.waitForSelector('#reviewDialog:not([open])')
  const space=()=>page.keyboard.press('Space')
  const tracking=()=>page.waitForSelector('#verification[data-status=tracking]:not([hidden])')
  await page.click('#track')
  await tracking()
  await page.click('#next')
  await tracking()
  await space()
  await page.keyboard.press('Escape')
  await tracking()
  const measured=[]
  for(let i=0;i<2;i++){
    await page.click('#paste')
    await page.$eval('#content textarea',(t,s)=>{t.value=s},meta.scramble)
    await button('应用打乱')
    await page.evaluate(()=>{source.pause();source.currentTime=0})
    await pause(90)
    await space()
    assert.equal(await page.$eval('body',e=>e.dataset.phase),'inspection')
    if(!i)assert(await page.$('.score .busy'))
    await page.waitForFunction(()=>/录像与识别中|识别积压/.test(document.querySelector('#captureHint').innerText),{timeout:5000})
    if(pressure&&!i)await page.waitForFunction(()=>document.querySelector('#captureHint').innerText.includes('已跳过'),{timeout:5000})
    await pause(pressure&&!i?2500:550)
    await page.keyboard.press('Space',{delay:240})
    await page.evaluate(()=>source.play())
    if(!i)await page.screenshot({path:'assets/live29.png'})
    await page.waitForFunction(t=>source.currentTime>=t,{polling:10,timeout:16000},meta.at)
    console.log('before stop',await page.$eval('#captureHint',e=>e.innerText))
    await space()
    measured.push(await page.evaluate(()=>{
      const [[up,a],[down,b]]=marks.slice(-3,-1)
      if(up!=='keyup'||down!=='keydown')throw Error('起停按键顺序异常')
      return {duration:b-a,stop:performance.timeOrigin+b}
    }))
    await space() // 拍表时误触，仍应正常收尾并入库
    assert.equal(await page.$eval('body',e=>e.dataset.phase),'idle')
    await pause(1050)
    assert.equal(await page.$eval('#track',b=>b.getAttribute('aria-pressed')),'true')
    if(skipReview&&!i){
      await page.waitForSelector('#reviewDialog .review-alerts .skip-solve',{visible:true})
      await page.click('#reviewDialog .review-alerts .skip-solve')
      await page.waitForFunction(()=>document.querySelector('.review-alerts').innerText.includes('已跳过原片复查'))
    }
  }
  await page.waitForFunction(()=>document.querySelectorAll('.score').length===3&&!document.querySelector('.score .busy'),{timeout:90000})
  await tracking()
  await page.click('#track')
  assert(await page.$eval('#verification',e=>e.hidden))
  await pause(500)
  const rows=await page.evaluate(async()=>{
    const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
    const db=await read(indexedDB.open('GodsEYE.modular.v1'))
    const rows=await read(db.transaction('rows').objectStore('rows').getAll())
    db.close()
    return rows.sort((a,b)=>a.num-b.num)
  })
  console.table(rows.map(({result:r,media,num})=>({num,media,ok:r.ok,mode:r.info?.source,
    provider:r.info?.provider,frames:r.info?.frames,hz:r.info?.hz.toFixed(1),drops:r.info?.drops,
    note:r.fallback||r.reason||r.info?.parallelIssue,parallel:r.info?.parallelFrames,tracking:Math.round(r.info?.tracking),inference:Math.round(r.info?.inference),steps:r.events?.length,feedback:Math.round(r.feedback||0)})))
  for(const [i,row] of rows.entries()){
    assert.equal(row.initial,meta.initial)
    assert.equal(row.media,'ready')
    const range=row.result.info.searchWindow
    if(i){
      assert.equal(row.duration_ms,measured[i-1].duration)
      assert.equal(row.stopped_at,measured[i-1].stop)
      assert.equal(row.sync.tailMs,600)
      const stop=row.sync.start+row.duration_ms/1000
      assert(row.videoHealth.seconds-stop>.45,'录像补录不足 '+(row.videoHealth.seconds-stop))
      assert(row.result.info.videoSeconds-stop>.45,'实时推理缺少补录帧')
      assert.equal(row.stopCheck.slack,160)
      assert.equal(range.bufferMs,200)
      assert(range.offset>0)
      const poses=readPose(row.result.viewTrace)
      assert(poses[0].t>=row.sync.start-.20001)
      for(const e of row.result.events){
        assert(Math.abs(poses[e.frame-range.offset].t-e.sec)<.00001)
        assert(Math.abs(e.ms-(e.sec-row.sync.start)*1000)<.001)
      }
    }else assert.equal(range,undefined)
    if(plusTwo){
      assert.equal(row.stopCheck.status,'plus2')
      assert(!row.dnf&&row.result.ok)
      assert.equal(row.result.events.length,33)
      assert.equal(row.result.phases.htm,33)
      assert.equal(row.result.phases.unfinished.missing,"D'")
      assert.equal(row.result.info.source,i?'live':'file')
      assert(row.result.info.search>0)
      assert.equal(!!row.estimated,i===0)
      continue
    }
    assert(row.result.ok)
    assert.equal(row.result.info.source,i?'live':'file')
    if(i)assert(row.result.feedback>0&&row.result.events.length===34)
  }
  if(plusTwo){
    const value=clock(rows.at(-1).duration_ms+2000)
    assert.equal(await page.$eval('#digits',e=>e.getAttribute('aria-label')),value)
    assert.equal(await page.$eval('.score .value',e=>e.innerText),value)
    assert.match(await page.$eval('#captureHint',e=>e.innerText),/停表 \+2 秒/)
    await page.waitForSelector('.model-view canvas',{visible:true})
    await page.evaluate(()=>[...document.querySelectorAll('.move')].at(-1).click())
    await page.waitForFunction(()=>document.querySelector('.model-caption strong').textContent.includes('+2'))
    await page.screenshot({path:'assets/live-plus-two.png'})
    console.log('PASS two live +2 results, timer and review')
    return
  }
  await page.waitForSelector('.review-open #reviewDialog[open] .model-view:not([hidden]) canvas')
  assert.match(await page.$eval('#reviewTitle',e=>e.textContent),/第 3 把/)
  assert.equal(await page.$eval('.model-view',e=>e.dataset.frontSlot),'LF')
  assert.equal(await page.$eval('.model-tabs .mode [aria-pressed=true]',e=>e.innerText),'模型魔方')
  for(const width of [1200,1420,1920]){
    await page.setViewport({width,height:width===1200?720:960})
    await pause(120)
    await page.screenshot({path:'assets/live-dock-'+width+'.png'})
    for(const sel of ['body','#reviewDialog','.practice','.phase-table','.bottom']){
      assert(await page.$eval(sel,e=>e.scrollWidth<=e.clientWidth+1),sel+' overflow at '+width)
    }
  }
  await page.click('.move:last-child')
  const canvas=await page.$('.model-view canvas')
  const step=await page.$eval('.model-view',e=>e.dataset.step)
  for(const button of ['#settings','#usb']){
    await page.click(button)
    await page.waitForSelector('#dialog:modal')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Escape')
    await page.waitForSelector('#dialog:not([open])')
    assert(await canvas.evaluate(e=>e.isConnected))
    assert.equal(await page.$eval('.model-view',e=>e.dataset.step),step)
  }
  await page.click('#openAnalysis')
  await page.waitForSelector('#analytics:not([hidden])')
  assert(await canvas.evaluate(e=>e.isConnected))
  await page.screenshot({path:'assets/review-analysis.png'})
  await page.click('#backTimer')
  await page.click('.chapter')
  await page.click('.model-tabs .mode button:first-child')
  await page.waitForSelector('.screen:not([hidden]) video')
  await page.click('.model-tabs .mode button:nth-child(2)')
  await page.waitForSelector('#reviewSide')
  const before=await page.$('.model-view')
  await page.select('#reviewSide','backLeft')
  await page.waitForFunction(old=>!old.isConnected,{},before)
  assert.equal(await page.$eval('#reviewSide',e=>e.value),'backLeft')
  assert.equal(await page.$eval('.model-view',e=>e.dataset.frontSlot),'LF')
  assert.equal(await page.$eval('.model-view',e=>Number(e.dataset.step)),await page.$$eval('.setup-step',s=>s.length))
  await page.click('[aria-label="重置视角"]')
  await page.screenshot({path:'assets/live-back-left.png'})
  await page.waitForSelector('.source-info summary')
  await page.click('.source-info summary')
  await page.waitForSelector('.source-info[open]')
  assert.match(await page.$eval('.source-info',e=>e.innerText),/收尾积压/)
  await page.$eval('.source-info',e=>e.scrollIntoView({block:'end'}))
  await page.screenshot({path:'assets/live29-details.png'})
  if(pressure)assert(rows[1].result.reviewRequested)
  if(skipReview)assert(rows[1].result.backgroundReview.skipped)
  if(rows.some(row=>row.result.reviewRequested)){
    await page.waitForFunction(async()=>{
      const read=q=>new Promise((resolve,reject)=>{q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
      const db=await read(indexedDB.open('GodsEYE.modular.v1'))
      const rows=await read(db.transaction('rows').objectStore('rows').getAll())
      db.close()
      return rows.every(r=>!r.result?.reviewRequested||r.result.backgroundReview&&r.result.info.source==='live'&&r.analysis==='ready')
    },{timeout:100000,polling:700})
    console.log('PASS background review preserved the live solves')
  }
})
