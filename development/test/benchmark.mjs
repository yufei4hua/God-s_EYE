// node tools/build-test-pages.mjs && GE_VULKAN=1 node test/benchmark.mjs
import {run} from './edge.mjs'
await run('render.html',async page=>{
  await page.evaluate(()=>generate({rate:29,hold:6,words:"D' R U R' L' U' L R' U R L U L' F R U R' U' F' R U R' U' R' F R2 U' R' U' R U R' F' U'"}))
  for(const name of ['wasm','webgpu']){
    const report=await page.evaluate(name=>benchmark(name),name)
    console.log(name,JSON.stringify(report))
  }
})
