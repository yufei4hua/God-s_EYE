// npm run build:full -- --runtime && node test/op-formulas-ui.mjs
import assert from 'node:assert/strict'
import {run,pause} from './edge.mjs'

await run('GodsEye-Wired-Blind.html',async page=>{
  page.setDefaultTimeout(5000)
  const wait=selector=>page.waitForSelector(selector,{visible:true})
  const text=selector=>page.$eval(selector,e=>e.textContent.trim())
  const group=async id=>{
    await wait('#practiceGroup:enabled')
    await page.select('#practiceGroup',id)
    await page.waitForFunction(id=>document.querySelector('#practiceGroup:enabled')?.value===id,{},id)
  }
  const cards=(family,n)=>page.waitForFunction((family,n)=>
    document.querySelectorAll('#formula'+family+' .formula-card').length===n,{},family,n)
  const open=()=>page.click('#openAnalysis')
  const ids=await page.evaluate(()=>{
    const item=GE_FORMULAS.OLL.find(c=>c.name==='OLL 33')
    const row={caseId:item.id,name:item.name,correct:true,ms:2060,at:Date.now(),source:'camera',
      timing:{observationMs:600,executionMs:1200,steps:12,executionTps:10}}
    // 旧记录仅有参考公式。新记录有实际手法。错误记录不能贡献执行时间。
    localStorage.setItem('godseye.op.v1.OLL',JSON.stringify([
      {...row,id:'1',correct:false},
      {...row,id:'2',alg:item.methods[0].alg},
      {...row,id:'3',method:{grip:item.methods[1].grip},timing:{observationMs:400,executionMs:2800,steps:16,executionTps:16/2.8}}
    ]))
    return {id:item.id,alg:item.methods[1].alg}
  })
  const card='.formula-card[data-id="'+ids.id+'"]'
  await group('standard')
  const ledger=await page.$('.ledger')
  await group('@OLL')
  assert(await page.$eval('.ledger',(a,b)=>a===b,ledger))
  await open()
  await cards('OLL',57)
  assert.equal(await page.$('#formulaPLL'),null)
  assert.equal(await text(card+' .formula-rate span'),'100.00%(3次)')
  assert.deepEqual(await page.$$eval(card+' .formula-rate strong',list=>list.map(e=>e.textContent)),['2.00 s','7.00 TPS'])
  await page.click(card)
  await wait('.formula-dialog[open]')
  assert.match(await text('.formula-lead'),/正确 2 · 错误 1 · 未确认 0/)
  assert.match(await text('.formula-lead'),/2 次有效计时 · 已匹配手法 1 次/)
  assert.equal(await text('.formula-method .formula-word'),ids.alg)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.formula-dialog',{hidden:true})
  await page.select('#formulaRange','n')
  await page.$eval('#formulaN',e=>{e.value=1;e.dispatchEvent(new Event('input'))})
  assert.equal(await text(card+' .formula-rate span'),'100.00%(1次)')
  assert.equal(await text(card+' .formula-rate strong'),'—')
  await page.select('#formulaRange','all')
  await page.type('#formulaQuery','33')
  await cards('OLL',1)
  await group('@PLL')
  await cards('PLL',21)
  assert.equal(await text('#formulaSize'),'0 把 · 显示参考公式')
  await page.keyboard.press('Escape')
  await wait('#opPage')
  await page.click('[data-op-source=manual]')
  await page.click('#opConfirm')
  await page.keyboard.press('Space')
  await wait('#opPage[data-phase=running]')
  assert(await page.$eval('#openAnalysis',e=>e.disabled))
  const alg=await text('#opReferenceAlg')
  await pause(180)
  await page.keyboard.press('g')
  await page.type('#opAlg',alg)
  await page.click('#opSubmit')
  await wait('#opPage[data-verdict=correct]')
  await open()
  await cards('PLL',21)
  const used='.formula-card[aria-label$=" 1 次"]'
  await page.click(used)
  assert.match(await text('.formula-lead'),/0 次有效计时 · 已匹配手法 1 次/)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.formula-dialog',{hidden:true})
  await page.click('#backTimer')
  await page.click('#opDiscard')
  await open()
  assert.equal(await text('#formulaSize'),'0 把 · 显示参考公式')
  await group('standard')
  await wait('#practice')
  await open()
  await page.click('#formulaTab')
  await cards('OLL',58)
  await cards('PLL',22)
  assert.equal(await text(card+' .formula-rate span'),'0.00%(0次)')
  await group('@OLL')
  await wait('#opPage')
  await group('standard')
  await wait('#practice')
  console.log('PASS OP 公式卡 · 旧记录、分组切换、手法、筛选、剔除、返回普通计时')
})
