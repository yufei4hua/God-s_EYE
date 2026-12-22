import {run} from './edge.mjs'
import assert from 'node:assert/strict'

await run('GodsEye-Wired-Blind.html',async page=>{
  await page.waitForSelector('#engineStatus[data-state=ready]',{timeout:32000})
  await page.select('#practiceGroup','standard')
  await page.waitForSelector('#demo:enabled')
  await page.click('#demo')
  await page.waitForSelector('.phase-table')
  const rows=await page.$$eval('.phase-row',list=>list.map(tr=>[...tr.cells].map(td=>td.innerText)))
  console.log(rows)
  assert.deepEqual(await page.$$eval('[data-group].phase-subtotal',cells=>cells.map(c=>[c.dataset.group,c.rowSpan])),[['CF',5],['OP',2]])
  assert.deepEqual(rows[0].slice(1,5),['0.640','0.040','1','25.00'])
  assert.equal(rows[0][5].split('\n').at(-1),'4.160')
  assert.equal(rows[5][5].split('\n').at(-1),'5.800')
  assert.equal(await page.$eval('.phase-table tfoot td:last-child',td=>td.innerText),'10.670')
  await page.click('.phase-row:nth-child(6) .chapter')
  assert.equal(await page.$eval('.chapter.current',b=>b.innerText.split('\n')[0]),'OLL')
  for(const width of [1420,920,390,350]){
    await page.setViewport({width,height:930})
    const box=await page.$('.split')
    await box.scrollIntoView()
    await box.screenshot({path:'assets/cfop-'+width+'.png'})
    assert(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'width '+width)
  }
  await page.select('[aria-label="切换十字示例"]','XXXC')
  await page.waitForFunction(()=>document.querySelector('.chapter')?.innerText.startsWith('XXXC'))
  assert.equal(await page.$eval('.phase-subtotal',td=>td.rowSpan),5)
  assert.equal(await page.$eval('.phase-row:nth-child(2) .phase-pause',td=>td.innerText),'—')
  console.log('PASS CFOP timings, subtotals, seek, layout and skipped pairs')
})
