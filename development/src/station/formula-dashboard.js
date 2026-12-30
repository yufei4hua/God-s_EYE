import {$,el,btn} from '../local/ui.js'
import {formulaIcon} from './formula-icon.js'
import {formulaCache,selectRange,orderCases,nickname} from './formula-stats.js'

const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—'
const pct=x=>fmt(100*x)+'%'
const time=t=>t?fmt(t.mean,3)+' ± '+fmt(t.std,3):'—'
const icon=(item,arrows=true)=>formulaIcon(item,item.methods[0]?.alg,arrows)
const nameOf=item=>item.family==='OLL'&&nickname[item.name]?item.name+' · '+nickname[item.name]:
  item.skip||item.family==='OLL'?item.name:item.name+'-perm'

function inspect(item){
  const dialog=el('dialog','formula-dialog')
  dialog.setAttribute('aria-labelledby','formulaTitle')
  const close=btn('×',()=>dialog.close(),'formula-close')
  close.setAttribute('aria-label','关闭公式详情')
  close.autofocus=true
  const title=el('h2','',nameOf(item)),head=el('div','formula-lead'),meta=el('div')
  title.id='formulaTitle'
  const text=el('p','',item.n+' 次 · '+pct(item.frequency))
  text.append(el('span','','（理论 '+pct(item.theory)+'）'))
  if(!item.skip)text.append('　'+fmt(item.tps)+' TPS')
  meta.append(title,text)
  if(!item.skip)meta.append(el('small','',!item.n?'当前范围内尚未出现':
    (item.steps?'平均 '+fmt(item.steps.mean,1)+' 步':'暂无有效计时')+(item.timed!==item.n?' · '+item.timed+' 次有效计时':'')))
  head.append(icon(item),meta)
  dialog.append(close,head)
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
        el('small','',m.n?m.n+' 次 · '+pct(m.n/item.n):'未使用'))
      const note=el('small','formula-method-data')
      note.append(el('span','',m.n?fmt(m.steps?.mean,1)+' 步':m.referenceSteps+' 步'))
      if(m.n)for(const text of ['观察 '+time(m.pause)+' s','执行 '+time(m.exec)+' s',fmt(m.tps)+' TPS'])
        note.append(el('span','',text))
      body.append(line,el('div','formula-word',m.alg),note)
      row.append(formulaIcon(item,m.alg),body)
      methods.append(row)
    })
    dialog.append(metrics,sub,methods,el('p','formula-foot','时间为均值 ± 总体标准差。图标对应所示等价手序的起手局面。'+
      (item.family==='PLL'?'蓝箭头表示棱块，红箭头表示角块。':'')))
  }
  dialog.onclose=()=>dialog.remove()
  dialog.onclick=e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()
  }
  document.body.append(dialog)
  dialog.showModal()
}

function card(item,arrows){
  const button=btn('',()=>inspect(item),'formula-card')
  button.dataset.id=item.id
  button.setAttribute('aria-haspopup','dialog')
  button.setAttribute('aria-label',nameOf(item)+' '+item.n+' 次')
  const word=el('span','formula-word')
  if(item.skip)word.append(el('span','formula-skip','Skip'),el('small','','无需执行'))
  else word.textContent=item.methods[0].alg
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
  let rows=[],priorFilter,stats,cache,serial=0
  function section(family){
    const {cases,count}=stats[family],list=orderCases(cases,order.value,search.value)
    const pll=family==='PLL',other=pll?'OLL':'PLL'
    const box=el('section','formula-section'),head=el('div','formula-title'),title=el('h3','',family)
    box.id='formula'+family
    title.append(el('small','',pll?'顶层置换':'顶面定向'))
    const jump=btn(other+(pll?' ↓':' ↑'),()=>$('formula'+other).scrollIntoView({behavior:'smooth'}),'link')
    head.append(title,el('span','formula-count',list.length+' 项 · '+count+' 次'),
      el('small','formula-info','频率（次数） · 执行时间 · TPS'),jump)
    const grid=el('div','formula-grid')
    for(const item of list)grid.append(card(item,arrows.checked))
    if(!list.length)grid.append(el('p','formula-none','无匹配公式'))
    box.append(head,grid)
    return box
  }
  function render(){
    if(stats)cards.replaceChildren(section('PLL'),section('OLL'))
  }
  async function update(){
    const token=++serial
    input.hidden=range.value!=='n'
    $('formulaDates').hidden=range.value!=='date'
    const count=input.valueAsNumber
    if(!input.hidden&&(!Number.isSafeInteger(count)||count<1)){
      size.textContent='请输入大于 0 的整数'
      return
    }
    const selected=selectRange(rows,{range:range.value,count,from:from.value,to:to.value})
    const current=()=>serial===token
    const result=await cache.collect(selected,current,n=>{size.textContent='核验局面 '+n+' / '+selected.length})
    if(!result)return
    stats=result
    size.textContent=selected.length+' 把'+(selected.length?'':' · 显示参考公式')
    render()
  }
  input.oninput=range.onchange=from.onchange=to.onchange=update
  search.oninput=order.onchange=arrows.onchange=render
  return {
    show(group,filter){
      rows=group
      cache??=formulaCache(globalThis.GE_FORMULAS)
      cache.prune(group)
      if(filter!==priorFilter)range.value=priorFilter=filter
      update()
    },
    stop(){serial++;rows=[]}
  }
}
