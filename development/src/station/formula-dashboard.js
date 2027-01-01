import {$,el,btn} from '../local/ui.js'
import {formulaIcon} from './formula-icon.js'
import {aggregateOp,formulaCache,selectRange,orderCases,nickname} from './formula-stats.js'

const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—'
const pct=x=>fmt(100*x)+'%'
const time=t=>t?fmt(t.mean,3)+' ± '+fmt(t.std,3):'—'
const icon=(item,arrows=true)=>formulaIcon(item,item.methods[0]?.alg,arrows)
const nameOf=item=>item.family==='OLL'&&nickname[item.name]?item.name+' · '+nickname[item.name]:
  item.skip||item.family==='OLL'?item.name:item.name+'-perm'

// 按连续动作换行。整组宽于卡片时仍可在动作之间断行。
function notation(alg){
  const word=el('span','formula-word')
  for(const part of alg.split(/(\([^()]+\)2?)/)){
    if(part.startsWith('('))word.append(el('span','formula-trigger',part))
    else if(part)word.append(part)
  }
  return word
}

async function inspect(item,load){
  const dialog=el('dialog','formula-dialog')
  dialog.setAttribute('aria-labelledby','formulaTitle')
  const close=btn('×',()=>dialog.close(),'formula-close')
  close.setAttribute('aria-label','关闭公式详情')
  close.autofocus=true
  dialog.append(close)
  dialog.onclose=()=>dialog.remove()
  dialog.onclick=e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
  }
  document.body.append(dialog)
  if(!load){
    fill(dialog,item)
    dialog.showModal()
    return
  }
  // 先打开弹窗，首次汇总大分组时仍可随时关闭，关闭即停止本次收集。
  const status=el('h2','',nameOf(item))
  status.id='formulaTitle'
  const progress=el('p','formula-foot','正在统计…')
  dialog.append(status,progress)
  dialog.showModal()
  const result=await load(()=>dialog.open,n=>{progress.textContent='核验局面 '+n})
  if(!dialog.open)return
  status.remove()
  progress.remove()
  fill(dialog,result)
}

function fill(dialog,item){
  const title=el('h2','',nameOf(item)),head=el('div','formula-lead'),meta=el('div')
  title.id='formulaTitle'
  const text=el('p','',item.n+' 次 · '+pct(item.frequency))
  if(item.practice){
    const {correct,uncertain}=item.practice
    text.append(el('span','',' · 正确 '+correct+' · 错误 '+(item.n-correct-uncertain)+' · 未确认 '+uncertain))
  }else text.append(el('span','','（理论 '+pct(item.theory)+'）'))
  if(!item.skip)text.append('　'+fmt(item.tps)+' TPS')
  meta.append(title,text)
  if(!item.skip){
    const details=[]
    if(!item.n)details.push('当前范围内尚未出现')
    else{
      if(item.steps)details.push('平均 '+fmt(item.steps.mean,1)+' 步')
      else details.push('暂无有效计时')
      if(item.practice||item.timed!==item.n)details.push(item.timed+' 次有效计时')
      if(item.practice)details.push('已匹配手法 '+item.methods.reduce((n,m)=>n+m.n,0)+' 次')
    }
    meta.append(el('small','',details.join(' · ')))
  }
  head.append(icon(item),meta)
  dialog.append(head)
  if(item.skip){
    dialog.append(el('p','formula-foot',(item.family==='OLL'?'顶面已定向，跳过 OLL。':'顶层已完成置换，可能仍需 AUF。')+
      '无需执行公式，执行时间为 0.00 s，TPS 不适用。'))
  }else{
    const metrics=el('div','formula-summary'),sub=el('div','formula-title'),methods=el('div','formula-methods')
    for(const [key,label] of [['pause','观察'],['exec','执行'],['total','总耗时']]){
      const box=el('div'),v=item[key],value=el('strong','',fmt(v?.mean,3))
      if(v)value.append(el('span','',' ± '+fmt(v.std,3)))
      box.append(el('small','',label+' / s'),value)
      metrics.append(box)
    }
    sub.append(el('h3','','手法对比'),el('small','','按使用次数排序'))
    item.methods.forEach((m,i)=>{
      const row=el('div','formula-method'),body=el('div'),line=el('div','formula-title')
      line.append(el('span',!i&&m.n?'formula-flag':'',!i?m.n?'常用手法':'参考公式':m.n?'识别手序':'替代公式'),
        el('small','',m.n?m.n+' 次 · '+pct(m.n/item.n):item.practice?'未匹配':'未使用'))
      const note=el('small','formula-method-data')
      note.append(el('span','',m.steps?fmt(m.steps.mean,1)+' 步':(m.n?'参考 ':'')+m.referenceSteps+' 步'))
      if(m.timed)for(const text of ['观察 '+time(m.pause)+' s','执行 '+time(m.exec)+' s',fmt(m.tps)+' TPS'])
        note.append(el('span','',text))
      if(m.n&&!m.timed)note.append(el('span','','暂无分段计时'))
      if(m.source)note.append(el('span','formula-source',m.source))
      if(m.equivalentCount)note.append(el('span','','含 '+m.equivalentCount+' 次等价匹配'))
      body.append(line,notation(m.alg),note)
      row.append(formulaIcon(item,m.alg),body)
      methods.append(row)
    })
    dialog.append(metrics,sub,methods,el('p','formula-foot',"时间为均值 ± 总体标准差。括号内动作连做，括号后 2 表示重复。U2 顺转半圈，U'2 逆转半圈。图标对应公式起手方向。"+
      (item.methods.some(m=>m.equivalentCount)?'等价匹配表示持方无法区分，按参考写法归类。':'')+
      (item.family==='PLL'?'蓝箭头表示棱块，红箭头表示角块。':'')))
  }
}

function card(item,arrows){
  const button=btn('',()=>inspect(item),'formula-card')
  button.dataset.id=item.id
  button.setAttribute('aria-haspopup','dialog')
  button.setAttribute('aria-label',nameOf(item)+' '+item.n+' 次')
  const word=item.skip?el('span','formula-word'):notation(item.methods[0].alg)
  if(item.skip)word.append(el('span','formula-skip','Skip'),el('small','','无需执行'))
  const rate=el('span','formula-rate')
  const freq=el('span','',pct(item.frequency)+'('+item.n+'次)')
  freq.title='实际出现频率与次数'
  rate.append(freq)
  for(const [v,unit,label] of [[item.skip?0:item.exec?.mean,'s','平均执行时间，不含观察'],[item.tps,'TPS','执行 TPS']]){
    const value=el('strong','',fmt(v))
    value.title=label
    if(v!=null)value.append(el('em','',' '+unit))
    rate.append(value)
  }
  button.append(icon(item,arrows),word,rate)
  return button
}

export function formulaDashboard(){
  const range=$('formulaRange'),input=$('formulaN'),from=$('formulaFrom'),to=$('formulaTo')
  const search=$('formulaQuery'),order=$('formulaOrder'),arrows=$('formulaArrows')
  const cards=$('formulaCards'),size=$('formulaSize')
  const library=globalThis.GE_FORMULAS
  const cache=formulaCache(library)
  let rows=[],priorFilter,stats,serial=0,op=null
  function selection(){
    const count=input.valueAsNumber
    if(range.value==='n'&&(!Number.isSafeInteger(count)||count<1))return null
    return selectRange(rows,{range:range.value,count,from:from.value,to:to.value})
  }
  function openCase(item){
    const find=data=>data?.[item.family].cases.find(c=>c.id===item.id)
    if(stats)return inspect(find(stats))
    const selected=selection()
    if(!selected)throw Error('请在公式分析中输入有效的最近把数')
    cache.prune(rows)
    return inspect(item,async(current,progress)=>find(await cache.collect(selected,current,progress)))
  }
  async function review(row,side,pause){
    const buttons=side.querySelectorAll('.chapter[data-stage="OLL"],.chapter[data-stage="PLL"]')
    if(!buttons.length)return
    const sample=await cache.identify(row)
    for(const chapter of buttons){
      const family=chapter.dataset.stage,entry=sample?.[family]
      if(!entry||!chapter.isConnected)continue
      const item=library[family].find(c=>c.id===entry.id)
      const link=btn('',()=>{pause();return openCase(item)},'phase-formula')
      link.dataset.id=item.id
      link.title='查看 '+nameOf(item)+' 公式详情'
      link.setAttribute('aria-label',link.title)
      link.setAttribute('aria-haspopup','dialog')
      link.append(formulaIcon(item,entry.method?.alg??item.methods[0]?.alg))
      const line=el('div','phase-formula-line')
      chapter.replaceWith(line)
      line.append(chapter,link)
    }
  }
  function section(family){
    const {cases,count}=stats[family],list=orderCases(cases,order.value,search.value)
    const pll=family==='PLL',other=pll?'OLL':'PLL'
    const box=el('section','formula-section'),head=el('div','formula-title'),title=el('h3','',family)
    box.id='formula'+family
    title.append(el('small','',pll?'顶层置换':'顶面定向'))
    const jump=btn(other+(pll?' ↓':' ↑'),()=>$('formula'+other).scrollIntoView({behavior:'smooth'}),'link')
    head.append(title,el('span','formula-count',list.length+' 项 · '+count+' 次'),
      el('small','formula-info','频率（次数） · 执行时间 · TPS'))
    if(!op)head.append(jump)
    const grid=el('div','formula-grid')
    for(const item of list)grid.append(card(item,arrows.checked))
    if(!list.length)grid.append(el('p','formula-none','无匹配公式'))
    box.append(head,grid)
    return box
  }
  function render(){
    if(!stats)return
    if(op)cards.replaceChildren(section(op.family))
    else cards.replaceChildren(section('PLL'),section('OLL'))
  }
  async function update(){
    const token=++serial
    input.hidden=range.value!=='n'
    $('formulaDates').hidden=range.value!=='date'
    stats=null
    const selected=selection()
    if(!selected){
      cards.replaceChildren()
      size.textContent='请输入大于 0 的整数'
      return
    }
    const current=()=>serial===token
    const result=op?aggregateOp(library,op.family,selected):await cache.collect(selected,current,n=>{size.textContent='核验局面 '+n+' / '+selected.length})
    if(!result||!current())return
    stats=result
    size.textContent=(op?.example?'示例 · ':'')+selected.length+' 把'+(selected.length?'':' · 显示参考公式')
    render()
  }
  input.oninput=range.onchange=from.onchange=to.onchange=update
  search.oninput=order.onchange=arrows.onchange=render
  return {
    review,
    setGroup(group,filter,practice=null){
      if(practice?.family!==op?.family)search.value=''
      if(!!practice!==!!op){
        priorFilter=null
        for(const option of range.options)if(['import','timed'].includes(option.value))option.hidden=!!practice
      }
      op=practice
      rows=op?group.map(r=>({...r,stopped_at:r.at})):group
      if(filter!==priorFilter)range.value=priorFilter=filter
    },
    show(){
      if(!op)cache.prune(rows)
      update()
    },
    stop(){serial++;stats=null}
  }
}
