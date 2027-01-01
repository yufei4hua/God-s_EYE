import {makeQuestion,allowed,judge,play} from '../adapters/puzzles/333/op/judge.js'
import {opMethod} from '../adapters/puzzles/333/review/formula-samples.js'
import {OpScanner} from '../adapters/puzzles/333/op/scan.js'
import {opCube} from '../adapters/puzzles/333/op/cube.js'
import {OpSession,OpHistory,opStats,solvedState} from '../station/op-session.js'
import {formulaIcon} from '../station/formula-icon.js'
import {clock} from '../station/timing.js'
import {$,el,icons,toast} from './ui.js'

const markup=`
<div class="op-main">
  <section class="op-stage" aria-label="练习区">
    <div id="opPad" role="group" aria-label="松开空格起表，任意键停表">
      <div class="op-state"><strong id="opStatus" role="status"></strong><p id="opHint"></p>
        <progress id="opProgress" max="14" value="0" aria-label="已看清的末层色块"></progress></div>
      <div id="opQuestion"><figure id="opFlat" hidden></figure></div>
      <div id="opTime" role="timer"></div>
      <div class="op-result"><span id="opLast"></span><b id="opVerdict" role="status"></b><span id="opName"></span>
        <span id="opTiming" class="note"></span></div>
    </div>
    <form id="opEntry">
      <label for="opAlg">刚才执行的手序 · 黄顶绿前</label>
      <div class="op-entry-row">
        <input id="opAlg" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="例如 R U R' U R U2 R'">
        <button id="opSubmit" class="primary">判定</button>
      </div>
      <p id="opEntryError" role="alert"></p>
    </form>
    <div class="op-actions">
      <button type="button" id="opConfirm" class="primary">已准备好，开始练习</button>
      <button type="button" id="opAbandon" class="light">放弃本题</button>
      <button type="button" id="opRepeat" class="link">再练此图案</button>
      <button type="button" id="opDiscard" class="link">剔除本次</button>
    </div>
  </section>
  <aside class="op-side">
  <div class="mode op-source" role="group" aria-label="判定方式">
    <button type="button" data-op-source="camera">相机判定</button><button type="button" data-op-source="manual">手输手序</button>
  </div>
    <section id="opCameraCard">
      <div class="op-card-head"><h3>相机</h3><button type="button" id="opCamera" class="link">相机设置</button></div>
      <div class="op-screen"><video id="opPreview" autoplay muted playsinline></video><svg id="opFrame" aria-hidden="true" hidden><rect/></svg><span id="opNoVideo">未连接</span></div>
      <button type="button" id="opConnect" class="primary"><i data-icon="cam"></i>连接相机</button>
      <button type="button" id="opRescan" class="primary">重新扫描末态</button>
      <button type="button" id="opResync" class="light">重新扫描</button>
      <label class="check-field"><input type="checkbox" id="opCentered">居中取景</label>
      <p class="note" id="opFramingHint"></p>
    </section>
    <section class="op-options">
      <div class="op-card-head"><h3 id="opViewTitle">观察模式</h3>
        <div class="mode" role="group" aria-labelledby="opViewTitle">
          <button type="button" data-op-view="cube">3D Cube</button>
          <button type="button" data-op-view="icon">图标</button>
        </div>
      </div>
      <div id="opAngle" class="op-card-head"><span class="note" id="opViewHint"></span><button type="button" class="link" id="opResetView">复位视角</button></div>
      <label class="check-field"><input type="checkbox" id="opAutoStart">自动起表<small>答对后立即开始下一题</small></label>
      <label class="check-field"><input type="checkbox" id="opRandom">随机角度</label>
      <label class="check-field"><input type="checkbox" id="opStrict">严格 AUF<small id="opStrictNote"></small></label>
    </section>
    <section id="opReference">
      <div class="op-card-head"><h3>参考手法</h3><span id="opCase" class="note"></span></div>
      <code id="opReferenceAlg"></code>
      <div id="opMethods"></div>
    </section>
  </aside>
</div>`

const titles={offline:'请连接相机',before:'扫描魔方当前状态',confirm:'准备魔方',ready:'准备就绪',running:'计时中',
  after:'已停表，保持魔方入镜',solving:'正在双向解算',input:'已停表，输入手序后判定',blocked:'需要重新同步'}
function timing(t){
  if(!Number.isFinite(t?.executionTps))return []
  return [
    el('span','op-observation','观察 '+clock(t.observationMs,2)+' s'),' · ',
    el('span','op-execution','执行 '+clock(t.executionMs,2)+' s'),' · ',
    el('span','op-tps','执行 TPS '+t.executionTps.toFixed(2))
  ]
}
const verdict=r=>r.uncertain?'未确认':r.correct?'正确':'错误'

export function mountOp({camera,processor,canOpen,onActive,onGroupChange,onHistory,backToPractice,connect,visionAvailable}){
  const history=new OpHistory({getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v)})
  const page=el('div')
  page.id='opPage';page.hidden=true;page.tabIndex=-1
  page.setAttribute('role','region')
  page.setAttribute('aria-label','OP 练习')
  page.innerHTML=markup
  $('practice').after(page)
  icons(page)

  let active=false,frame,ticker,rows=[],lastRow=null,warned=false,held=null
  let shownQuestion,shownRows,shownPhase,preview,examples
  const session=new OpSession({makeQuestion,allowed,judge,play,Scanner:OpScanner,
    autoStart:()=>$('opAutoStart').checked&&!document.hidden&&!blocked(),
    solve:clip=>processor.solveOp(clip),
    connected:()=>!!visionAvailable&&!!camera.connected,changed:()=>{if(active)render()},finished:save})
  const saved=history.get('settings')||{}
  let cameraAngle=saved.angle
  let view=saved.view==='icon'?'icon':'cube'
  if(saved.mode==='PLL')session.mode='PLL'
  session.source=visionAvailable&&saved.source!=='manual'?'camera':'manual'
  $('opAutoStart').checked=saved.autoStart===true
  session.randomAngle=saved.randomAngle!==false
  session.strictAUF=saved.strictAUF===true
  camera.opCentered=saved.centered!==false
  // OLL 只看顶面朝向，不受顶层对齐影响，偏好留给 PLL。
  const strict=()=>session.mode==='PLL'&&session.strictAUF
  const remember=()=>{
    const {mode,randomAngle,strictAUF}=session
    // 缺少内核时只能手输，不覆盖用户原来选择的相机判定。
    stored(history.set('settings',{mode,view,angle:cameraAngle,autoStart:$('opAutoStart').checked,randomAngle,strictAUF,centered:camera.opCentered,source:visionAvailable?session.source:saved.source}))
  }
  function stored(ok){
    if(ok||warned)return
    warned=true
    toast('浏览器未能保存 OP 数据，刷新或关闭窗口后会丢失。')
  }
  function save({question,ms,correct,trace,uncertain},{manualAlg,stoppedAt}){
    lastRow={id:crypto.randomUUID(),at:stoppedAt,caseId:question.id,name:question.name,state:question.state,
      ms,correct,uncertain,strict:strict(),source:session.source}
    if(correct&&!uncertain){
      const item=globalThis.GE_FORMULAS[session.mode].find(c=>c.id===question.id)
      lastRow.method=opMethod(item,trace?.events,manualAlg)
    }
    if(trace){
      const {observationMs,executionMs,steps,executionTps}=trace
      lastRow.timing={observationMs,executionMs,steps,executionTps}
    }
    stored(history.add(session.mode,lastRow))
    rows=history.read(session.mode);examples=null
  }

  const need=mode=>mode==='PLL'?'前两层需已复原，且顶面全黄。':'前两层需已复原，顶层可以是任意状态。'
  const hold=()=>view==='cube'?'黄顶绿前，拖动只改变视角。':'黄顶绿前，图标下方为前面。'
  const picture=(state,mode=session.mode)=>formulaIcon({id:'op',name:mode,family:mode},'',false,state)
  function hint(){
    const {phase,mode}=session,manual=session.source==='manual'
    if(phase==='before'||phase==='after'){
      if(session.quiet)return session.frames?'识别画面已中断，正在等待恢复。持续无响应时请检查相机设置。':
        '正在等待识别画面，首次加载引擎需要一些时间。持续无响应时请检查相机设置。'
      return session.hint||'请将魔方完整放入画面'
    }
    if(phase==='offline')return session.attempt?'重新连接后继续扫描本题的结果，请不要拧动魔方。':
      '黄顶绿前，露出顶面和两个侧面的顶排。'
    if(phase==='confirm')return need(mode)+'不必完全复原。准备好后，每题接着上一题的状态做。'
    if(phase==='running')return $('opAutoStart').checked?'Esc 退出自动起表，其他键停表':'做完按任意键停表'
    if(phase==='input')return '按黄顶绿前输入刚才执行的手序。'
    if(phase==='ready')return session.armed!=null?'松开后显示新题':manual?
      hold()+'按下空格，松开起表':
      '松开空格起表，任意键停表。'
    return ''
  }
  const cube=opCube($('opQuestion'),cameraAngle,angle=>{cameraAngle=angle;remember()})
  $('opResetView').onclick=cube.reset
  function paintQuestion(){
    const question=preview?.question||(session.attempt||session.last)?.question
    const key=[view,session.mode,question?.state].join('/')
    if(key===shownQuestion)return
    shownQuestion=key
    const item=globalThis.GE_FORMULAS[session.mode].find(c=>c.id===question?.id)
    $('opCase').textContent=item?.name||'出题后显示'
    $('opReferenceAlg').textContent=question?.alg||''
    const methods=item?.methods||[]
    $('opReferenceAlg').hidden=!question||question.alg===methods[0]?.alg
    $('opMethods').replaceChildren(...methods.map((m,i)=>{
      const row=el('div','op-method'),body=el('div')
      body.append(el('small','',[(i?'替代手法 '+i:'标准手法'),m.source].filter(Boolean).join(' · ')))
      const standard=!i&&$('opReferenceAlg').hidden
      if(standard)row.classList.add('op-primary-method')
      body.append(el('code','',m.alg))
      row.append(formulaIcon(item,m.alg),body)
      return row
    }))
    const flat=$('opFlat')
    flat.hidden=view!=='icon'
    cube.root.hidden=$('opResetView').hidden=view!=='cube'
    $('opViewHint').textContent=view==='cube'?'拖动魔方调整视角':'图标下方为前面'
    if(view==='cube'){
      flat.replaceChildren()
      return cube.show(question?.state??solvedState,!question)
    }
    cube.cancel()
    if(question)return flat.replaceChildren(picture(question.state,question.mode))
    const cover=el('div','op-cover')
    for(let i=0;i<9;i++)cover.append(el('span','',i===4?session.mode:''))
    flat.replaceChildren(cover)
  }
  // 仅演示构建在无记录时使用样例，绝不写入练习历史。
  function loadRows(mode){
    rows=history.read(mode)
    examples=null;preview=null
    if(!globalThis.GE_BUILD?.opDemo||rows.length)return
    const cases=globalThis.GE_FORMULAS[mode].filter(c=>!c.skip&&c.methods.length)
    examples=Array.from({length:16},(_,i)=>{
      const item=cases[(i*7+(mode==='OLL'?32:4))%cases.length]
      const question=makeQuestion(mode,{id:item.id,angle:0})
      const observationMs=540+i*137%960,executionMs=1250+i*283%1230
      return {id:'sample-'+i,at:Date.now()-i*60000,caseId:item.id,method:{grip:item.methods[0].grip},question,name:item.name,state:question.state,correct:i!==4&&i!==11,
        ms:observationMs+executionMs+80,timing:{observationMs,executionMs,steps:item.methods[0].referenceSteps,executionTps:item.methods[0].referenceSteps*1000/executionMs}}
    })
    preview=examples[0]
  }
  function inspect(row){
    if(session.busy||session.phase==='before')return
    let question=row.question
    if(!question&&globalThis.GE_FORMULAS[session.mode].some(c=>c.id===row.caseId)){
      for(let angle=0;angle<4;angle++){
        const q=makeQuestion(session.mode,{id:row.caseId,angle})
        if(q.state===row.state){question=q;break}
      }
    }
    if(!question)return
    backToPractice()
    preview=preview?.id===row.id?null:{...row,question}
    render()
  }
  function paintHistory(){
    if(shownRows===rows)return
    shownRows=rows
    const list=examples||rows,s=opStats(list)
    $('opCount').textContent=(examples?'示例 · ':'')+list.length+' 把'
    $('opStorage').textContent=examples?'示例数据 · 不计入成绩':'仅保存在此浏览器'
    $('opStats').replaceChildren()
    for(const [label,value] of [['正确率',s.rate==null?'—':Math.round(s.rate*100)+'%'],['平均',clock(s.mean,2)],
      ['近 12 次',clock(s.recent,2)],['最快',clock(s.best,2)]]){
      const box=el('div')
      box.append(el('span','',label),el('b','',value))
      $('opStats').append(box)
    }
    $('opHistory').replaceChildren(...list.map(r=>{
      const item=el('li'),button=el('button','op-columns'),t=r.timing
      button.type='button';button.dataset.id=r.id
      button.title=r.name+' · '+verdict(r)
      button.setAttribute('aria-label',button.title+' · '+clock(r.ms,2)+' 秒')
      button.append(/^[URFDLB]{54}$/.test(r.state)?picture(r.state):el('span','','—'),
        el('b',r.correct?'':r.uncertain?'uncertain':'wrong',clock(r.ms,2)),
        el('span','op-observation',clock(t?.observationMs,2)),el('span','op-execution',clock(t?.executionMs,2)),
        el('span','op-tps',Number.isFinite(t?.executionTps)?t.executionTps.toFixed(2):'—'))
      button.onclick=()=>{button.blur();inspect(r)}
      item.append(button)
      return item
    }))
    $('opEmpty').hidden=list.length>0
    $('opClear').hidden=!rows.length
    $('opClear').title='共 '+rows.length+' 条 '+session.mode+' 记录'
    onHistory()
  }
  function paintTime(){
    const {phase,attempt,last}=session
    const ms=phase==='running'?Math.max(0,performance.now()-attempt.start):preview?.ms??attempt?.ms??last?.ms??0
    $('opTime').textContent=clock(ms,2)
  }
  function render(){
    const {phase,attempt,last,mode,source}=session
    if(attempt||phase==='before')preview=null
    const result=preview||last
    const running=phase==='running',manual=source==='manual'
    page.dataset.phase=phase;page.dataset.mode=mode;page.dataset.source=source;page.dataset.view=view
    for(const b of page.querySelectorAll('[data-op-view]')){
      b.setAttribute('aria-pressed',String(b.dataset.opView===view));b.disabled=running
    }
    camera.opFast=!manual&&['before','running','after'].includes(phase)
    camera.opTracking=!manual&&(running||phase==='after')
    page.dataset.verdict=result?(result.uncertain?'uncertain':result.correct?'correct':'wrong'):''
    page.dataset.armed=String(session.armed!=null)
    if(phase!==shownPhase||phase==='ready')onGroupChange()
    for(const b of page.querySelectorAll('[data-op-source]')){
      b.setAttribute('aria-pressed',String(b.dataset.opSource===source))
      b.disabled=running||phase==='solving'||b.dataset.opSource==='camera'&&!visionAvailable
      if(!visionAvailable&&b.dataset.opSource==='camera')b.title='当前版本缺少三阶识别内核'
    }
    $('opStatus').textContent=phase!=='ready'?titles[phase]:session.armed!=null?'松开起表':last?'下一题已就绪':titles.ready
    const text=[session.notice,hint()].filter(Boolean).join(' ')
    if($('opHint').textContent!==text)$('opHint').textContent=text
    paintQuestion();paintTime();paintHistory()
    const selected=preview?.id||lastRow?.id
    const old=$('opHistory').querySelector('[aria-current]')
    if(old?.dataset.id!==selected){
      old?.removeAttribute('aria-current')
      if(selected)$('opHistory').querySelector('[data-id="'+CSS.escape(selected)+'"]')?.setAttribute('aria-current','true')
    }
    $('opLast').textContent=preview?(examples?'示例':'记录'):!last?'':lastRow?'上一题':'上一题 · 已剔除'
    $('opVerdict').textContent=result?verdict(result):''
    if(result?.uncertain)$('opTiming').textContent='未能还原手序，未计入正确率。'
    else $('opTiming').replaceChildren(...timing(preview?.timing||last?.trace))
    $('opTiming').hidden=!$('opTiming').textContent
    $('opName').textContent=preview?.name||last?.question.name||''
    $('opProgress').hidden=phase!=='before'&&phase!=='after'
    $('opProgress').max=mode==='PLL'?6:14
    $('opProgress').value=session.seen

    $('opConnect').hidden=phase!=='offline'
    $('opConfirm').hidden=phase!=='confirm'
    $('opRescan').hidden=phase!=='blocked'||!attempt
    $('opResync').hidden=manual||phase==='offline'||!$('opRescan').hidden
    $('opResync').disabled=!!attempt||!['ready','blocked'].includes(phase)
    $('opResync').className=phase==='blocked'?'primary':'light'
    $('opAbandon').hidden=!attempt||running
    $('opEntry').hidden=phase!=='input'
    $('opRepeat').hidden=!!preview||!last||phase!=='ready'
    $('opDiscard').hidden=!!preview||!last||!lastRow
    const entered=phase!==shownPhase
    if(entered){
      shownPhase=phase
      if(phase==='input'){
        $('opAlg').value='';$('opEntryError').textContent=''
        $('opAlg').focus({preventScroll:true})
      }else if(page.contains(document.activeElement)&&document.activeElement!==page)page.focus({preventScroll:true})
    }

    $('opRandom').checked=session.randomAngle;$('opStrict').checked=strict()
    $('opRandom').disabled=session.busy
    $('opStrict').disabled=session.busy||mode!=='PLL'
    $('opStrictNote').textContent=mode==='PLL'?'末尾顶层也要对齐':'仅用于 PLL'
    $('opCamera').disabled=$('opClear').disabled=running
    $('opCameraCard').hidden=manual
    paintCamera()
    if(running&&entered)reveal()
    if(running&&!frame)frame=requestAnimationFrame(loop)
  }
  // 起表前可能停在历史记录附近。为拍表后的手序框或成绩预留空间，避免输入时浏览器滚动。
  function reveal(){
    const top=$('opQuestion').getBoundingClientRect().top,bottom=$('opTime').getBoundingClientRect().bottom
    const limit=Math.max(0,$('opPad').parentElement.getBoundingClientRect().top)
    if(top<limit||bottom+90>innerHeight)$('opPad').scrollIntoView({block:'start',behavior:'instant'})
  }
  function paintCamera(){
    const video=$('opPreview'),stream=active&&session.source==='camera'&&camera.stream||null
    if(video.srcObject!==stream){
      video.srcObject=stream
      if(stream)video.play().catch(()=>{})
    }
    $('opNoVideo').hidden=!!stream
    const {crop,opRoi:roi}=camera,{videoWidth:w,videoHeight:h}=video
    // viewBox 与视频同尺寸，缩放和留黑边的方式同 object-fit:contain，框始终对应实际送去识别的区域。
    const frame=$('opFrame'),framed=!!(stream&&roi&&w&&h)
    frame.toggleAttribute('hidden',!framed)
    if(framed){
      const side=roi.size*Math.min(w,h),rect=frame.firstElementChild
      frame.setAttribute('viewBox',[0,0,w,h].join(' '))
      for(const [k,v] of Object.entries({x:roi.x*w-side/2,y:roi.y*h-side/2,width:side,height:side}))rect.setAttribute(k,v)
    }
    $('opCentered').checked=camera.opCentered&&!crop
    $('opCentered').disabled=!!crop||session.phase==='running'
    const text=crop?'正在使用相机设置中的固定取景。在那里点“恢复自动跟踪”后，可重新选择居中取景。':
      camera.opCentered?'将魔方放在框内，尽量占满，四周略留边。识别不到时可取消勾选，改用自动追踪。':
      '正在自动追踪魔方。识别慢或不稳时，建议勾选居中取景。'
    if($('opFramingHint').textContent!==text)$('opFramingHint').textContent=text
  }
  function loop(){
    frame=null
    if(!active||session.phase!=='running')return
    paintTime()
    frame=requestAnimationFrame(loop)
  }

  function open(mode){
    if(active)return setMode(mode)
    if(!canOpen())return toast('请先结束当前操作，再进入 OP 练习')
    if(mode==='OLL'||mode==='PLL')session.mode=mode
    active=true;held=null
    if(mode)remember()
    page.hidden=false
    page.scrollTop=0
    loadRows(session.mode);shownRows=shownQuestion=shownPhase=null;lastRow=null
    onActive(true)
    session.clear()
    session.sync()
    page.focus({preventScroll:true})
    ticker=setInterval(()=>{
      if(document.hidden||blocked())session.touch()
      session.tick()
      // 相机窗口关闭时没有通知，在这里同步取景设置。
      paintCamera()
    },500)
  }
  function close(){
    if(!active)return
    active=false
    cube.cancel()
    clearInterval(ticker)
    cancelAnimationFrame(frame);frame=null
    // 未判定的题直接丢弃，不写入任何记录。
    session.clear()
    $('opPreview').srcObject=null
    page.hidden=true
    onActive(false)
  }
  function setMode(mode){
    if(session.phase==='running'||session.phase==='solving'||mode===session.mode)return
    $('history').scrollTop=0
    loadRows(mode);lastRow=null
    session.setMode(mode)
    remember()
  }

  for(const b of page.querySelectorAll('[data-op-view]'))b.onclick=()=>{
    view=b.dataset.opView
    remember();render()
  }
  for(const b of page.querySelectorAll('[data-op-source]'))b.onclick=()=>{session.setSource(b.dataset.opSource);remember()}
  $('opConnect').onclick=$('opCamera').onclick=()=>{session.release();connect()}
  $('opConfirm').onclick=()=>session.confirm()
  $('opResync').onclick=()=>session.sync()
  $('opRescan').onclick=()=>session.rescan()
  $('opAbandon').onclick=()=>session.abandon()
  $('opRepeat').onclick=()=>session.repeat()
  $('opDiscard').onclick=()=>{
    if(!lastRow)return
    stored(history.remove(session.mode,lastRow.id))
    lastRow=null;rows=history.read(session.mode)
    render()
  }
  $('opClear').onclick=()=>{
    if(!confirm('清空全部 '+session.mode+' 练习记录？此操作无法撤销。'))return
    stored(history.clear(session.mode))
    lastRow=preview=null;rows=[]
    render()
  }
  $('opAutoStart').onchange=()=>{remember();render()}
  $('opRandom').onchange=()=>{session.configure({randomAngle:$('opRandom').checked});remember()}
  $('opStrict').onchange=()=>{session.configure({strictAUF:$('opStrict').checked});remember()}
  // 只换取景，不经过练习状态机，已拍表的成绩和已有扫描进度都保留。
  $('opCentered').onchange=()=>{camera.opCentered=$('opCentered').checked;remember();paintCamera()}
  $('opPreview').onloadedmetadata=$('opPreview').onresize=paintCamera
  $('opEntry').onsubmit=e=>{
    e.preventDefault()
    try{session.submit($('opAlg').value)}
    catch(error){$('opEntryError').textContent=error.message}
  }
  $('opAlg').oninput=()=>{$('opEntryError').textContent=''}

  // 鼠标点过的控件不保留焦点，空格继续用于计时。
  page.addEventListener('click',e=>{
    if(e.detail&&e.target.closest('button,summary,input[type=checkbox]'))document.activeElement?.blur()
  })

  const blocked=()=>!active||!$('analytics').hidden||!!document.querySelector('dialog:modal')
  const typing=e=>!!e.target.closest?.('input:not([type=checkbox]),textarea,select')
  const onControl=e=>!!e.target.closest?.('button,summary,input[type=checkbox]')&&e.target.matches(':focus-visible')
  window.addEventListener('keydown',e=>{
    if(blocked()||e.isComposing)return
    const code=e.code||e.key
    // 自动起表时 Esc 只关闭连练，保留当前计时。按住停表键时不要在手序框里输入重复字符。
    if(session.phase==='running'||(e.repeat&&held===code)){
      e.preventDefault();e.stopImmediatePropagation()
      if(!e.repeat){
        held=code
        if(code==='Escape'&&$('opAutoStart').checked){
          $('opAutoStart').checked=false
          remember()
          render()
          return
        }
        session.down(code,e.timeStamp)
      }
      return
    }
    if(code==='Escape'){
      e.preventDefault();e.stopImmediatePropagation()
      if(!e.repeat&&!session.escape())close()
      return
    }
    if(code!=='Space'||typing(e)||onControl(e)||e.ctrlKey||e.altKey||e.metaKey)return
    e.preventDefault();e.stopImmediatePropagation()
    if(!e.repeat)session.down('Space',e.timeStamp)
  },true)
  window.addEventListener('keyup',e=>{
    if(held===(e.code||e.key))held=null
    if(!active||e.code!=='Space')return
    if(session.armed==='Space'){
      e.preventDefault();e.stopImmediatePropagation()
      if(blocked())session.release()
      else session.up('Space',e.timeStamp)
    }
  },true)
  window.addEventListener('blur',()=>{held=null;cube.cancel();session.release()})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)session.release()})

  return {
    // 相机窗口内用的是原取景，选了居中取景时不拿那里的画面判定。
    points:data=>{if(active&&!(camera.opCentered&&!camera.crop&&blocked()))session.points(data)},
    cameraChanged:()=>{
      if(!active)return
      session.cameraChanged()
      paintCamera()
    },
    open,close,
    get mode(){return session.mode},
    get analysis(){return {family:session.mode,rows:examples||rows,example:!!examples}},
    get busy(){return session.busy||session.armed!=null},
    get locked(){return session.armed!=null||session.phase==='running'||session.phase==='solving'},
    get active(){return active}
  }
}
