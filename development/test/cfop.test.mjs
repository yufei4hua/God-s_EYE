import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {timePhases,withPhaseTiming} from '../src/adapters/puzzles/333/review/phase-timing.js'
import {finish,analyze} from '../src/adapters/puzzles/333/review/phases.js'
import {finishBlind} from '../src/adapters/puzzles/333/blind/bld-finish.js'
import {defaultScheme} from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {Gan} from '../src/adapters/puzzles/333/smart/gan.js'
import {parseBackup} from '../src/storage/archive.js'
import {targetOf} from '../src/core/projects.js'
import {eligible} from '../src/station/trends.js'

globalThis.GE_PHASES=JSON.parse(readFileSync(new URL('../src/data/phases.json',import.meta.url)))
const base={mode:'standard',...targetOf({},'R U'),record_id:crypto.randomUUID(),stopped_at:Date.now(),
  duration_ms:300,sync:{start:1},verification:{status:'wrong'}}
const clip={ok:true,info:{hz:25,videoSeconds:2},stopCheck:{status:'match'},
  events:[{move:"U'",sec:.96,frame:1},{move:"R'",sec:1.52,frame:3}],times:[.9205,.96,1.48,1.52,1.56,1.6,1.64]}
const chapter=(name,start,end)=>({name,start,end,steps:end-start})
const close=(actual,expected)=>assert(Math.abs(actual-expected)<1e-6,actual+' vs '+expected)

test('25 FPS splits use frame starts, skip empty pairs and keep AUF and tail separate',()=>{
  const phases={htm:6,chapters:[chapter('XC',0,1),chapter('F2L 1',1,1),chapter('F2L 2',1,3),
    chapter('OLL',3,4),chapter('PLL',4,5),chapter('AUF',5,6),chapter('收尾',6,6)]}
  const stamps=[200,480,600,900,1040,1120].map(ms=>({ms}))
  const p=timePhases(phases,stamps,1200,25)
  assert.deepEqual(p.chapters.map(c=>[c.pauseMs,c.ms]),[[160,40],[null,null],[240,160],
    [260,40],[100,40],[40,40],[null,80]])
  assert.equal(p.chapters[2].tps,12.5)
  assert.equal(p.chapters[0].tps,25)
  assert.deepEqual(p.subtotals,{CF:600,OP:440})
  assert.equal(p.executionTps,6000/320)
  assert.equal(p.executionMs+p.pauseMs+80,1200)
  assert.equal(p.tps,5)
  const shared=timePhases(phases,stamps.map(e=>({...e,ms:200})),400)
  close(shared.executionMs,40)
  assert(shared.chapters.every(c=>!c.steps||c.ms>0&&Number.isFinite(c.tps)))
  assert.equal(timePhases(phases,[{}],1200).subtotals,null)
})

test('legacy rows use their measured frame rate without changing stored chapters',()=>{
  const phases={htm:2,chapters:[chapter('Cross',0,1),chapter('ZBLL',1,2),chapter('收尾',2,2)]}
  const row={duration_ms:700,result:{events:[{ms:120},{ms:480}],info:{hz:50},phases}}
  const updated=withPhaseTiming(row)
  assert.equal(updated.result.phases.chapters[0].ms,20)
  assert.deepEqual(updated.result.phases.subtotals,{CF:120,OP:360})
  assert.equal(withPhaseTiming(updated),updated)
  assert.equal(phases.chapters[0].ms,undefined)
})

test('visual mismatch is advisory even on failure, stop verdict remains independent',async()=>{
  for(const ok of [true,false]){
    const patch=await finish(base,{...clip,ok})
    assert.equal(patch.check,'wrong')
    assert(!patch.wrong&&!patch.dnf&&!patch.prestart&&!patch.result.late_turns)
    assert.equal(patch.analysis,ok?'ready':'failed')
    assert(eligible({...base,...patch}))
  }
  const rejected=await finish(base,{...clip,stopCheck:{status:'unsolved'}})
  assert(rejected.dnf&&!rejected.result.ok)
})

test('negative and late events survive backup without triggering penalties',async()=>{
  const patch=await finish(base,clip)
  const {events,phases}=patch.result
  close(events[0].ms,-40)
  close(events[0].frameMs,39.5)
  assert(phases.timed)
  const [restored]=await parseBackup(JSON.stringify({version:1,records:[{...base,...patch}]}))
  assert(!restored.wrong&&!restored.dnf&&!restored.prestart&&!restored.result.late_turns)
  assert.equal(restored.check,'wrong')
  assert.deepEqual(restored.result.phases,phases)
  const single=await analyze(targetOf({},'R').initial,[{move:"R'",ms:0}],0,'D')
  assert.equal(single.executionMs,40)
  assert.equal(single.executionTps,25)
  const estimated=await finish({...base,...targetOf({},'R'),estimated:true},{...clip,events:[clip.events[1]]})
  close(estimated.duration_ms,40)
  close(estimated.tps,25)
  close(estimated.result.phases.spanMs,40)
})

test('blind and GAN retain moves during inspection without a new DNF',()=>{
  const result=finishBlind({...base,mode:'blind',scheme:defaultScheme()},clip)
  assert(result.result.ok&&!result.dnf&&!result.prestart)
  const gan=new Gan(()=>{})
  gan.observe(0)
  gan.inspection.push({move:"U'",at:500})
  gan.start(600)
  const {moves}=gan.stop(700)
  assert.deepEqual(moves,[{move:"U'",ms:-100}])
})
