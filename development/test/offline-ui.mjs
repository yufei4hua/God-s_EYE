import {readPose} from '../src/adapters/puzzles/333/vision/view-evidence.js'
import {run} from './edge.mjs'
import assert from 'node:assert/strict'

await run('render.html',async page=>{
  await page.evaluate(()=>init())
  const meta=await page.evaluate(()=>generate({rate:29,inspection:10,words:"D' R U R' L' U' L R' U R L U L' F R U R' U' F' R U R' U' R' F R2 U' R' U' R U R' F' U'"}))
  const mark={start:9.75,at:meta.at,slack:160}
  const out=await page.evaluate(m=>offlineTest(m),mark)
  const {info,events}=out
  console.log({frames:meta.N,inferred:info.processedFrames,tracking:info.tracking,inference:info.inference,
    parallel:info.parallelFrames,wall:info.wall,search:info.search,range:info.searchWindow,first:events?.[0]})
  assert(out.ok&&out.aligned,out.reason)
  assert.equal(events.length,34)
  assert.equal(info.frames,meta.N)
  assert.equal(info.processedFrames,meta.N-info.omitted)
  assert(info.omitted>250&&info.omitted<info.searchWindow.offset)
  const poses=readPose(out.viewTrace)
  assert(events.every(e=>Math.abs(poses[e.frame-info.searchWindow.offset].t-e.sec)<.00001))
  if(info.provider==='wasm'&&await page.evaluate(()=>navigator.hardwareConcurrency>=4))
    assert(info.parallelFrames>0,info.parallelIssue)
  assert.equal(info.searchWindow.bufferMs,200)
  assert(events.every(e=>Math.abs(e.frame/29-e.sec)<.001))
  const penalty=await page.evaluate(async()=>{
    const m=await generate({inspection:3,rate:25,hold:4,yaw:-126,words:"D' R U R' L' U' L U",cut:7})
    return offlineTest({start:2.7,at:m.at,slack:160})
  })
  assert.equal(penalty.stopCheck.status,'plus2')
  assert(penalty.ok&&penalty.aligned&&penalty.info.omitted>0)
  assert.equal(penalty.events.length,7)
  const failed=await page.evaluate(async()=>{
    const m=await generate({inspection:3,rate:25,words:"D' R U R' L' U' L R' U R L U L'"})
    movie.initial='U'.repeat(9)+'R'.repeat(9)+'F'.repeat(9)+'D'.repeat(9)+'L'.repeat(9)+'B'.repeat(9)
    return offlineTest({start:2.7,at:m.at,slack:160})
  })
  assert(!failed.ok)
  assert(failed.info.reviewSkipped||failed.info.review?.passes<=2)
  console.log('PASS trimmed +2, absolute PTS and limited automatic review',failed.info.reviewSkipped||failed.info.review)
})
