import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildFormulas} from '../tools/formulas.mjs'
import {analyze} from '../src/adapters/puzzles/333/review/phases.js'
import {fixedMoves,startOf} from '../src/adapters/puzzles/333/review/formula-math.js'
import {invert} from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {run,pause} from './edge.mjs'

globalThis.GE_PHASES=JSON.parse(readFileSync(new URL('../src/data/phases.json',import.meta.url)))
const lib=buildFormulas(),records=[]
// 仅写入临时浏览器的隔离数据库，每条记录用真实公式反算打乱，并经正式分段器处理。
const prefix="R U R' F2 U2 L B D R' U L' F U2 D2 L' B2 F' R2 U2 B R' F U L' D2 B2 D' R U R' L' U' L R' U R L U L' "
for(let n=1;n<=123;n++){
  const p=lib.PLL[n%22],o=lib.OLL[n%58]
  // 各阶段从自己的起手坐标展开，避免把上一段的末尾持方套到下一段。
  const alg=[prefix,o.methods[0]?.alg||'',p.methods[n%3?0:1]?.alg||'',"U'"].flatMap(fixedMoves).join(' ')
  const moves=fixedMoves(alg),initial=startOf(alg)
  let ms=0
  const events=moves.map((move,i)=>{
    ms+=i===39?250+n%8*55:80+(n+i)%9*6
    return {move,ms,frameMs:40}
  })
  const duration_ms=ms+120
  const phases=await analyze(initial,events,duration_ms,'D')
  records.push({initial,scramble:moves.reverse().map(invert).join(' '),duration_ms,mode:'standard',num:n,
    record_id:crypto.randomUUID(),stopped_at:+new Date(2026,1,1+Math.floor(n/10),12,0,n),media:'released',
    analysis:'ready',tps:phases.tps,result:{ok:true,events,phases}})
}

await run('GodsEye-Wired-Blind.html',async page=>{
  const count=sel=>page.$$eval(sel,els=>els.length)
  const wait=sel=>page.waitForSelector(sel,{visible:true,timeout:8500})
  const enter=async()=>{
    await page.waitForSelector('#practiceGroup:enabled')
    await page.select('#practiceGroup','standard')
    await page.click('#openAnalysis')
    await wait('#formulaTab')
    await page.click('#formulaTab')
    await wait('.formula-card')
    assert.equal(await count('#formulaPLL .formula-card'),22)
    assert.equal(await count('#formulaOLL .formula-card'),58)
  }
  async function check(width,name){
    await page.setViewport({width,height:width>=1920?1080:width<600?840:960})
    await pause(150)
    const problems=await page.evaluate(()=>{
      const bad=[...document.querySelectorAll('body,#analytics,#formulaPanel,.formula-card,.formula-rate,.formula-word,.formula-dialog,.formula-method,.formula-tools')]
        .filter(el=>el.scrollWidth>el.clientWidth+1&&el.clientWidth).map(el=>[el.className||el.id,el.scrollWidth,el.clientWidth])
      const svg=[...document.querySelectorAll('.formula-card svg')]
      return [...bad,...svg.filter(el=>el.getBoundingClientRect().width!==56).map(el=>el.outerHTML.slice(0,40))]
    })
    await page.screenshot({path:'assets/formulas-'+name+'.png'})
    assert.deepEqual(problems,[],name)
  }
  const query=async value=>page.$eval('#formulaQuery',(el,q)=>{el.value=q;el.dispatchEvent(new Event('input'))},value)
  const card=id=>'.formula-card[data-id="'+id+'"]'
  const first=()=>page.$eval('#formulaPLL .formula-card',e=>e.dataset.id)
  const close=()=>page.waitForSelector('.formula-dialog',{hidden:true})
  const size=n=>page.waitForFunction(n=>document.querySelector('#formulaSize').textContent.startsWith(n+' 把'),{},n)
  await enter()
  assert.equal(await count('.formula-card'),80)
  assert.equal(await count('.formula-card svg'),80)
  assert.equal(await count('.formula-rate span'),80)
  assert(await page.$$eval('.formula-rate span',a=>a.every(e=>e.innerText==='0.00%(0次)')))
  await check(1440,'empty')
  for(const name of ['Ga','Gb','Gc','Gd']){
    const arrows=await page.$$eval(card('PLL-'+name)+' [data-from]',keys=>keys.map(k=>[+k.dataset.from,+k.dataset.to]))
    assert.equal(arrows.length,6)
    assert.equal(arrows.filter(([i])=>i%2).length,3)
    const p=new Map(arrows)
    for(const [i,j] of arrows)assert.equal(p.get(p.get(j)),i)
  }
  await page.click(card('PLL-Aa'))
  await wait('.formula-dialog')
  const variants=await page.$$eval('.formula-method',els=>els.map(e=>({
    alg:e.querySelector('.formula-word').textContent,svg:e.querySelector('svg').outerHTML,
    source:e.querySelector('.formula-source')?.textContent
  })))
  assert.equal(variants.length,4)
  assert(variants.every(m=>!m.alg.startsWith('y')&&m.source.includes('J Perm')))
  assert(variants[0].source.includes('GAN'))
  assert.notEqual(variants[0].svg,variants[1].svg)
  await page.keyboard.press('Escape')
  await close()
  await page.click('#formulaArrows')
  assert.equal(await count('#formulaPLL path'),0)
  await page.click(card('PLL-Ga'))
  await wait('.formula-dialog')
  assert.equal(await count('.formula-method:first-child [data-from]'),6)
  assert.match(await page.$eval('.formula-dialog',d=>d.innerText),/未使用/)
  assert.equal(await count('.formula-method:first-child .formula-trigger'),3)
  assert.equal(await page.$eval('.formula-method .formula-word',w=>w.textContent),"(R2 u R') (U R' U' R u') (R'2 F' U F)")
  await page.screenshot({path:'assets/formulas-gan.png'})
  await page.keyboard.press('Escape')
  await close()
  await page.click(card('PLL-Skip'))
  assert.match(await page.$eval('.formula-dialog',d=>d.innerText),/AUF/)
  await page.mouse.click(5,5)
  await close()
  await page.evaluate(async rows=>{
    const db=await new Promise(resolve=>{indexedDB.open('GodsEYE.modular.v1').onsuccess=e=>resolve(e.target.result)})
    const tx=db.transaction('rows','readwrite')
    for(const row of rows)tx.objectStore('rows').add(row)
    await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail})
    db.close()
  },records)
  await page.reload()
  await enter()
  await size(123)
  assert.equal(await first(),'PLL-Aa')
  await check(1440,'1440')
  await page.click(card('PLL-Aa'))
  await wait('.formula-dialog')
  assert.match(await page.$eval('.formula-methods',e=>e.innerText),/次等价匹配/)
  await page.screenshot({path:'assets/formulas-aa.png'})
  await page.keyboard.press('Escape')
  await close()
  await check(1920,'1920')
  await page.click('#formulaPLL .link')
  await page.waitForFunction(()=>document.querySelector('#formulaOLL').getBoundingClientRect().top<100)
  await pause(260)
  await check(1920,'oll')
  await page.click('#formulaOLL .link')
  await pause(800)
  await page.$eval('#analytics',e=>e.scrollTop=0)
  await page.select('#formulaOrder','name')
  assert.equal(await first(),'PLL-Aa')
  await page.select('#formulaOrder','n')
  for(const order of ['pause','exec','gain','tps','theory'])await page.select('#formulaOrder',order)
  await query('Sune')
  assert.equal(await count('.formula-card'),2)
  await query('OLL 57')
  assert.equal(await count('.formula-card'),1)
  await query('Ua-perm')
  assert.equal(await count('.formula-card'),1)
  await page.click(card('PLL-Ua'))
  await wait('.formula-dialog')
  await check(1440,'detail')
  assert.equal(await count('.formula-flag'),1)
  assert.match(await page.$eval('.formula-dialog',e=>e.innerText),/平均 .* 步/)
  assert.equal(await count('.formula-method'),lib.PLL.find(c=>c.name==='Ua').methods.length)
  assert(await page.$eval('.formula-methods',e=>{e.scrollTop=100;return e.scrollTop>0}))
  await page.click('.formula-close')
  await close()
  await query('')
  await page.select('#formulaRange','100')
  await size(100)
  await page.select('#formulaRange','n')
  await page.$eval('#formulaN',el=>{el.value='7';el.dispatchEvent(new Event('input'))})
  await size(7)
  await page.select('#formulaRange','date')
  await page.evaluate(()=>{
    for(const id of ['formulaFrom','formulaTo']){
      const el=document.getElementById(id)
      el.value='2026-02-02'
      el.dispatchEvent(new Event('change'))
    }
  })
  await size(10)
  await page.select('#formulaRange','all')
  await size(123)
  await page.click('.score')
  await wait('.review-open .model-view')
  const mini=id=>'.phase-formula[data-id="'+id+'"]'
  const sample=records.at(-1),ids=[lib.OLL[sample.num%58].id,lib.PLL[sample.num%22].id]
  const position=()=>page.$eval('.watch .seek',e=>e.value)
  const start=await position()
  for(const id of ids){
    await wait(mini(id))
    await page.click(mini(id))
    await wait('.formula-dialog .formula-lead')
    const detail=await page.$eval('.formula-dialog',e=>e.innerText)
    await page.keyboard.press('Escape')
    await close()
    assert.equal(await position(),start)
    await page.click(card(id))
    assert.equal(await page.$eval('.formula-dialog',e=>e.innerText),detail)
    await page.click('.formula-close')
    await close()
  }
  await page.select('#formulaRange','n')
  await size(7)
  await page.click('#backTimer')
  await page.$eval(mini(ids[0]),b=>b.scrollIntoView({block:'center'}))
  await page.screenshot({path:'assets/formulas-review.png'})
  await page.click(mini(ids[0]))
  await wait('.formula-dialog .formula-lead')
  await page.screenshot({path:'assets/formulas-review-detail.png'})
  assert.match(await page.$eval('.formula-lead',e=>e.innerText),/1 次 · 14.29%/)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await close()
  assert.equal(await position(),start)
  assert(await page.$eval('#analytics',e=>e.hidden))
  await page.click('.chapter[data-stage="OLL"]')
  assert.notEqual(await position(),start)
  await page.click('.score[data-record="'+records[56].record_id+'"]')
  await wait(mini('OLL-Skip'))
  await page.click(mini('OLL-Skip'))
  await wait('.formula-dialog .formula-lead')
  assert.match(await page.$eval('.formula-dialog',e=>e.innerText),/顶面已定向/)
  await page.click('.formula-close')
  await close()
  await page.click('.score')
  await wait(mini(ids[0]))
  await page.click('#openAnalysis')
  await page.select('#formulaRange','all')
  await size(123)
  await check(1920,'dock')
  await check(1440,'dock1440')
  await check(1200,'dock1200')
  await page.click('#reviewDismiss')
  await wait('#formulaTab')
  await check(390,'mobile')
  await page.click(card('PLL-Ua'))
  await check(390,'mobile-detail')
  await page.keyboard.press('Escape')
  await close()
  await page.setViewport({width:1440,height:960})
  const ollCount=n=>page.waitForFunction(n=>document.querySelector('#formulaOLL .formula-count').textContent.endsWith('· '+n+' 次'),{},n)
  await page.select('#practiceGroup','smart')
  await size(0)
  await ollCount(0)
  await page.waitForSelector('#practiceGroup:enabled')
  await page.select('#practiceGroup','standard')
  await ollCount(123)
  await page.click('.score')
  const flag=async name=>{
    const handle=await page.waitForFunction(name=>[...document.querySelectorAll('.record-tools button')]
      .find(b=>b.innerText===name),{},name)
    await handle.asElement().click()
  }
  await flag('标记打乱错误')
  await ollCount(122)
  await page.waitForSelector('.phase-formula',{hidden:true})
  await flag('撤销打乱错误')
  await wait(mini(ids[0]))
  await ollCount(123)
  page.once('dialog',d=>d.accept())
  await flag('删除本把')
  await size(122)
  await ollCount(122)
  await page.click('#reviewDismiss')
  await page.click('#statsTab')
  await wait('#phaseMetrics tr')
  await page.click('#trendTab')
  await wait('#totalChart svg')
  await page.click('#backTimer')
  await wait('#stage')
  console.log('PASS offline empty and populated group, 80 cards, arrows, ranges, modal, layout and navigation')
})
