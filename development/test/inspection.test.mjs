import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {targetOf} from '../src/core/projects.js'
import {analyze,finish,reviewHistory,reviewMoves} from '../src/adapters/puzzles/333/review/phases.js'
import {timePhases} from '../src/adapters/puzzles/333/review/phase-timing.js'
import {searchWindow} from '../src/adapters/puzzles/333/vision/search-window.js'
import {parseBackup} from '../src/storage/archive.js'
import {scoreMs} from '../src/core/score.js'

globalThis.GE_PHASES=JSON.parse(readFileSync(new URL('../src/data/phases.json',import.meta.url)))
const base={mode:'standard',...targetOf({},'R U'),record_id:crypto.randomUUID(),stopped_at:Date.now(),
  duration_ms:13630,sync:{start:5}}
const events=(moves,ms)=>moves.split(' ').map((move,i)=>({move,ms:ms[i],sec:5+ms[i]/1000,frameMs:40,frame:i}))
const close=(v,target)=>assert(Math.abs(v-target)<1e-6,v+' vs '+target)
const restore=async row=>(await parseBackup(JSON.stringify({version:1,records:[row]})))[0]

test('search selects timestamps from 200 ms before start and restores original indices',()=>{
  for(const hz of [25,29]){
    const times=Array.from({length:80},(_,i)=>i/hz).filter((_,i)=>i!==17&&i!==19)
    const cut=times.length-3
    const result=searchWindow(times,times,cut,{start:1},rows=>{
      assert(rows[0]>=.8&&rows[0]<.8+1/hz)
      assert.equal(rows.at(-1),times[cut-1])
      return {ok:true,events:[{frame:4}],support:new Float32Array(rows.length*3).fill(1)}
    })
    const i=times.findIndex(t=>t>=.8)
    assert.equal(result.searchWindow.offset,i)
    assert.equal(result.events[0].frame,i+4)
    assert.equal(result.support.length,cut*3)
    assert.equal(result.support[3*i-1],0)
    assert.equal(result.support[3*i],1)
  }
})
test('failed search, ambiguous first frame and short clips fall back to the full input',()=>{
  const times=Array.from({length:50},(_,i)=>i/25)
  for(const fail of [()=>({ok:false}),()=>{throw Error('geometry')},()=>({ok:true,events:[{frame:0}]})]){
    const attempts=[]
    const result=searchWindow(times,times,48,{start:1},rows=>{
      attempts.push(rows.length)
      return rows[0]===0?{ok:true,events:[{frame:4}]}:fail()
    })
    assert.deepEqual(attempts,[28,48])
    assert.equal(result.events[0].frame,4)
    assert.equal(result.searchWindow.offset,0)
    assert(result.searchWindow.reason)
  }
  for(const mark of [{blind:true,start:1},{estimated:true,start:1},{start:0},{start:2.08},null]){
    searchWindow(times,times,50,mark,rows=>{assert.equal(rows.length,50);return {ok:true,events:[]}})
  }
})
test('cancelled inspection moves are separated before CFOP, preserving absolute timestamps and raw data',async()=>{
  const raw=events("F F' U' R'",[-4553,-4230,240,740])
  const patch=await finish(base,{info:{hz:25,videoSeconds:19},ok:true,events:raw,stopCheck:{status:'match'}})
  const {result}=patch
  assert.deepEqual(result.inspectionEvents.map(e=>e.move),['F',"F'"])
  assert.deepEqual(result.events.map(e=>e.move),["U'","R'"])
  assert.equal(result.events[0].frame,2)
  assert.equal(result.events[0].sec,raw[2].sec)
  assert.equal(result.phases.htm,2)
  close(result.phases.spanMs,13630)
  close(result.phases.pauseMs+result.phases.executionMs+result.phases.chapters.at(-1).ms,13630)
  assert.equal(raw.length,4)
  assert.equal(patch.dnf,false)
  const restored=await restore({...base,...patch})
  assert.equal(restored.result.inspectionEvents.length,2)
  assert.equal(restored.result.phases.htm,2)
  assert.equal(restored.tps,2000/13630)
})
test('legacy records are repaired on read without mutating storage or changing the manual bottom',async()=>{
  const raw=events("F F' R L R' L' U' R'",[-4553,-4300,-3500,-2200,-2100,-1950,280,570])
  const phases=await analyze(base.initial,raw,base.duration_ms,'D')
  phases.spanMs=18223
  const old={...base,result:{ok:true,events:raw,phases},tps:8000/13630}
  const copy=structuredClone(old)
  const reviewed=await reviewHistory(old)
  assert.deepEqual(old,copy)
  assert.equal(reviewed.result.inspectionEvents.length,6)
  assert.equal(reviewed.result.phases.manual,true)
  assert.equal(reviewed.result.phases.bottom,'D')
  assert.equal(reviewed.result.phases.spanMs,13630)
  assert.equal(reviewed.result.phases.htm,2)
  assert.equal(reviewed.tps,2000/13630)
  assert.equal(await reviewHistory(reviewed),reviewed)
  assert.equal((await restore(old)).result.events.length,2)
})
test('only neutral prefixes ending strictly before start qualify, including for +2',async()=>{
  const early=events("F F' U' R'",[-150,-105,-50,600])
  const trimmed=await reviewMoves(base,early)
  assert.equal(trimmed.events[0].ms,-50)
  assert.equal(trimmed.events.length,2)
  for(const end of [0,1,100]){
    const raw=events("F F' U' R'",[-80,end,220,560])
    assert.equal((await reviewMoves(base,raw)).events.length,4)
  }
  for(const extra of [{estimated:true},{mode:'smart'},{mode:'blind'}]){
    assert.equal((await reviewMoves({...base,...extra},early)).events.length,4)
  }
  const stopCheck={status:'plus2',corrections:["R'"]}
  const result=await reviewMoves(base,events("F F' U'",[-100,-20,500]),stopCheck)
  assert.equal(result.phases.htm,1)
  assert.equal(result.phases.unfinished.missing,"R'")
  const saved=await restore({...base,stopCheck,result:{ok:true,...result}})
  assert.equal(scoreMs(saved),15630)
  assert.equal(saved.result.final,result.final)
  assert.equal(saved.result.phases.htm,1)
  await assert.rejects(reviewMoves(base,events("F F' R",[-400,-320,400])))
})
test('clipping pre-start frames also protects one-step phases, pauses and TPS',()=>{
  const phases={htm:3,chapters:['Cross','F2L 1','OLL','收尾'].map((name,i)=>({name,start:i,end:Math.min(i+1,3),steps:+(i<3)}))}
  const raw=events('U F D',[-3000,10,170])
  const p=timePhases(phases,raw,300,25)
  assert.deepEqual(p.chapters.map(c=>[c.pauseMs,c.ms]),[[0,0],[0,10],[120,40],[null,130]])
  assert.equal(p.chapters[0].tps,null)
  assert.equal(p.chapters[1].tps,100)
  assert.equal(p.subtotals.CF,10)
  assert.equal(p.spanMs,300)
  assert.equal(raw[0].ms,-3000)
})
