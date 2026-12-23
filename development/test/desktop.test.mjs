import test from 'node:test'
import assert from 'node:assert/strict'
import {Details} from '../src/local/details.js'
import {Timer} from '../src/station/timing.js'
import {viewBasis} from '../src/adapters/puzzles/333/review/view-math.js'
import {slotYaw} from '../src/adapters/puzzles/333/review/model-state.js'

test('观察期短按不切断观察，满 200 ms 松开才计时，停表取按下时刻',()=>{
  let result,observations=0
  const timer=new Timer({
    observe:()=>{observations++;return {mode:'standard'}},
    run:()=>{},stop:payload=>{result=payload}
  })
  timer.down(10);timer.up(30)
  timer.down(60,200);timer.up(259.99)
  assert.equal(timer.phase,'inspection')
  assert.equal(timer.armed,false)
  timer.down(350,200)
  assert.equal(timer.ready(549.999),false)
  assert.equal(timer.ready(550),true)
  timer.up(550)
  assert.equal(timer.phase,'running')
  timer.down(2000)
  assert.equal(observations,1)
  assert.equal(result.inspection_ms,520)
  assert.equal(result.duration_ms,1450)
})

test('左后机位看 U/L/B，选手复盘从 U/L/F 取景',()=>{
  const visible=eye=>eye.map((x,i)=>x>0?'RUF'[i]:'LDB'[i]).join('')
  assert.equal(visible(viewBasis('backLeft').slice(6)),'LUB')
  const yaw=slotYaw('D','LF')*180/Math.PI
  assert.equal(visible(viewBasis('front',28,yaw).slice(6)),'LUF')
})

test('停表后旧把迟到的读取不会覆盖新把，主动选择历史成绩仍然有效',async()=>{
  const shown=[]
  const store={get:id=>({record_id:id}),media:()=>null}
  const detail=new Details({store,inFlight:new Set(),canOpen:()=>true})
  detail.draw=r=>shown.push(r.record_id)
  const pending=detail.show('previous')
  detail.reserve('latest')
  await pending
  assert.deepEqual(shown,[])
  assert.equal(detail.targetId,'latest')
  await detail.show('latest')
  await detail.show('previous')
  assert.deepEqual(shown,['latest','previous'])
})

for(const mode of ['standard','blind']){
  test(mode+' 停表后 1000 ms 内忽略启动，不保留跨过冷却截止时刻的按键',()=>{
    let observed=0,stopped=0
    const timer=new Timer({
      observe:()=>{observed++;return {mode}},
      run:()=>{},stop:()=>stopped++
    })
    timer.down(10);timer.up(220)
    if(mode==='standard'){timer.down(300,200);timer.up(500)}
    timer.down(1000)
    assert.equal(stopped,1)
    assert.equal(timer.down(1000),false)
    timer.up(1100)
    assert.equal(timer.down(1999.999,200),false)
    assert.equal(timer.armed,false)
    timer.up(2400)
    assert.equal(timer.phase,'idle')
    assert.equal(observed,1)
    assert(timer.down(2500,200))
    timer.up(2700)
    assert.equal(observed,2)
    if(mode==='standard'){timer.down(2800,200);timer.up(3000)}
    timer.down(3500)
    assert(timer.down(4500))
    assert(timer.armed)
  })
}
