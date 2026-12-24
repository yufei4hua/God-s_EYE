import {el} from '../../../../station/art.js'
import {phaseFields,comparePhase,metricNames} from '../../../../station/phase-stats.js'

const settingsKey='godseye.modular.phaseThreshold'
const choices=[.5,1,1.5,2,2.5,3]
const seconds=ms=>(ms/1000).toFixed(3)
const names={fast:'↓ 偏快',slow:'↑ 偏慢'}

export function phaseHighlights(side,table,row){
  const phases=row.result.phases
  const fields=phaseFields(phases)
  const controls=side.querySelector('.review-row')
  const select=el('select','phase-threshold')
  select.setAttribute('aria-label','分段高亮阈值')
  for(const n of choices)select.add(new Option('阈值 · '+n+'σ',n))
  let threshold=1,history,baseline
  try{
    const saved=Number(localStorage.getItem(settingsKey))
    if(choices.includes(saved))threshold=saved
  }catch{}
  select.value=String(threshold)
  controls.insertBefore(select,controls.querySelector('select'))
  const tip=el('div','phase-tooltip phase-compare')
  tip.hidden=true
  side.append(tip)
  const nodes=new Map()
  for(const field of fields){
    if(field.slot==='pause')continue
    const tr=table.tBodies[0].rows[field.i]
    const cell=field.slot==='execution'?tr.cells[2]:tr.querySelector('.phase-subtotal')
    if(!cell)continue
    const span=el('span','phase-value',cell.lastChild.textContent)
    cell.lastChild.replaceWith(span)
    nodes.set(field,span)
  }
  function show(node,field,comparison){
    const {value,keys}=field
    const {z,mean,std,kind}=comparison
    const terms=[...new Set(keys)].map(key=>{
      const n=keys.filter(k=>k===key).length
      return (n>1?n+' × ':'')+metricNames[key]
    })
    const label=terms.join(' + ')
    tip.replaceChildren(el('span','',label+' · '+seconds(value)+' s'),
      el('strong','',(kind?names[kind]+'　':'')+(z>0?'+':'')+z.toFixed(2)+'σ'),
      el('span','','均值 '+seconds(mean)+' s　标准差 '+seconds(std)+' s'))
    tip.hidden=false
    const r=node.getBoundingClientRect(),box=side.getBoundingClientRect()
    tip.style.left=Math.max(2,Math.min(box.width-tip.offsetWidth-4,r.left-box.left+(r.width-tip.offsetWidth)/2))+'px'
    tip.style.top=(r.top-box.top-tip.offsetHeight-6)+'px'
  }
  function publish(detail){
    side.dispatchEvent(new CustomEvent('phasecompare',{bubbles:true,detail}))
  }
  function paint(){
    tip.hidden=true
    let comparable=false
    for(const [field,node] of nodes){
      const c=baseline&&comparePhase(field,baseline,threshold)
      if(c)comparable=true
      node.dataset.deviation=c?.kind||''
      if(field.slot==='pause'){
        const arrow=c?.kind&&node.getBoundingClientRect().width>=48?names[c.kind][0]:''
        node.querySelector('text').textContent=arrow+seconds(field.value)
      }
      if(field.keys.length===1){
        const {i,keys:[key],value}=field
        const label=key==='f'||key==='fPause'?phases.chapters[i].name+(key==='fPause'?' 停滞':' 执行'):metricNames[key]
        node.onclick=()=>publish({key,value,label})
      }
      node.onpointerenter=c?()=>show(node,field,c):null
      node.onpointerleave=()=>{tip.hidden=true}
      if(c)node.setAttribute('aria-label',seconds(field.value)+' 秒，偏差 '+c.z.toFixed(2)+'σ')
      else node.removeAttribute('aria-label')
    }
    select.title=comparable?
      '与本组其他有效复原比较，绿色偏快，橙色偏慢':'样本不足或标准差为零，暂不高亮'
  }
  select.onchange=()=>{
    threshold=Number(select.value)
    try{localStorage.setItem(settingsKey,select.value)}catch{}
    paint()
  }
  return {
    close:()=>publish(null),
    labels(root){
      for(const field of fields)if(field.slot==='pause'){
        const label=root.querySelector('[data-pause="'+field.i+'"]')
        if(label)nodes.set(field,label)
      }
      paint()
    },
    setHistory(next){
      if(history===next)return
      history=next
      baseline=history?.excluding(row.record_id)
      paint()
    }
  }
}
