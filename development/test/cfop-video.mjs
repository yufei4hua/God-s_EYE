// npm run build:full && node tools/build-test-pages.mjs && node test/cfop-video.mjs
import {run} from './edge.mjs'
import {writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

await run('render.html',async page=>{
  const meta=await page.evaluate(()=>generate({rate:25,hold:5,yaw:-126,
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
  // 选手黄顶绿前，从左后方拍摄。旧“后”机位配置很容易错判为橙前。
  await page.select('#importSide','back')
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
  assert(events[0].ms< -200&&!row.dnf&&!row.prestart)
  assert.equal(info.searchWindow.offset,0)
  assert.equal(info.searchWindow.bufferMs,200)
  assert.equal(events[0].sec,events[0].frame/25)
  assert.equal(phases.spanMs,row.duration_ms)
  assert(phases.timed&&phases.executionTps>0)
  assert(phases.chapters.some(ch=>ch.steps&&events[ch.end-1].ms<=0))
  for(const ch of phases.chapters.filter(ch=>ch.steps)){
    assert(ch.pauseMs>=0)
    if(events[ch.end-1].ms<=0)assert(ch.ms===0&&ch.tps===null)
    else assert(ch.ms>0&&Number.isFinite(ch.tps))
  }
  await page.waitForSelector('.phase-table')
  assert.match(await page.$eval('#reviewHold',s=>s.options[0].text),/黄顶绿前/)
  assert.equal(await page.$$eval('.move:not(.setup-step)',nodes=>nodes.map(e=>e.innerText).join(' ')),meta.expected)
  // 读取浏览器合成后的画面，覆盖模型状态、渲染矩阵和画布。黄顶绿前时，左面应为红色。
  const canvas=await page.waitForSelector('.model-view canvas',{visible:true})
  const image=await canvas.screenshot({encoding:'base64'})
  const colors=await page.evaluate(async data=>{
    const img=new Image()
    img.src='data:image/png;base64,'+data
    await img.decode()
    const ctx=new OffscreenCanvas(img.width,img.height).getContext('2d')
    ctx.drawImage(img,0,0)
    return [[0,-.24],[-.185,.09],[.185,.09]].map(([x,y])=>
      Array.from(ctx.getImageData(img.width/2+x*img.height,(.5+y)*img.height,1,1).data).slice(0,3))
  },image)
  console.log('U/L/F centers',colors)
  const [u,l,f]=colors
  assert(u[0]>175&&u[1]>145&&u[2]<90)
  assert(l[0]>155&&l[1]<100&&l[2]<100)
  assert(f[0]<90&&f[1]>110&&f[1]>f[2])
  await page.screenshot({path:'assets/cfop-video.png'})
  // 手速带的零点为起表时刻，原片还包含观察期。
  await page.click('.model-tabs .mode button:first-child')
  const hit=await page.waitForSelector('.phase-hit',{visible:true})
  await hit.scrollIntoView()
  const b=await hit.boundingBox()
  await page.mouse.click(b.x+12,b.y+b.height/2)
  const expected=row.sync.start+row.duration_ms/2000
  for(const [selector,prop] of [['.watch .seek','value'],['.watch video','currentTime']]){
    const t=await page.$eval(selector,(el,key)=>Number(el[key]),prop)
    assert(Math.abs(t-expected)<.05,selector+' '+t+' vs '+expected)
  }
  console.log('PASS 25 FPS import, model, solver, recording and pre-start moves')
})
