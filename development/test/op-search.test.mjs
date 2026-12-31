import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,wasm} from './observations.mjs'
import {searchOp,meet} from '../src/adapters/puzzles/333/op/search.js'
import {home,applyNormalized,invert,defaultScheme} from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {existsSync} from 'node:fs'

test('前后两条不完整手序在魔方状态相同时拼接，时间不可倒退',()=>{
  const moves=['R','U','F','L2'],end=moves.reduce(applyNormalized,home)
  const left=moves.slice(0,2).map((move,i)=>({frame:4+i*3,move}))
  const right=moves.slice(2).reverse().map((m,i)=>({frame:4+i*3,move:invert(m)}))
  assert.deepEqual(meet(home,end,left,right,18,30).map(e=>e.move),moves)
  assert.equal(meet(home,end,left,right,13,30),null)
  assert.equal(meet(home,end,left.slice(0,1),right,18,30),null)
})

test('真实内核在非复原末态双向追踪并按首末转动计时',{skip:!existsSync('assets/private/engine.wasm')},async()=>{
  const w=await wasm()
  for(const mode of ['OLL','PLL']){
    const alg=mode==='OLL'?"R U R' U R U2 R'":"R U R' U' R' F R2 U' R' U' R U R' F'"
    const steps=alg.split(' ').length
    const d=fixture(alg+" F R U R' U' F'",defaultScheme(),steps,4,125,.18)
    const n=d.signal.length,cam=new Float32Array(14*n)
    for(let i=0;i<n;i++)cam.set([1,0,0,0,-1,0,0,0,1,24,0,0,0,10],i*14)
    const times=d.signal.map((_,i)=>i*1000/30)
    assert.notEqual(d.x.final,home)
    const result=searchOp(w,{cam,local:Float32Array.from(d.signal.flatMap(s=>Array.from(s)))},
      {before:d.initial,after:d.x.final,times,mode,duration:times.at(-1)})
    assert.deepEqual(result?.events.map(e=>e.move),d.x.steps.map(e=>e.move))
    assert.ok(Math.abs(result.observationMs-16*1000/30)<70)
    assert.ok(Math.abs(result.executionMs-((steps-1)*4+1)*1000/30)<70)
    assert.equal(result.executionTps,1000*steps/result.executionMs)
  }
})

test('持续高光时只校正黄白中心，转动过程中的白块仍可被追踪',async()=>{
  const {softenGlare}=await import('../src/adapters/puzzles/333/op/constraints.js')
  const d=fixture("R U R' U R U2 R'",defaultScheme(),7,4,125,0)
  const local=Float32Array.from(d.signal.flatMap(s=>Array.from(s)))
  assert.equal(softenGlare(local),null)
  for(let i=0;i<local.length;i+=6){
    local[i]+=local[i+3]
    local[i+3]=0
  }
  const corrected=softenGlare(local)
  assert.ok(corrected)
  assert.equal(corrected[4*6],0)
  assert.ok(corrected[4*6+3]>.8)
  for(let i=0;i<local.length;i+=6){
    if(i/6%9!==4)assert.equal(corrected[i],corrected[i+3])
    for(const c of [1,2,4,5])assert.equal(local[i+c],corrected[i+c])
  }
  assert.ok(local[4*6]>.8)
})
