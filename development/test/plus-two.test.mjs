import test from 'node:test'
import assert from 'node:assert/strict'
import {home,faces,applyNormalized,defaultScheme} from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {charts} from '../src/adapters/puzzles/333/vision/orientations.js'
import {checkStop,oneTurnAway,tailSupport,confirmedInTime} from '../src/adapters/puzzles/333/vision/stop.js'
import {manualPatch} from '../src/adapters/puzzles/333/vision/stop-rule.js'
import {readFileSync} from 'node:fs'
import {animationPlan,reconstruction} from '../src/adapters/puzzles/333/review/export-path.js'
import {analyze,finish} from '../src/adapters/puzzles/333/review/phases.js'
import {finishBlind} from '../src/adapters/puzzles/333/blind/bld-finish.js'
import {Gan} from '../src/adapters/puzzles/333/smart/gan.js'
import {targetOf} from '../src/core/projects.js'
import {scoreMs} from '../src/core/score.js'
import {trimmed} from '../src/station/timing.js'
import {rolling} from '../src/station/trends.js'
import {parseBackup} from '../src/storage/archive.js'
import {timing} from '../src/storage/diagnostics.js'

globalThis.GE_PHASES=JSON.parse(readFileSync(new URL('../src/data/phases.json',import.meta.url)))

function grid(state,view=charts[0][0],visible=27){
  const cells=new Float32Array(324)
  for(let i=0;i<visible;i++)cells[i*6+faces.indexOf(state[view.indices[i]])]=1
  return cells
}
const atStop=(rows,slack=35)=>checkStop(rows.map((_,i)=>.96+i*.04),rows,x=>x,{at:1,slack})
const stable=g=>atStop(Array(9).fill(g),160)
const away=move=>applyNormalized(home,move)
const base={mode:'standard',...targetOf({},'R U'),record_id:crypto.randomUUID(),stopped_at:Date.now(),
  duration_ms:12345,sync:{start:1}}
const clip={ok:false,info:{hz:25,videoSeconds:14},stopCheck:{status:'plus2'}}
const restore=async row=>(await parseBackup(JSON.stringify({version:1,records:[row]})))[0]

test('all 18 one-turn states, 24 orientations and mirrored views',()=>{
  for(const f of faces)for(const suffix of ['',"'","2"]){
    const state=away(f+suffix)
    assert(oneTurnAway(state))
    for(const view of charts.flat())assert.equal(stable(grid(state,view)).status,'plus2',f+suffix)
  }
})
test('solved, multiple moves, transient, ambiguous and occluded frames',()=>{
  const solved=grid(home),a=grid(away('U')),b=grid(away('R'))
  assert.equal(stable(solved).status,'match')
  for(const state of [away('M'),away('E2'),away('S'),applyNormalized(away('R'),'U')]){
    assert(!oneTurnAway(state))
    assert.equal(stable(grid(state)).status,'unsolved')
  }
  assert.equal(atStop([a,a,a,solved,solved,solved]).status,'pending')
  assert.notEqual(atStop([a,a,b,b,a,b]).status,'plus2')
  assert.notEqual(atStop([a,a]).status,'plus2')
  assert.notEqual(atStop([null,null,a,a,a,a],0).status,'plus2')
  assert.notEqual(stable(grid(away('R'),undefined,9)).status,'plus2')
  assert.equal(atStop([null,null,null]).status,'pending')
})
test('补录只复核暂时混色，需稳定多面和原容差内的完整手序',()=>{
  const solved=grid(home),mixed=grid(applyNormalized(away('R'),'U'))
  const times=[1,1.08,1.15,1.24,1.44,1.48,1.52,1.56]
  const rows=[mixed,mixed,mixed,null,solved,solved,solved,null]
  const mark={at:1,slack:160,tailMs:600}
  const gate=checkStop(times,rows,x=>x,mark)
  assert.equal(gate.status,'unsolved')
  const assist=(pictures,m=mark,g=gate)=>tailSupport(times,pictures,x=>x,m,g)
  assert(assist(rows))
  assert(!assist(rows,{at:1,slack:160}))
  assert(!assist(rows,mark,{status:'plus2'}))
  assert(!assist(rows,mark,{status:'match'}))
  assert(!assist(rows.with(4,null)))
  assert(!assist(rows.with(4,grid(home,undefined,9))))
  assert(!assist(rows.with(3,mixed)))
  assert(!assist(rows.with(7,mixed)))
  assert(!assist(rows,{...mark,tailMs:500}))
  const trial=frame=>({ok:true,events:[{frame}]})
  assert(confirmedInTime(trial(2),times,mark))
  assert(!confirmedInTime(trial(3),times,mark))
  assert(!confirmedInTime(trial(6),times,mark))
  assert(!confirmedInTime({ok:false},times,mark))
})
test('the penalty is independent of raw timing, solver completion and backup',async()=>{
  const row={...base,...await finish(base,clip)}
  assert.equal(row.dnf,false)
  assert.equal(row.result.ok,false)
  assert.equal(scoreMs(row),14345)
  assert.equal(timing(row).stop_s,13.345)
  assert.equal(timing(row).score_ms,14345)
  const saved=await restore(row)
  assert.equal(saved.duration_ms,12345)
  assert.equal(scoreMs(saved),14345)
  const accepted={...saved,...manualPatch(saved)}
  assert.equal(scoreMs(accepted),12345)
  const recovered=await restore(accepted)
  assert.equal(scoreMs({...recovered,...manualPatch(recovered)}),14345)
  const blind=finishBlind({...base,scheme:defaultScheme()},clip)
  assert(!blind.dnf&&!blind.result.ok)
  assert.equal(scoreMs({...base,...blind}),14345)
})
test('manual +2 replaces a stop DNF and undo restores it even after backup',async()=>{
  const row={...base,...await finish(base,{...clip,stopCheck:{status:'unsolved',conflicts:4}})}
  const manual={...row,...manualPatch(row,true)}
  assert.equal(manual.dnf,false)
  assert.equal(scoreMs(manual),14345)
  const restored=await restore(manual)
  assert.equal(scoreMs(restored),14345)
  const undo={...restored,...manualPatch(restored)}
  assert(undo.dnf)
  assert.equal(undo.stopCheck.status,'unsolved')
})
test('penalty affects rankings, averages and large windows exactly once',()=>{
  const rows=[1000,2000,3000,4000,5000].map((duration_ms,i)=>({duration_ms,stopped_at:i}))
  rows[0].stopCheck={status:'plus2'}
  assert.equal(trimmed(rows,5),10000/3)
  assert.equal(rolling(rows,5).points[0].value,10000/3)
  assert.equal(rolling(rows,5,'mean').points[0].value,3400)
  const large=Array.from({length:100},(_,i)=>({...rows[i%5],stopped_at:i}))
  assert.equal(rolling(large,100).points[0].value,trimmed(large,100))
})
test('smart cube requires a synced one-turn state',()=>{
  const gan=new Gan(()=>{})
  for(const [state,synced,expected] of [[away('R2'),true,true],[home,true,false],[away('R'),false,false]]){
    gan.start(1)
    Object.assign(gan.state,{facelets:state,synced})
    assert.equal(gan.stop(500).plus2,expected)
  }
})
test('unmarked recording uses the visible tail, stays out of averages and clears stale penalties',async()=>{
  const g=grid(away('U2'))
  const gate=checkStop([.84,.88,.92,.96,1],[g,g,g,g,g],x=>x,{at:1,slack:0,estimated:true})
  const row={...base,estimated:true,imported:true}
  Object.assign(row,await finish(row,{...clip,stopCheck:gate}))
  assert.equal(scoreMs(row),16000)
  assert.equal(rolling([row],1).points.length,0)
  Object.assign(row,await finish(row,{...clip,stopCheck:null}))
  assert.equal(scoreMs(row),14000)
})

test('verified +2 keeps all actual events, CFOP, TPS and the unsolved model through export and backup',async()=>{
  for(const face of faces)for(const suffix of ['',"'","2"]){
    const target=away(face+suffix)
    const stopCheck=stable(grid(target))
    const scramble=face+suffix+' B U'
    const source={...base,...targetOf({},scramble)}
    const events=[{move:"U'",sec:1.3,frame:32},{move:"B'",sec:1.7,frame:42}]
    const answer={...clip,ok:true,events,stopCheck}
    const row={...source,...await finish(source,answer)}
    assert.equal(row.analysis,'ready')
    assert(row.result.ok&&!row.dnf)
    assert.equal(row.result.final,target)
    assert.equal(row.result.phases.htm,2)
    assert.equal(row.tps,2000/row.duration_ms)
    assert.equal(scoreMs(row),row.duration_ms+2000)
    assert.equal(row.result.events.length,2)
    assert(reconstruction(row).endsWith('//+2'))
    for(const bottom of faces){
      const phases=await analyze(source.initial,row.result.events,row.duration_ms,bottom,undefined,25,stopCheck)
      assert.equal(phases.chapters.reduce((sum,c)=>sum+c.steps,0),2)
      assert.equal(phases.chapters.filter(ch=>ch.incomplete).length,1)
      assert(phases.chapters.every(c=>c.start<=c.end&&c.end<=events.length))
    }
    const plan=animationPlan(row)
    assert.equal(plan.frame(plan.duration).state,target)
    const saved=await restore(row)
    assert.equal(saved.result.final,target)
    assert.deepEqual(saved.result.phases,row.result.phases)
    const manual={...row,...manualPatch(row)}
    assert(!manual.result.ok)
    const restored=await restore(manual)
    assert.equal(manualPatch(restored).result.final,target)
  }
})
test('unverified or conflicting +2 paths never show an invented completion',async()=>{
  for(const moves of [["U'","R'"],["U'"],["R'"]]){
    const update=await finish(base,{...clip,ok:true,stopCheck:stable(grid(away('F'))),
      events:moves.map((move,i)=>({move,frame:i,sec:1+i/25}))})
    assert.equal(update.result.ok,false)
    assert(!update.result.events&&!update.dnf)
  }
  await assert.rejects(analyze(base.initial,[{move:"U'",ms:1}],100))
})
test('blind +2 keeps the tail beyond completed groups, and verifies the final state on restore',async()=>{
  const source={...base,mode:'blind',scheme:defaultScheme()}
  const update=finishBlind(source,{...clip,stopCheck:stable(grid(away('R'))),
    events:[{move:"U'",sec:1.2,frame:12}]})
  assert.equal(update.analysis,'ready')
  assert.equal(update.result.final,away('R'))
  assert(!update.result.blind.complete)
  assert.equal(update.result.events.length,1)
  const restored=await restore({...source,...update})
  assert.equal(restored.result.final,away('R'))
  assert.equal(animationPlan(restored).steps,1)
})
