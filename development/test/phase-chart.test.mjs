import {test} from 'node:test'
import assert from 'node:assert/strict'
import {phaseSeries,spread} from '../src/adapters/puzzles/333/review/phase-chart.js'
import {timePhases} from '../src/adapters/puzzles/333/review/phase-timing.js'

test('手速按原始计时的十分之一居中统计，包含同帧步骤，忽略起表前动作',()=>{
  const events=[-120,500,500,1499,1500,10040].map(ms=>({ms}))
  const chapters=[
    {name:'XC',start:0,end:3,steps:3},
    {name:'F2L 1',start:3,end:3,steps:0},
    {name:'PLL',start:3,end:6,steps:3},
    {name:'收尾',start:6,end:6,steps:0}
  ]
  const phases=timePhases({chapters,htm:6},events,10000,25)
  const data=phaseSeries(phases,events,10000)
  assert.equal(data.total,10040)
  assert.equal(data.windowMs,1000)
  assert.equal(data.count(0),0)
  assert.equal(data.speed(1000),3)
  assert.equal(data.speed(1001),2)
  assert.deepEqual(data.segments.map(s=>[s.i,s.type,s.a,s.b]),[
    [0,'move',0,500],[2,'pause',500,1459],[2,'move',1459,10040]
  ])
})

test('单步、收尾和无时间戳旧记录',()=>{
  const events=[{ms:700}]
  const chapters=[{name:'Cross',start:0,end:1,steps:1},{name:'收尾',steps:0}]
  const phases=timePhases({chapters,htm:1},events,13630,25)
  const data=phaseSeries(phases,events,13630)
  assert.equal(data.windowMs,1363)
  assert.equal(data.speed(700),1000/1363)
  assert.deepEqual(data.segments.map(s=>[s.type,s.ms]),[['pause',660],['move',40],['tail',12930]])
  assert.equal(phaseSeries(timePhases({chapters,htm:1},[{}],13630),[{}],13630),null)
})

test('时间轴两端密集停滞标签仍按先后顺序互相错开',()=>{
  assert.deepEqual(spread([2,4,50,91,92],9,91,20),[9,29,50,71,91])
})
