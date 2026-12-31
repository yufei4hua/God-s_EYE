// npm run build:op && node test/op-demo.mjs
// OP 专用版验收：自动打开、退出重入、单视角连续解算、判错判对、换模式、断线恢复。
// 画面由合成魔方经虚拟摄像头送入，识别结果只来自页面自身，不注入 grid。
// 参数依次为题目种子、每模式轮数、取景方式，例如 node test/op-demo.mjs 11 5 auto。
// 默认用页面的居中取景，auto 会取消勾选，改用自动追踪。
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {run} from './edge.mjs'
import {bundle} from '../tools/bundle.mjs'
import {createCube} from '../src/core/cube.js'
import {fixedMoves} from '../src/adapters/puzzles/333/review/formula-math.js'

const cube=createCube({order:3,length:20}),fixture=await bundle('test/op-camera-fixture.js')
const seed=Number(process.argv[2]||7),rounds=Number(process.argv[3]||3),limitSec=3
// 参考手法为黄顶绿前，实体状态按白顶绿前记录，两者相差 z2。
const z2={U:'D',D:'U',R:'L',L:'R',F:'F',B:'B'}

await run('dist/GodsEYE-OP.html',async page=>{
  let physical=cube.home
  const log=[],scans=[]
  const op=key=>page.$eval('#opPage',(e,k)=>e.dataset[k]||'',key)
  const text=sel=>page.$eval(sel,e=>e.textContent.trim())
  const phase=(name,timeout=8000)=>page.waitForSelector('#opPage[data-phase='+name+']',{timeout})
  const shot=async name=>process.env.OP_SHOTS&&page.screenshot({path:'assets/demo-'+name+'.png'})
  const show=state=>page.evaluate(s=>{opFixture.view.state=s},physical=state)
  const group=()=>page.$eval('#practiceGroup',e=>e.value+' '+e.selectedOptions[0].textContent)
  const opened=()=>page.waitForSelector('#opPage:not([hidden])',{timeout:5000})
  const closed=()=>page.waitForSelector('#opPage[hidden]',{timeout:5000})
  async function connect(){
    await page.click('#opConnect')
    await (await page.waitForSelector('#connectExternal:enabled')).click()
    await page.waitForSelector('.camera-view',{timeout:10000})
    await page.keyboard.press('Escape')
    await page.waitForSelector('#dialog:not([open])')
  }
  // 不转动整个魔方，也不补看背面。始终保持一个固定的俯视角。
  async function scan(from,to,label){
    const t=Date.now()
    await page.waitForFunction(()=>!['before','after','solving'].includes(document.querySelector('#opPage').dataset.phase),{timeout:8000})
    const ms=Date.now()-t
    scans.push({label,ms,from,phase:await op('phase')})
    console.log(label,ms,await op('phase'),await text('#opTiming'))
    assert.equal(await op('phase'),to,label+' '+await text('#opHint'))
    return ms
  }
  async function attempt(mode,alg,{unplug}={}){
    await phase('ready')
    assert.equal(await op('mode'),mode,'页面模式与本题不符')
    await page.keyboard.down('Space')
    await page.waitForSelector('#opPage[data-armed=true]',{timeout:3000})
    await page.keyboard.up('Space')
    await phase('running')
    await page.waitForSelector('#opQuestion svg')
    await new Promise(ok=>setTimeout(ok,410))
    if(alg){
      for(const m of fixedMoves(alg)){
        await show(cube.apply(physical,z2[m[0]]+m.slice(1)))
        await new Promise(ok=>setTimeout(ok,Number(process.env.OP_HOLD||145)))
      }
    }
    if(unplug){await drop();assert.equal(await op('phase'),'running','断线不应中断计时')}
    await new Promise(ok=>setTimeout(ok,500))
    await page.keyboard.press('Space',{delay:50})
    if(unplug){await phase('offline');await connect()}

    const expected=alg?'correct':'wrong',label=[mode,alg?'正确公式':'未转动',unplug?'断线重连':''].join(' ').trim()
    const ms=await scan('after','ready',label)
    const row={mode,label,name:await text('#opName'),alg:alg||'',ms,verdict:await op('verdict')}
    log.push(row)
    await shot(mode+'-'+expected)
    assert.equal(row.verdict,expected,JSON.stringify(row))
    if(alg)assert.match(await text('#opTiming'),/观察 .*执行 .*执行 TPS [0-9]/)
    return row
  }
  // 设备拔出时浏览器会结束视频轨并触发 ended，脚本 stop() 不触发，故补发事件。
  const drop=()=>page.evaluate(()=>{
    const track=document.querySelector('#opPreview').srcObject.getVideoTracks()[0]
    track.stop();track.dispatchEvent(new Event('ended'))
  })
  const setMode=mode=>page.click('[data-op-mode='+mode+']')

  try{
    await page.evaluateOnNewDocument(a=>{Math.random=()=>(a=(a*16807)%2147483647)/2147483647},seed)
    await page.reload()
    await opened()
    const first=await group()
    assert.match(first,/盲拧/,'默认分组应仍为盲拧')
    assert.deepEqual([await op('phase'),await op('source')],['offline','camera'])
    await shot('open')
    await page.keyboard.press('Escape');await closed()
    await page.click('#opOpen');await opened()
    await page.click('#opClose');await closed()
    assert.equal(await group(),first,'进出 OP 不应改变分组')
    await page.click('#opOpen');await opened()

    await page.addScriptTag({content:fixture})
    await page.evaluate(()=>{opFixture.install();Object.assign(opFixture.view,{yaw:33,pitch:34,scale:.8})})
    await setMode('PLL')
    await connect()
    await scan('before','ready','首次扫描（含引擎加载）')
    if(process.argv[4]==='auto')await page.click('#opCentered')
    assert.equal(await page.$eval('#opCentered',e=>e.checked),process.argv[4]!=='auto')
    await page.click('#opRandom')
    assert.equal(await page.$eval('#opRandom',e=>e.checked),false)
    for(const mode of ['PLL','OLL']){
      // PLL 末态满足 OLL 前置条件，换模式无需重扫。
      await setMode(mode)
      assert.equal(await op('phase'),'ready')
      for(let n=0;n<rounds;n++){
        const miss=await attempt(mode,'')
        await page.click('#opReference summary')
        await page.waitForFunction(()=>document.querySelector('#opReferenceAlg').textContent.trim())
        const alg=await text('#opReferenceAlg')
        await page.click('#opRepeat')
        const hit=await attempt(mode,alg,{unplug:n===rounds-1})
        assert.equal(hit.name,miss.name,'重练应为同一图案')
      }
    }
    // 就绪时断线，原状态作废，重连后重新扫描。
    await drop();await phase('offline');await shot('offline')
    await connect();await scan('before','ready','就绪时断线重连')
    // OLL 末态顶面未全黄，换到 PLL 应拦下，复原后重扫可继续。
    await setMode('PLL')
    assert.equal(await op('mode'),'PLL')
    if(physical.slice(27,36)==='D'.repeat(9))assert.equal(await op('phase'),'ready','顶面全黄时换模式应可直接继续')
    else{
      await phase('before')
      await scan('before','blocked','PLL 顶面未全黄')
      assert.match(await text('#opHint'),/黄|OLL/)
      await show(cube.home);await page.click('#opResync');await phase('before')
      await scan('before','ready','复原后重扫')
    }
    await attempt('PLL','')
    await page.keyboard.press('Escape');await closed()
    assert.equal(await group(),first)
    const ms=scans.slice(1).map(s=>s.ms).sort((a,b)=>a-b)
    assert(ms.at(-1)<limitSec*1000,'扫描超过 '+limitSec+' 秒')
    console.log('PASS',log.length,'题，除首次外',ms.length,'次扫描，中位',ms[ms.length>>1],'ms，最慢',ms.at(-1),'ms')
  }catch(error){
    await shot('failure').catch(()=>{})
    throw error
  }finally{writeFileSync('assets/demo-log.json',JSON.stringify({seed,physical,log,scans},null,1))}
})
