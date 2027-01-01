// OP 练习的状态机。不接触 DOM，题库、判定和扫描由调用方传入。
// offline 等相机，before 扫描初态，confirm 手输模式确认前置条件，ready 可起表，
// running 计时，after 读末态，solving 双向解算，input 手输手序，blocked 等用户重新同步。
export const solvedState=[...'URFDLB'].map(f=>f.repeat(9)).join('')
// 相机送帧有延迟，拍表瞬间仍可能收到停表前的画面。
const freshSec=.15
const stallSec=45
// 超过该时间没有任何识别结果时先提示，不中断扫描。
const quietSec=4
const bounceMs=100

export class OpSession {
  constructor({makeQuestion,allowed,judge,play,Scanner,solve,connected,autoStart=()=>false,now=()=>performance.now()/1000,changed=()=>{},finished=()=>{}}){
    Object.assign(this,{makeQuestion,allowed,judge,play,Scanner,solve,connected,autoStart,now,changed,finished})
    this.mode='OLL';this.source='camera'
    this.randomAngle=true;this.strictAUF=false
    this.clear()
  }
  clear(){
    this.phase='offline';this.armed=null;this.notice=''
    this.before=this.next=this.attempt=this.last=this.scanner=null
    this.resetScan(0)
  }
  resetScan(t){
    this.seen=this.peak=0;this.hint=''
    this.frames=0;this.quiet=false
    this.progressAt=this.frameAt=t
  }
  get busy(){return this.phase==='running'||!!this.attempt}
  enter(phase,notice=''){
    this.phase=phase;this.notice=notice
    this.armed=null
    if(phase!=='before'&&phase!=='after')this.scanner=null
    this.changed()
  }

  // 丢弃当前题和不再可信的实体状态，从头同步。
  sync(notice=''){
    this.attempt=this.before=this.next=null
    if(this.source==='manual')return this.enter('confirm',notice)
    if(this.connected())this.scan('before',notice)
    else this.enter('offline',notice)
  }
  scan(phase,notice='',from=this.now()+freshSec){
    this.scanner=new this.Scanner(this.mode,{assumeF2L:true})
    this.from=from
    this.resetScan(from)
    this.enter(phase,notice)
  }
  rescan(){
    if(!this.attempt)return this.sync()
    if(this.phase!=='blocked')return
    if(this.connected())this.scan('after')
    else this.enter('offline')
  }
  // 判定只看相对变化，实体满足前置条件即可，统一以复原态作为虚拟基准。
  confirm(){
    if(this.phase==='confirm')this.ready(solvedState)
  }
  ready(state,notice='',startNow=false){
    this.before=state;this.attempt=null
    try{this.draw()}
    catch(e){return this.enter('blocked','无法生成题目 · '+e.message)}
    if(startNow)return this.start(this.now()*1000)
    this.enter('ready',notice)
  }
  // 题目在起表前抽好，页面只在起表后读取 attempt。
  draw(id){
    const make=()=>this.makeQuestion(this.mode,{randomAngle:this.randomAngle,...(id==null?{}:{id})})
    this.next=make()
    if(id==null&&this.last&&this.next.id===this.last.question.id)this.next=make()
  }
  repeat(){
    if(this.phase!=='ready'||!this.last)return
    this.draw(this.last.question.id)
    this.enter('ready','下一题重练 '+this.last.question.name)
  }
  configure({randomAngle=this.randomAngle,strictAUF=this.strictAUF}){
    if(this.busy)return false
    this.randomAngle=randomAngle;this.strictAUF=strictAUF
    if(this.phase==='ready')this.ready(this.before)
    return true
  }
  setMode(mode){
    if(this.phase==='running'||this.phase==='solving')return false
    if(mode===this.mode)return true
    const state=this.phase==='ready'?this.before:null
    this.mode=mode;this.last=null
    // 手输的虚拟基准不能证明实体顶面已经全黄，进入 PLL 要重新确认。
    const known=this.source==='camera'||mode==='OLL'
    if(state&&known&&this.allowed(state,mode))this.ready(state)
    else this.sync()
    return true
  }
  setSource(source){
    if(this.phase==='running'||this.phase==='solving')return false
    if(source===this.source)return true
    const state=source==='manual'&&this.phase==='ready'?this.before:null
    this.source=source
    if(state)this.ready(state)
    else this.sync()
    return true
  }

  // 返回 true 表示这次按下已被计时使用。
  down(input,t){
    if(this.phase==='running'){
      if(t-this.attempt.start<bounceMs)return true
      this.stop(t)
      return true
    }
    if(this.phase!=='ready'||this.armed!=null)return false
    this.armed=input
    this.changed()
    return true
  }
  up(input,t){
    if(this.armed!==input)return
    // 换阶段时会清除 armed，扫描期间按住的键不会在就绪后误起表。
    this.start(t)
  }
  start(t){
    this.attempt={question:this.next,before:this.before,start:t,rows:[],times:[]}
    this.next=this.last=null
    this.enter('running')
  }
  release(){
    if(this.armed==null)return
    this.armed=null
    this.changed()
  }
  stop(t){
    this.attempt.ms=t-this.attempt.start
    this.attempt.stop=t
    this.attempt.stoppedAt=Date.now()
    if(this.source==='manual')this.enter('input')
    else if(this.connected())this.scan('after','',t/1000+freshSec)
    else this.enter('offline')
  }
  abandon(){
    if(!this.attempt)return
    this.sync('本题已放弃，不计成绩。')
  }
  // 返回 false 时没有可以取消的操作，页面据此退出。
  escape(){
    if(this.armed!=null)this.release()
    else if(this.attempt)this.abandon()
    else return false
    return true
  }

  points({grid,stamp,row}){
    const a=this.attempt
    // 仅本题留格心和拟合数据。逐次降采样，限制长时间观察时的内存占用。
    if(row&&a&&(this.phase==='running'||this.phase==='after')){
      const ms=stamp*1000-a.start
      if(ms>=0&&ms>(a.times.at(-1)??-1)&&ms<=(a.ms??Infinity)+200){
        if(a.times.length===720){
          a.times=a.times.filter((_,i)=>!(i%2))
          a.rows=a.rows.filter((_,i)=>!(i%2))
        }
        a.times.push(ms);a.rows.push(row)
      }
    }
    if(!this.scanner||!(stamp>=this.from))return
    this.frames++;this.frameAt=stamp;this.quiet=false
    let report
    try{report=this.scanner.add(grid,stamp)}
    catch(e){return this.enter('blocked','识别出错 · '+e.message+'。请重新扫描，仍有问题时检查相机设置或刷新页面。')}
    this.seen=report.seen||0
    // 旧证据会过期，只有看清的色块数创新高才算进展。
    if(this.seen>this.peak){this.peak=this.seen;this.progressAt=stamp}
    this.hint=report.hint||''
    if(report.status==='pending'){
      this.tryPartial(stamp)
      return this.changed()
    }
    if(this.phase==='before'){
      if(report.status==='ready'&&this.allowed(report.state,this.mode))this.ready(report.state)
      else this.enter('blocked',report.status==='invalid'&&this.hint||this.requirement)
    }else if(report.status==='ready'&&this.solve)this.trace(report.state)
    else if(report.status==='ready')this.settle(report.state)
    else this.record({correct:false,canContinue:false,virtualEnd:null},null,this.hint)
  }
  tryPartial(stamp){
    if(this.phase!=='after'||!this.solve||this.attempt.probed||stamp-this.from<.25)return
    this.attempt.probed=true
    this.trace(null)
  }
  async trace(after){
    const attempt=this.attempt
    const scanner=this.scanner
    if(after)this.enter('solving')
    const {rows,times,before,ms:duration}=attempt
    let trace=null
    try{trace=await this.solve({rows,times,before,after,mode:this.mode,duration})}
    catch{/* 画面不足或内核失败时也保留实测总时间和末态。 */}
    if(this.attempt!==attempt)return
    if(!after){
      if(this.phase!=='after'||this.scanner!==scanner||!trace?.end||
        !this.allowed(trace.end,this.mode)||!scanner.compatible(trace.end))return
      after=trace.end
    }else if(this.phase!=='solving')return
    this.settle(after,trace)
  }
  get requirement(){
    return this.mode==='PLL'?'PLL 需要前两层完整且顶面全黄，请先处理好再扫描。':'OLL 需要前两层完整，请先处理好再扫描。'
  }
  tick(t=this.now()){
    if(this.phase==='offline'&&this.source==='camera'&&this.connected())return this.cameraChanged()
    if(!this.scanner)return
    this.tryPartial(t)
    if(this.solve&&this.phase==='after'&&t-this.from>3)
      return this.enter('blocked','手序未能确认，可能有误。请保持末态，露出顶面和两个侧面后重新识别，或放弃本题。')
    if(t-this.progressAt>stallSec)return this.enter('blocked',this.stallNotice)
    const quiet=t-this.frameAt>quietSec
    if(quiet!==this.quiet){this.quiet=quiet;this.changed()}
  }
  // 相机设置打开或页面在后台时不计入超时。
  touch(t=this.now()){
    if(this.scanner)this.progressAt=this.frameAt=Math.max(this.from,t)
  }
  get stallNotice(){
    if(!this.frames)return '一直没有收到识别结果，可能是相机断流或识别引擎加载失败。请在相机设置中确认画面正常后重新扫描，仍无响应时刷新页面。'
    if(!this.peak)return '画面中没有找到魔方。请调整取景和光线后重新扫描。'
    return '长时间没有看清新的色块。请避开反光和手指遮挡，换个角度重新扫描。'
  }
  cameraChanged(){
    if(this.source!=='camera')return
    if(this.connected()){
      if(this.phase==='offline')this.attempt?this.scan('after'):this.scan('before')
      return
    }
    // 计时中断线不影响成绩，拍表后再引导重连。
    if(this.phase==='running'||this.phase==='offline'||this.phase==='solving')return
    this.before=this.next=null
    this.enter('offline','相机已断开。')
  }

  submit(alg){
    if(this.phase!=='input')return
    if(!alg.trim())throw Error('请输入刚才执行的手序')
    const after=this.play(this.attempt.before,alg)
    this.attempt.manualAlg=alg
    this.settle(after)
  }
  settle(after,trace){
    let result
    try{result=this.judge(this.attempt.question,this.attempt.before,after,{strictAUF:this.strictAUF})}
    catch(e){return this.enter('blocked','判定失败 · '+e.message)}
    // 端点已能证伪错误公式。没有追踪到路径时，不把端点相符冒充解算成功。
    this.record({...result,trace,uncertain:trace===null&&result.correct},after)
  }
  record({correct,canContinue,virtualEnd,trace,uncertain=false},after,reason=''){
    const {question,ms,manualAlg,stoppedAt}=this.attempt
    this.last={question,ms,correct:correct&&!uncertain,virtualEnd,trace,uncertain}
    this.attempt=null
    this.finished(this.last,{manualAlg,stoppedAt})
    if(canContinue&&this.source==='camera'&&!this.connected())this.enter('offline')
    else if(canContinue)this.ready(after,'',this.last.correct&&this.autoStart())
    else{
      this.before=this.next=null
      const notice=(reason||(this.mode==='PLL'?'前两层或黄色顶面已被破坏':'前两层已被破坏'))+'。本题记为错误'
      if(this.source==='manual')this.enter('confirm',notice+'。')
      else this.enter('blocked',notice+'，处理好魔方后重新扫描。')
    }
  }
}

const key='godseye.op.v1.'
const limit=500
const validRow=r=>r&&typeof r.id==='string'&&Number.isFinite(r.ms)&&typeof r.correct==='boolean'
// 每次写入前重新读取，避免覆盖另一个窗口刚保存的记录。
export class OpHistory {
  constructor(storage){this.storage=storage;this.memory=new Map()}
  get(name){
    // 上次写入失败时，本机存储里是旧值，以内存为准直到写入恢复。
    if(this.memory.has(name))return this.memory.get(name)
    try{return JSON.parse(this.storage.getItem(key+name))}catch{return null}
  }
  set(name,value){
    try{
      this.storage.setItem(key+name,JSON.stringify(value))
      this.memory.delete(name)
      return true
    }catch{
      this.memory.set(name,value)
      return false
    }
  }
  read(mode){
    const rows=this.get(mode)
    return Array.isArray(rows)?rows.filter(validRow):[]
  }
  add(mode,row){return this.set(mode,[row,...this.read(mode)].slice(0,limit))}
  remove(mode,id){return this.set(mode,this.read(mode).filter(r=>r.id!==id))}
  clear(mode){return this.set(mode,[])}
}
// 平均只计正确的题，错误单独体现在正确率中。
export function opStats(rows){
  const rated=rows.filter(r=>!r.uncertain)
  const good=rated.filter(r=>r.correct).map(r=>r.ms)
  const mean=list=>list.length?list.reduce((s,v)=>s+v,0)/list.length:null
  return {count:rows.length,rate:rated.length?good.length/rated.length:null,
    mean:mean(good),recent:mean(good.slice(0,12)),best:good.length?Math.min(...good):null}
}
