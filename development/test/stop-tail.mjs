// npm run build:full && node tools/build-test-pages.mjs && node test/stop-tail.mjs
import assert from 'node:assert/strict'
import {run} from './edge.mjs'

await run('render.html',async page=>{
  await page.evaluate(()=>init())
  const meta=await page.evaluate(()=>generate({
    rate:25,hold:5,yaw:-126,stopMask:true,words:"D' R U R' L' U' L R' U R L U L'"
  }))
  const result=await page.evaluate(()=>testCase())
  console.log(result)
  assert(result.ok)
  assert.equal(result.gate.tailConfirmed,true)
  assert.equal(result.actual,meta.expected)
  assert(result.last<=meta.at+.16)
  console.log('PASS 25 FPS masked stop, supplemental frames confirm the original sequence')
})
