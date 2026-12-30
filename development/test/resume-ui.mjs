import {run} from './edge.mjs'
import assert from 'node:assert/strict'

await run('render.html',async page=>{
  await page.evaluate(()=>generate({rate:29,words:"D' R U R' L' U' L R' U R L U L' F R U R' U' F' R U R' U' R' F R2 U' R' U' R U R' F' U'"}))
  const result=await page.evaluate(()=>resumeTest())
  console.log(result)
  assert(result.ok&&result.detached&&result.points)
  assert.equal(result.steps,34)
  assert.equal(result.first.length,3)
  assert(!result.next.some(n=>result.first.includes(n)))
})
