// node test/op-camera.mjs             真实页面验收，需先由 build:full 生成 dist/GodsEYE.html
// node test/op-camera.mjs fixed       同一流程，改用产品的固定取景作对照
// node test/op-camera.mjs model      只核对测试侧的题目识别与手序换算
// node test/op-camera.mjs calibrate   合成画面经真实 A 模型和 WASM，结果写 assets/op-calibration.json
import {run,pause} from './edge.mjs'
import {bundle} from '../tools/bundle.mjs'
import {buildFormulas} from '../tools/formulas.mjs'
import {createCube} from '../src/core/cube.js'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const cube=createCube({order:3,length:20})
const play=(state,text)=>text.split(' ').filter(Boolean).reduce(cube.apply,state)
const fixture=await bundle('test/op-camera-fixture.js')

async function calibrate(page){
  await page.addScriptTag({content:fixture})
  // 复原、黄顶 PLL、黄顶 OLL、全打乱。动作按固定白顶绿前色轴，黄层为 D。
  const states=[cube.home,play(cube.home,"L D L' D' L' F L2 D' L' D' L D L' F'"),
    play(cube.home,"F L D L' D' F'"),play(cube.home,"R U2 F' L D2 B R' U F2 L' D B2")]
  const poses=[]
  for(const pitch of [-50,-31,0,20,31,45,60])for(let yaw=0;yaw<360;yaw+=30)poses.push({yaw,pitch,scale:.8})
  for(const scale of [.5,.66,1,1.2])for(const yaw of [33,213])poses.push({yaw,pitch:31,scale})
  const {meta,rows}=await page.evaluate(o=>opFixture.calibrate(o),{states,poses})
  writeFileSync('assets/op-calibration.json',JSON.stringify({meta,rows}))
  const lines=['OP 合成画面校准 · 真实 A.onnx + engine.wasm · '+JSON.stringify(meta),
    '四种局面（复原/PLL/OLL/打乱），每姿态连续 4 帧，下列统计取第 2–4 帧。',
    '有格=grid 非空；定向=至少两中心且 orient() 唯一；可信格=max>=.35 且占比>=.70，含中心。',
    'yaw 正向露出右侧；pitch 正为俯视（黄顶），负为仰视（白底）。','',
    'pitch yaw scale | 有格 定向 平均可信格 错色格/总可信格 | 错例']
  const late=rows.filter(r=>r.n>0)
  for(const p of poses){
    const set=late.filter(r=>r.yaw===p.yaw&&r.pitch===p.pitch&&r.scale===p.scale)
    const pct=f=>(100*set.filter(f).length/set.length).toFixed(0)+'%'
    const on=set.filter(r=>r.oriented),seen=on.reduce((s,r)=>s+r.seen,0),wrong=on.flatMap(r=>r.wrong)
    lines.push([p.pitch,p.yaw,p.scale].map(v=>String(v).padStart(4)).join(' ')+' | '+
      pct(r=>r.grid).padStart(4)+' '+pct(r=>r.oriented).padStart(4)+' '+(on.length?seen/on.length:0).toFixed(1).padStart(5)+
      ' '+wrong.length+'/'+seen+' | '+[...new Set(wrong)].slice(0,5).join(' '))
  }
  const time=late.map(r=>r.ms).sort((a,b)=>a-b)
  lines.push('','单帧耗时 ms 中位 '+time[time.length>>1]+' / P95 '+time[Math.floor(time.length*.95)],
    'stamp 原样返回 '+rows.every(r=>r.stampEcho)+'；非空 grid 均为 324 '+rows.every(r=>!r.grid||r.length===324),
    '首帧有格 '+rows.filter(r=>!r.n&&r.grid).length+'/'+rows.filter(r=>!r.n).length)
  // op-calibration.txt 含人工结论，重跑只更新数据表。
  writeFileSync('assets/op-calibration-table.txt',lines.join('\n')+'\n')
  console.log(lines.join('\n'))
  assert(rows.some(r=>r.oriented),'没有一个姿态可用')
}

globalThis.GE_PHASES=JSON.parse(readFileSync('src/data/phases.json'))
const library=globalThis.GE_FORMULAS=buildFormulas()
const {fixedMoves,startOf,applyTurns}=await import('../src/adapters/puzzles/333/review/formula-math.js')

// 测试侧独立换算，不调用 judge.js。黄顶绿前相对白顶绿前为 z2。
const z2={U:'D',D:'U',R:'L',L:'R',F:'F',B:'B'}
const perform=(physical,alg)=>fixedMoves(alg).reduce((s,m)=>cube.apply(s,z2[m[0]]+m.slice(1)),physical)
const auf=['','U','U2',"U'"]
const banks=Object.fromEntries(['OLL','PLL'].map(mode=>[mode,library[mode].filter(q=>!q.skip&&q.methods?.length)
  .flatMap(({id,name,methods})=>auf.map(pre=>{
    const alg=(pre+' '+methods[0].alg).trim()
    return {id,name,alg,state:startOf(alg)}
  }))]))
// 顶视图 21 格，依次为顶面、后、右、前、左。OLL 只区分是否为黄色。
const shown=[0,1,2,3,4,5,6,7,8,47,46,45,11,10,9,18,19,20,36,37,38]
const look=(state,mode)=>shown.map(i=>mode==='OLL'?(state[i]==='U'?'U':'-'):state[i]).join('')
const solves=(state,alg,mode)=>{
  const end=applyTurns(state,fixedMoves(alg))
  // OLL 也要求前两层完整。
  if(![...'RFLB'].every(f=>{const k=9*'URFDLB'.indexOf(f);return end.slice(k+3,k+9)===f.repeat(6)})||end.slice(27,36)!=='D'.repeat(9))return false
  if(mode==='OLL')return end.startsWith('UUUUUUUUU')
  return auf.some(m=>applyTurns(end,m?[m]:[])===cube.home)
}
function verifyModel(){
  for(const mode of ['OLL','PLL']){
    const groups=new Map()
    for(const q of banks[mode]){
      assert(solves(q.state,q.alg,mode),mode+' '+q.name)
      const key=look(q.state,mode)
      if(!groups.has(key))groups.set(key,new Set())
      groups.get(key).add(q.id)
      // 从复原和非复原实体执行都不能破坏白底两层。
      for(const pre of ['',"R U R' U R U2 R'"]){
        const p=perform(pre?perform(cube.home,pre):cube.home,q.alg)
        assert.equal(p.slice(0,9),'UUUUUUUUU')
        for(const f of 'RFLB'){
          const k=9*'URFDLB'.indexOf(f)
          assert.equal(p.slice(k,k+6),f.repeat(6),mode+' '+q.name)
        }
      }
    }
    for(const [key,ids] of groups)assert.equal(ids.size,1,mode+' 题面不唯一 '+key+' '+[...ids])
    console.log(mode,'题面',groups.size,'对应局面',new Set(banks[mode].map(q=>q.id)).size)
  }
}

// 从用户实际看到的五个面读取贴纸颜色，同时确认末层投影没有被前景遮住。
async function readQuestion(page,mode){
  const patches=await page.$$eval('#opQuestion .op-cube [data-face]',panels=>
    panels.filter(p=>p.closest('.op-projections')||'UFR'.includes(p.dataset.face))
    .map(p=>[p.dataset.face,...Array.from(p.children,e=>{
      const r=e.getBoundingClientRect()
      if(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)!==e)return null
      return '#'+e.style.backgroundColor.match(/[0-9]+/g).map(n=>Number(n).toString(16).padStart(2,'0')).join('')
    })]))
  const color={'#ffda32':'U','#ff851c':'R','#13a977':'F','#f6f7fa':'D','#e43846':'L','#277aea':'B'}
  const cells=Array(54).fill('-')
  assert.equal(patches.length,5)
  for(const [face,...tiles] of patches){
    assert.equal(tiles.length,9)
    for(const [i,tile] of tiles.entries()){
      if(i<3||face==='U')assert(color[tile],face+i+' 被遮挡或颜色未知')
      cells[9*'URFDLB'.indexOf(face)+i]=color[tile]||'-'
    }
  }
  const key=look(cells,mode)
  const found=banks[mode].find(q=>look(q.state,mode)===key)
  assert(found,mode+' 题面未在题库中找到 '+key+' '+JSON.stringify(patches))
  return found
}

async function openPage(page){
  await page.evaluateOnNewDocument(seed=>{
    // 旁听 Worker 的预览结果，仅供诊断，不改动消息。
    window.opFrames=[]
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args)
        this.addEventListener('message',({data})=>{
          const v=data.value
          if(!v?.roi||!window.opFixture)return
          let cells=0
          const centers=[]
          if(v.grid)for(let i=0;i<54;i++){
            const row=v.grid.subarray(i*6,i*6+6),max=Math.max(...row)
            if(max>.35)cells++
            if(i%9===4&&max>.52)centers.push('URFDLB'[row.indexOf(max)])
          }
          opFrames.push({t:v.stamp,yaw:Math.round(opFixture.view.yaw),pitch:Math.round(opFixture.view.pitch),
            points:v.points.length,cells,centers:centers.join(''),
            roi:['x','y','size'].map(k=>Math.round(v.roi[k]*100)/100)})
          if(opFrames.length>4000)opFrames.shift()
        })
      }
    }
    // 固定抽题顺序以便复现，不影响产品的抽题逻辑。
    let a=seed
    Math.random=()=>{
      a=a+0x6D2B79F5|0
      let t=Math.imul(a^a>>>15,1|a)
      t=t+Math.imul(t^t>>>7,61|t)^t
      return ((t^t>>>14)>>>0)/4294967296
    }
  },Number(process.env.OP_SEED||20260))
  await page.reload()
  await page.waitForSelector('#engineStatus[data-state=ready]',{timeout:40000})
  assert(await page.$('#practiceGroup option[value="@OLL"]'),'当前 dist/GodsEYE.html 未包含 OP 练习器，请先由协调者构建完整版')
  await page.addScriptTag({content:fixture})
  await page.evaluate(()=>opFixture.install())
  await page.select('#practiceGroup','standard')
  await page.select('#practiceGroup','@OLL')
  await page.waitForSelector('#opPage:not([hidden])',{timeout:5000})
  await page.evaluate(()=>{
    const root=document.querySelector('#opPage')
    window.opPhases=[root.dataset.phase]
    window.opBounds=[]
    new MutationObserver(()=>{
      if(opPhases.at(-1)===root.dataset.phase)return
      opPhases.push(root.dataset.phase)
      const {x,y,width,height}=root.querySelector('.op-solid').getBoundingClientRect()
      opBounds.push([x,y,width,height])
    }).observe(root,{attributes:true,attributeFilter:['data-phase']})
  })
}
const snapshot=page=>page.evaluate(()=>{
  const root=document.querySelector('#opPage'),text=s=>document.querySelector(s)?.innerText
  return {data:{...root?.dataset},phases:window.opPhases,status:text('#opStatus'),hint:text('#opHint'),
    verdict:text('#opVerdict'),name:text('#opName'),progress:document.querySelector('#opProgress')?.value,
    view:window.opFixture&&{...opFixture.view}}
})
const phase=(page,name,timeout=8000)=>page.waitForSelector('#opPage[data-phase='+name+']',{timeout})

async function camera(page){
  let physical=cube.home
  const log=[],traces=[]
  const shot=async name=>process.env.OP_SHOTS&&page.screenshot({path:'assets/op-camera-'+name+'.png'})
  const show=state=>page.evaluate(s=>{opFixture.view.state=s},state)
  // 单一视角保持不变，等待页面从识别和解算回到就绪。
  async function scanned(from,to){
    const start=Date.now()
    // 记录引导语、进度与姿态的变化，扫描过慢时据此定位。
    await page.evaluate(()=>{
      clearInterval(window.opTracer)
      window.opTrace=[];opFrames.length=0
      const begin=performance.now()
      window.opTracer=setInterval(()=>{
        const hint=document.querySelector('#opHint').textContent,seen=document.querySelector('#opProgress').value
        const last=opTrace.at(-1)
        if(last?.hint===hint&&last.seen===seen)return
        const {yaw,pitch}=opFixture.view
        opTrace.push({t:Math.round(performance.now()-begin)/1000,seen,hint,yaw:Math.round(yaw),pitch:Math.round(pitch)})
      },50)
    })
    try{await page.waitForFunction(from=>![from,'solving'].includes(document.querySelector('#opPage').dataset.phase),{timeout:8000},from)}
    finally{
      const seen=await page.evaluate(()=>{clearInterval(opTracer);return {rows:opTrace,frames:opFrames}})
      traces.push({from,to,sec:(Date.now()-start)/1000,...seen})
      writeFileSync('assets/op-camera-trace.json',JSON.stringify(traces))
    }
    const {sec,frames}=traces.at(-1)
    if(sec>15)console.log('扫描偏慢',sec.toFixed(1),'s · 有格帧',frames.filter(f=>f.cells).length+'/'+frames.length,
      '· 取景过小',frames.filter(f=>f.roi[2]<.6).length,'帧，详见 assets/op-camera-trace.json')
    const state=await snapshot(page)
    assert.equal(state.data.phase,to,JSON.stringify(state))
    return sec*1000
  }
  async function start(mode){
    await phase(page,'ready')
    // 出结果后保留上一题供对照，首题或换模式后只有遮罩。按住期间也不得换成新题。
    const picture=()=>page.$eval('#opQuestion',e=>e.innerHTML)
    const before=await picture(),previous=log.at(-1)
    if(await page.$eval('#opPage',e=>e.dataset.verdict)){
      const old=await readQuestion(page,mode)
      assert.equal(old.name,previous.name,'起表前泄露新题')
    }else assert.equal(await page.$('#opQuestion .op-cube:not(.op-sample)'),null,'起表前泄露题面')
    await page.evaluate(()=>{opPhases.length=opBounds.length=0})
    await page.keyboard.down('Space')
    await page.waitForSelector('#opPage[data-armed=true]',{timeout:3000})
    assert.equal(await picture(),before,'松开前题面已变化')
    await page.keyboard.up('Space')
  }
  async function attempt(mode,kind,{started=false,autoNext=false}={}){
    if(!started)await start(mode)
    else await page.evaluate(()=>{opPhases.length=opBounds.length=0})
    await phase(page,'running')
    const q=await readQuestion(page,mode)
    const reference=()=>page.$eval('#opReferenceAlg',e=>e.textContent)
    const algShown=await reference()
    assert(algShown&&solves(q.state,algShown,mode),'参考手法应匹配当前题面')
    const sidebar=()=>page.evaluate(()=>['#opReference','#opResync','#opCameraCard'].map(sel=>{
      const {top,bottom}=document.querySelector(sel).getBoundingClientRect()
      return [top,bottom]
    }))
    const runningSide=await sidebar()
    assert(runningSide.every(([top,bottom])=>top>0&&bottom>top))
    assert(await page.$eval('#opResync',e=>e.disabled),'计时中不能重扫')
    if(!log.some(r=>r.mode===mode))await shot(mode.toLowerCase()+'-running')
    const alg=kind==='correct'?q.alg:
      banks[mode].find(o=>o.id!==q.id&&!solves(q.state,o.alg,mode)).alg
    assert.equal(solves(q.state,alg,mode),kind==='correct')
    await pause(370)
    if(!process.env.OP_GLARE)await page.evaluate(()=>opFixture.glare(false))
    for(const m of fixedMoves(alg)){
      physical=cube.apply(physical,z2[m[0]]+m.slice(1))
      await show(physical)
      await pause(124)
    }
    await pause(120)
    await page.evaluate(()=>opFixture.glare(true))
    // 一次拍表把镜头完全遮住，必须仅凭先前的动作还原末态。
    const covered=log.length===3
    if(covered)await page.evaluate(()=>opFixture.view.cover=true)
    await pause(160)
    await page.keyboard.press('Space',{delay:50})
    // 停表后进入末态识别，再在 Worker 内双向追踪。
    await page.waitForFunction(()=>opPhases.includes('after'),{timeout:8000})
    const ms=await scanned('after',autoNext?'running':'ready')
    if(covered)await page.evaluate(()=>opFixture.view.cover=false)
    const out=await snapshot(page)
    if(!autoNext)assert.equal(await reference(),algShown)
    const afterSide=await sidebar()
    // 换题后参考手法数量会变，只比较参考区顶端和相机控件的位置。
    if(autoNext){
      assert.equal(afterSide[0][0],runningSide[0][0])
      assert.deepEqual(afterSide.slice(1),runningSide.slice(1))
    }else assert.deepEqual(afterSide,runningSide,'判定后侧栏应保持原位')
    const bounds=await page.evaluate(()=>opBounds)
    for(const box of bounds)assert.deepEqual(box,bounds[0],'魔方位置与大小应保持不变 '+out.phases.join('>'))
    const {timing,method,correct,uncertain}=await page.evaluate(mode=>JSON.parse(localStorage.getItem('godseye.op.v1.'+mode))[0],mode)
    if(kind==='correct')assert(method?.grip,'相机识别出的参考手法应写入手法统计')
    else assert.equal(method,undefined)
    assert.ok(timing&&timing.observationMs>=100&&timing.observationMs<850&&timing.executionTps>0,JSON.stringify({timing,out}))
    const row={mode,kind,name:q.name,alg,scanSec:(ms/1000).toFixed(1),verdict:autoNext&&correct&&!uncertain?'correct':out.data.verdict,phases:out.phases.join('>')}
    log.push(row)
    console.log(JSON.stringify(row))
    assert.equal(row.verdict,kind==='correct'?'correct':'wrong',JSON.stringify(out))
    if(!autoNext)assert(out.name.includes(q.name),'页面图案名 '+out.name+' 与题面 '+q.name+' 不符')
    // 末态直接作为下一题初态，中途不得要求重新扫描初态。
    assert(!out.phases.includes('before'),'未继承末态 '+out.phases)
    await shot(mode.toLowerCase()+'-'+kind)
  }
  try{
    await openPage(page)
    // 模拟端点反光。画面里全部黄色贴纸（含中心）实际绘制成白色。
    await page.evaluate(()=>opFixture.glare(true))
    await page.select('#practiceGroup','@PLL')
    await phase(page,'offline')
    await page.click('#opConnect')
    await (await page.waitForSelector('#connectExternal:enabled')).click()
    await page.waitForSelector('.camera-view',{timeout:10000})
    // 对照组：用产品已有的固定取景，排除自动定位的影响。
    if(command==='fixed'){
      await page.$eval('input[aria-label=取景区域大小]',e=>{e.value=90;e.dispatchEvent(new Event('input'))})
      await page.click('.camera-view canvas')
    }
    await page.keyboard.press('Escape')
    await page.waitForSelector('#dialog:not([open])')
    assert(await page.$('#opPage:not([hidden])'),'关闭相机对话框时误关 OP')
    await phase(page,'before')
    await shot('scan')
    console.log('初态扫描',await scanned('before','ready'),'ms')
    for(const kind of ['correct','correct','wrong','correct'])await attempt('PLL',kind)
    // PLL 末态满足 OLL 前置条件，切换模式可直接继续。
    await page.select('#practiceGroup','@OLL')
    for(const kind of ['correct','correct','wrong'])await attempt('OLL',kind)
    await page.click('#opAutoStart')
    await attempt('OLL','correct',{autoNext:true})
    await attempt('OLL','wrong',{started:true})
    // 高光仍然存在时主动重新识别。
    physical=cube.home
    await show(physical)
    await page.click(await page.$eval('#opResync',e=>!!e.offsetWidth)?'#opResync':'#opRescan')
    await phase(page,'before')
    await scanned('before','ready')
    await page.select('#practiceGroup','standard')
    await page.waitForSelector('#opPage[hidden]')
    writeFileSync('assets/op-camera.json',JSON.stringify(log,null,2))
    console.log('PASS OP 真实视觉验收 ·',log.length,'题')
  }catch(error){
    const state=await snapshot(page).catch(e=>String(e))
    writeFileSync('assets/op-camera-failure.json',JSON.stringify({error:error.stack,physical,state,log},null,2))
    console.log('诊断',JSON.stringify(state))
    await shot('failure').catch(()=>{})
    throw error
  }
}

const command=process.argv[2]
if(command==='calibrate')await run('render.html',calibrate)
else{
  verifyModel()
  if(command!=='model')await run('dist/GodsEYE.html',camera)
}
