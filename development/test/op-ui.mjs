// npm run build:full && node test/op-ui.mjs
// OP 练习器手输模式回归。只用真实键鼠操作页面，结果取自页面和本机存储，相机流程由 op-camera.mjs 覆盖。
import assert from 'node:assert/strict'
import {fixedMoves} from '../src/adapters/puzzles/333/review/formula-math.js'
import {run} from './edge.mjs'

await run('GodsEye-Wired-Blind.html',async page=>{
  page.setDefaultTimeout(10000)
  const text=sel=>page.$eval(sel,e=>e.textContent.trim())
  const data=key=>page.$eval('#opPage',(e,key)=>e.dataset[key]||'',key)
  const phase=value=>page.waitForFunction(v=>document.querySelector('#opPage').dataset.phase===v,{},value)
  const mainPhase=value=>page.waitForFunction(v=>document.body.dataset.phase===v,{},value)
  const pressed=sel=>page.$eval(sel,e=>e.getAttribute('aria-pressed'))
  const rows=mode=>page.evaluate(m=>JSON.parse(localStorage.getItem('godseye.op.v1.'+m)||'[]'),mode)
  const solves=()=>page.evaluate(async()=>{
    const read=q=>new Promise((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)})
    const db=await read(indexedDB.open('GodsEYE.modular.v1'))
    const list=await read(db.transaction('rows').objectStore('rows').getAll())
    db.close()
    return list.length
  })
  // 被动记录真实按键时间，用来确认连击间隔，不改动事件。
  // 页面会在捕获阶段截停空格，因此须在应用脚本之前注册。
  const watchKeys=()=>page.evaluateOnNewDocument(()=>{
    window.opKeyTimes=[]
    for(const type of ['keydown','keyup'])window.addEventListener(type,e=>opKeyTimes.push([type,e.timeStamp]),true)
  })
  const since=ms=>page.waitForFunction(ms=>performance.now()-opKeyTimes.at(-1)[1]>ms,{},ms)
  const covered=()=>page.$eval('#opQuestion',e=>{
    if(e.querySelector('.op-cover'))return !e.querySelector('svg')
    const panels=[...e.querySelectorAll('.op-sample .op-solid [data-face]')]
    return panels.length===6&&panels.every(p=>p.children.length===9&&new Set([...p.children].map(t=>t.style.backgroundColor)).size===1)
  })
  async function check(name,shot=true){
    const bad=await page.evaluate(()=>{
      const width=document.documentElement.clientWidth,root=document.querySelector('#opPage')
      const wide=[document.documentElement,document.body,root].filter(e=>e.scrollWidth>e.clientWidth+1)
      const outside=[...root.querySelectorAll('*')].filter(e=>{
        if(!e.checkVisibility({visibilityProperty:true})||e.closest('svg')&&e.tagName!=='svg')return false
        const r=e.getBoundingClientRect()
        return r.width&&(r.right>width+1||r.left<-1)
      })
      return [...wide,...outside].map(e=>[e.tagName,e.id||e.getAttribute('class'),e.scrollWidth,e.clientWidth])
    })
    if(shot&&process.env.OP_SHOTS)await page.screenshot({path:'assets/op-'+name+'.png'})
    assert.deepEqual(bad,[],name+' 横向溢出')
  }
  async function open(mode='OLL'){
    await page.waitForSelector('#practiceGroup:enabled',{visible:true})
    await page.select('#practiceGroup','@'+mode)
    await page.waitForSelector('#opPage',{visible:true})
  }
  async function close(){
    await page.select('#practiceGroup','standard')
    await page.waitForSelector('#opPage',{hidden:true})
  }
  async function option(sel,value){
    if(await page.$eval(sel,e=>e.checked)!==value)await page.click(sel)
    assert.equal(await page.$eval(sel,e=>e.checked),value)
  }
  async function start(){
    await phase('ready')
    // 出结果后保留上一题供对照，新题在松开前不能出现。
    const before=await page.$eval('#opQuestion',e=>e.innerHTML)
    if(!await data('verdict')){
      assert(await covered(),'起表前应遮住题面')
      assert.equal(await text('#opReferenceAlg'),'','起表前不能泄露预抽题的参考手法')
    }
    await page.keyboard.down('Space')
    await page.waitForFunction(()=>document.querySelector('#opPage').dataset.armed==='true')
    assert.equal(await page.$eval('#opQuestion',e=>e.innerHTML),before,'按住时不能提前显示新题')
    assert.equal(await data('phase'),'ready')
    await page.keyboard.up('Space')
    await phase('running')
    await page.waitForSelector('#opQuestion .op-cube:not(.op-sample),#opFlat svg',{visible:true})
    assert(await reference(),'出题时同时显示参考手法')
    assert.equal(await text('#opName'),'','计时中不应泄露图案名')
    assert.equal(await data('verdict'),'')
  }
  async function stop(){
    await since(150)
    await page.keyboard.down('Space')
    // 按下即停表，不等松开。
    await phase('input')
    await page.keyboard.up('Space')
    await page.waitForSelector('#opAlg',{visible:true})
  }
  async function fill(alg){
    await page.$eval('#opAlg',e=>{e.focus();e.select()})
    await page.keyboard.press('Backspace')
    if(alg)await page.type('#opAlg',alg)
    await page.click('#opSubmit')
  }
  async function verdict(value,next='ready'){
    await page.waitForFunction(v=>document.querySelector('#opPage').dataset.verdict===v,{},value)
    await phase(next)
    assert(await text('#opVerdict'))
    assert(await text('#opName'))
  }
  async function reference(){
    await page.waitForSelector('#opReferenceAlg:not([hidden]),.op-primary-method code',{visible:true})
    return text('#opReferenceAlg')
  }
  async function repeat(){
    await page.waitForSelector('#opRepeat:enabled',{visible:true})
    await page.click('#opRepeat')
    await phase('ready')
  }
  // 计时中题面和时间必须完整可见，且不被滚动容器裁掉。
  async function visible(name){
    const parts=await page.evaluate(()=>['#opQuestion','#opTime'].map(sel=>{
      const e=document.querySelector(sel),r=e.getBoundingClientRect()
      let top=0,bottom=innerHeight
      for(let p=e.parentElement;p;p=p.parentElement)if(/auto|scroll/.test(getComputedStyle(p).overflowY)){
        const b=p.getBoundingClientRect()
        top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom)
      }
      return {sel,ok:r.height>0&&r.top>=top-1&&r.bottom<=bottom+1,top:r.top,bottom:r.bottom,limit:[top,bottom]}
    }))
    assert(parts.every(p=>p.ok),name+' 主区不可见 '+JSON.stringify(parts))
  }
  const historyCount=n=>page.waitForFunction(n=>document.querySelectorAll('#opHistory li').length===n,{},n)

  const orbit=()=>page.$eval('.op-cube',e=>e.style.getPropertyValue('--orbit'))
  // 去掉实体面的局部变换后，投影应始终只沿该面的法线平移。
  const projectionOffsets=()=>page.$$eval('.op-projections [data-face]',panels=>panels.map(p=>{
    const matrix=e=>new DOMMatrix(getComputedStyle(e).transform)
    const face=document.querySelector('.op-solid [data-face='+p.dataset.face+']')
    const offset=matrix(face).inverse().multiply(matrix(p))
    return [offset.m41,offset.m42,offset.m43].map(n=>Math.round(n*100)/100)
  }))
  async function drag(){
    const box=await (await page.$('.op-cube')).boundingBox()
    const x=box.x+box.width/2,y=box.y+box.height/2
    const before=await orbit()
    const offsets=await projectionOffsets()
    assert(offsets.every(([x,y,z])=>!x&&!y&&z>0))
    await page.mouse.click(x,y)
    await page.mouse.down()
    await page.mouse.move(x+50,y+12,{steps:5})
    await page.mouse.up()
    assert.notEqual(await orbit(),before)
    assert.deepEqual(await projectionOffsets(),offsets)
  }

  await watchKeys()
  await page.reload()
  await page.waitForSelector('#practiceGroup:enabled')
  await page.select('#practiceGroup','standard')
  await page.waitForSelector('#practiceGroup:enabled',{visible:true})
  await page.waitForFunction(()=>/^[URFDLB]/.test(document.querySelector('#formula').textContent.trim()))
  const scramble=await text('#formula')
  assert(scramble)
  assert.equal(await solves(),0)

  const setView=async name=>{
    const button='[data-op-view='+name+']'
    await page.click(button)
    assert.equal(await pressed(button),'true')
    assert.equal(await data('view'),name)
  }
  const layout=()=>page.evaluate(()=>['#opQuestion> :not([hidden])','#opTime','#opRandom'].map(sel=>{
    const {x,y,width,height}=document.querySelector(sel).getBoundingClientRect()
    return [x,y,width,height]
  }))

  // 进出，并确认退出后空格只交给主计时器。
  await open()
  const model=await page.$('.op-cube')
  const initialAngle=await orbit()
  assert.equal(await data('view'),'cube')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#opPage',{hidden:true})
  await open()
  await close()
  assert.equal(await page.$eval('body',e=>e.dataset.phase),'idle')
  await open()
  await page.click('[data-op-source=manual]')
  await phase('confirm')
  assert.equal(await pressed('[data-op-source=manual]'),'true')
  assert.equal(await pressed('[data-op-source=camera]'),'false')
  await page.keyboard.press('Space')
  assert.equal(await data('phase'),'confirm','确认复原前不能起表')

  for(const mode of ['OLL','PLL']){
    await page.setViewport({width:1440,height:930})
    await page.select('#practiceGroup','@'+mode)
    assert.equal(await data('mode'),mode)
    if(await data('phase')==='confirm')await page.click('#opConfirm')
    await phase('ready')
    // 固定角度后，重练同一图案的参考手法与上一题完全相同。
    await option('#opRandom',false)
    if(mode==='PLL')await option('#opStrict',false)
    assert.equal(await page.$eval('#opStrict',e=>e.disabled),mode==='OLL','严格 AUF 仅用于 PLL')
    assert.equal(await text('#opStrictNote'),mode==='PLL'?'末尾顶层也要对齐':'仅用于 PLL')
    await check(mode+'-ready')

    // 起表后 100 毫秒内的连击不停表，随后正常按下才停。
    await start()
    await since(150)
    await stop()
    await fill('U')
    await verdict('wrong')
    await historyCount(1)
    await repeat()
    await phase('ready')
    const mark=await page.evaluate(()=>opKeyTimes.length)
    await Promise.all([page.keyboard.down('Space'),page.keyboard.up('Space'),
      page.keyboard.down('Space'),page.keyboard.up('Space')])
    await phase('running')
    const keys=await page.evaluate(n=>opKeyTimes.slice(n),mark)
    assert.deepEqual(keys.map(k=>k[0]),['keydown','keyup','keydown','keyup'])
    assert(keys[2][1]-keys[1][1]<100,'连击间隔过长，无法检查防抖')
    assert.equal(await data('phase'),'running','连击不应停表')
    await page.waitForSelector('#opQuestion .op-cube:not(.op-sample)',{visible:true})
    await check(mode+'-running')
    assert(await page.$eval('[data-op-view=icon]',e=>e.disabled))
    const faces=await page.$$eval('#opQuestion .op-cube [data-face]',panels=>Object.fromEntries(
      panels.filter(p=>p.closest('.op-projections')||'UFR'.includes(p.dataset.face)).map(p=>
      [p.dataset.face,Array.from(p.children,tile=>{
        const {x,y,width,height}=tile.getBoundingClientRect()
        return {x:x+width/2,y:y+height/2,color:'#'+tile.style.backgroundColor.match(/[0-9]+/g).map(n=>Number(n).toString(16).padStart(2,'0')).join('')}
      })])))
    const {L,B,F,R,U}=faces
    assert.deepEqual([U[4].color,F[4].color,R[4].color],['#ffda32','#13a977','#ff851c'])
    assert(F[4].x<R[4].x&&F[4].y>U[4].y)
    assert(L[0].x>L[2].x&&L[0].y<L[2].y&&L[0].x<F[0].x)
    assert(B[0].x>B[2].x&&B[0].y>B[2].y&&B[0].y<U[2].y)
    assert(F[0].x<F[2].x&&R[0].x<R[2].x&&U[0].x<U[2].x)


    const stickers=()=>page.$eval('.op-solid',e=>e.innerHTML)
    const question=await stickers()
    const displayed=await reference()
    assert(displayed)
    // 停表时长按产生的自动重复不能提交或再次起表，也不影响手输。
    await since(150)
    await page.keyboard.down('Space')
    await phase('input')
    assert.equal(await reference(),displayed)
    await page.waitForFunction(()=>document.activeElement.id==='opAlg')
    for(let i=0;i<4;i++)await page.keyboard.down('Space')
    assert.equal(await page.$eval('#opAlg',e=>e.value),'','停表按键的自动重复不能输入空格')
    await page.keyboard.up('Space')
    await page.keyboard.type('R U')
    assert.equal(await page.$eval('#opAlg',e=>e.value),'R U','松开后空格应正常输入')
    assert.equal(await data('phase'),'input')
    assert.equal((await rows(mode)).length,1)
    const shown=await text('#opTime')
    await check(mode+'-input')
    for(const invalid of ['','R Q9']){
      await fill(invalid)
      await page.waitForFunction(()=>document.querySelector('#opEntryError').textContent.trim())
      assert.equal(await data('phase'),'input')
      assert.equal((await rows(mode)).length,1,'无效手序不能入账')
    }
    await fill("U'")
    await verdict('wrong')
    assert.equal(await text('#opTime'),shown,'停表后时间不应变化')
    await historyCount(2)
    assert.equal(await page.$$eval('#opQuestion .op-cube',list=>list.length),1)
    assert.equal(await stickers(),question,'答错后应保留原题')
    const cubeLayout=await layout()
    await setView('icon')
    assert.deepEqual(await layout(),cubeLayout,'切换观察模式应保留布局')
    assert.equal(await reference(),displayed,'原题手法自动保持显示')
    assert.equal(await page.$$eval('#opFlat svg',list=>list.length),1)
    assert(await page.$eval('.op-cube',e=>e.hidden))
    await setView('cube')
    assert(await page.$eval('.op-cube',(e,model)=>e===model,model),'始终使用同一个魔方')
    assert.equal(await stickers(),question,'切换显示不应更改题面')
    await historyCount(2)
    const alg=await reference(),name=await text('#opName')
    await check(mode+'-wrong')

    // 上次错解留下的 AUF 不影响下一题，正确手法应通过。
    await setView('icon')
    await repeat()
    await start()
    assert.equal(await reference(),alg)
    await stop()
    await fill(alg)
    await verdict('correct')
    assert.deepEqual(await layout(),cubeLayout)
    await setView('cube')
    assert.equal(await text('#opName'),name,'重练应是同一图案')
    await historyCount(3)
    await check(mode+'-correct')

    if(mode==='PLL'){
      const extra=fixedMoves(alg).join(' ')+' U'
      for(const [strict,expected] of [[false,'correct'],[true,'wrong']]){
        await option('#opStrict',strict)
        await repeat()
        await start()
        await stop()
        await fill(extra)
        await verdict(expected)
      }
      await option('#opStrict',false)
    }

    // 破坏前两层记为错误，重新确认复原后继续。
    await start()
    await stop()
    await fill('R')
    await verdict('wrong','confirm')
    if(mode==='PLL'){
      await setView('icon')
      assert.equal(await page.$$eval('#opFlat rect[fill="#ffda32"]',all=>all.length),9,'答错后图标仍显示原题的全黄顶面')
      assert.equal(await page.$$eval('#opFlat svg',all=>all.length),1)
      await check('PLL-icon')
      await setView('cube')
    }
    await page.click('#opConfirm')
    await phase('ready')
    assert.equal((await rows(mode)).length,mode==='PLL'?6:4)
    assert.equal((await rows(mode))[0].correct,false)
    await page.click('#opDiscard')
    const total=mode==='PLL'?5:3
    assert.equal((await rows(mode)).length,total)
    await historyCount(total)

    // 窄屏横向不溢出。
    for(const width of [390,320]){
      await page.setViewport({width,height:780})
      await check(mode+'-mobile-'+width,width===390)
    }
    // 停在页面底部时起表，竖屏和横屏都要让题面与时间回到可见范围。
    for(const [width,height] of [[390,780],[780,390]]){
      await page.setViewport({width,height})
      await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
      assert(await page.$eval('#opQuestion',e=>e.getBoundingClientRect().top<0),'应先滚离主区')
      await start()
      await visible(mode+' '+width+'x'+height)
      await stop()
      await page.click('#opAbandon')
      await phase('confirm')
      await page.click('#opConfirm')
      await phase('ready')
    }
    await page.setViewport({width:390,height:780})
    await page.$eval('#opPad',e=>e.scrollIntoView({block:'center'}))
    await page.click('#opTime')
    await drag()
    assert.equal(await data('armed'),'false')
    assert.equal(await data('phase'),'ready')
    const angle=await orbit()
    await start()
    assert.equal(await orbit(),angle,'起表保留视角')
    await check(mode+'-mobile-running')
    await since(150)
    await page.click('#opTime')
    await drag()
    assert.equal(await data('phase'),'running','单击和拖动均不能停表')
    const key=mode==='OLL'?'g':'Escape'
    await page.keyboard.down(key)
    await phase('input')
    await page.keyboard.down(key)
    await page.keyboard.up(key)
    assert.equal(await data('phase'),'input')
    assert.equal(await page.$eval('#opAlg',e=>e.value),'','任意停表键的重复事件都应被拦截')
    await check(mode+'-mobile-input')
    await page.click('#opResetView')
    assert.equal(await orbit(),initialAngle)
    // 放弃本题不留成绩。
    await page.click('#opAbandon')
    await phase('confirm')
    assert.equal((await rows(mode)).length,total)
    await page.click('#opConfirm')
    await phase('ready')
  }
  await page.setViewport({width:1440,height:930})

  // OP 不进入主计时的界面、数据库和打乱。
  const saved={OLL:await rows('OLL'),PLL:await rows('PLL')}
  await setView('icon')
  await close()
  assert.equal(await text('#formula'),scramble)
  assert.equal(await page.$$eval('.score',e=>e.length),0)
  assert.equal(await solves(),0)
  assert.equal(await page.$eval('body',e=>e.dataset.phase),'idle')

  // 普通计时仍可用，且不写入 OP 记录。
  await page.keyboard.press('Space')
  await mainPhase('inspection')
  assert.equal(await page.$eval('#practiceGroup',e=>e.disabled),true)
  await page.keyboard.down('Space')
  await page.waitForFunction(()=>document.body.classList.contains('armed'))
  await page.keyboard.up('Space')
  await mainPhase('running')
  await page.keyboard.press('Space')
  await mainPhase('idle')
  await page.waitForFunction(()=>document.querySelectorAll('.score').length===1)
  assert.equal(await solves(),1)
  assert.deepEqual({OLL:await rows('OLL'),PLL:await rows('PLL')},saved)

  // 刷新后两类记录都在，各模式历史互不混合。
  await page.reload()
  await page.waitForFunction(()=>document.querySelectorAll('.score').length===1)
  await open('PLL')
  assert.equal(await data('mode'),'PLL')
  assert.equal(await data('view'),'icon')
  assert.equal(await data('source'),'manual')
  assert.equal(await page.$eval('#opRandom',e=>e.checked),false)
  for(const mode of ['OLL','PLL']){
    await page.select('#practiceGroup','@'+mode)
    await historyCount(saved[mode].length)
    assert.deepEqual(await rows(mode),saved[mode])
  }
  // 在 OLL 中改其他选项不能丢掉 PLL 的严格偏好。
  await option('#opStrict',true)
  await page.select('#practiceGroup','@OLL')
  assert.deepEqual(await page.$eval('#opStrict',e=>[e.disabled,e.checked]),[true,false])
  await option('#opRandom',true)
  await page.select('#practiceGroup','@PLL')
  assert.deepEqual(await page.$eval('#opStrict',e=>[e.disabled,e.checked]),[false,true])
  await option('#opStrict',false)
  await option('#opRandom',false)
  await check('history')
  assert.equal(await page.$eval('#opAutoStart',e=>e.checked),false)
  await option('#opAutoStart',true)
  if(await data('phase')==='confirm')await page.click('#opConfirm')
  await start()
  await stop()
  await fill(await reference())
  await phase('running')
  assert.equal((await rows('PLL'))[0].correct,true)
  await stop()
  await fill('U')
  await verdict('wrong')
  await start()
  await since(150)
  await page.keyboard.down('Escape')
  await page.keyboard.down('Escape')
  await page.keyboard.up('Escape')
  assert.equal(await data('phase'),'running')
  assert.equal(await page.$eval('#opAutoStart',e=>e.checked),false)
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('godseye.op.v1.settings')).autoStart),false)
  await stop()
  await fill(await reference())
  await verdict('correct')
  await close()
  assert.equal(await solves(),1)
  console.log('OP 手输界面通过',saved.OLL.length,saved.PLL.length)
})
