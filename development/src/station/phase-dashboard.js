import {$,el} from './art.js'
import {metrics,phaseBands} from './phase-stats.js'
import {drawChart,sparkBand} from './line-chart.js'

const seconds=v=>Number.isFinite(v)?(v/1000).toFixed(3):'—'
const series=metrics.map(([key,label,color])=>({key,label,color,
  get:p=>p.stats[key]?.mean,std:p=>p.stats[key]?.std}))

export function phaseDashboard(){
  const table=$('phaseMetrics'),host=$('bandChart')
  let history,points=[],selected=series[1],current,mark,reference
  function select(index){
    current=index
    const p=points[index],s=p?.stats[selected.key]
    $('bandValue').textContent=!p?'本组暂无有效分段':('第 '+p.row.num+' 把　'+
      (s?'均值 '+seconds(s.mean)+' s　σ '+seconds(s.std)+' s　'+s.n+' 个样本':'此窗口无样本'))
    if(p)mark(index)
  }
  function draw(){
    if(!host.clientWidth)return
    for(const tr of table.rows)tr.querySelector('button').setAttribute('aria-pressed',tr.dataset.key===selected.key)
    $('bandName').textContent=selected.label+' / s'
    $('bandReference').hidden=!reference
    $('bandReference').textContent=reference?'本把 '+reference.label+' '+seconds(reference.value)+' s':''
    mark=drawChart(host,points,[{...selected,color:'#3268cc',reference:reference?.value}],'暂无此阶段的有效样本',select)
    select(current)
  }
  new ResizeObserver(draw).observe(host)
  // 右侧复盘点选数值时对照本把。关闭或切换复盘后立即移除参考线。
  $('reviewDialog').addEventListener('phasecompare',e=>{
    if(!host.clientWidth){reference=null;return}
    reference=e.detail
    if(reference)selected=series.find(s=>s.key===reference.key)
    draw()
    if(reference)host.scrollIntoView({block:'nearest'})
  })
  return function refresh(next){
    if(history===next)return
    history=next
    points=phaseBands(history.entries)
    current=points.length-1
    $('phaseCount').textContent='本组全部 · '+points.length+' 把有效复原'
    if(!history.all[selected.key]){
      reference=null
      selected=series.find(s=>history.all[s.key])||series[1]
    }
    table.replaceChildren()
    for(const item of series){
      const {key,color,label}=item
      const s=history.all[key]
      const tr=table.insertRow()
      tr.dataset.key=key
      const button=el('button'),dot=el('i')
      dot.style.background=color
      const [name,kind]=label.split(' ')
      button.append(dot,name)
      if(kind)button.append(el('small','',kind))
      tr.insertCell().append(button)
      tr.onclick=()=>{reference=null;selected=item;current=points.length-1;draw()}
      for(const value of [s?.n??0,seconds(s?.mean),seconds(s?.std)])tr.insertCell().textContent=value
      tr.insertCell().append(sparkBand(points,item)||'—')
    }
    draw()
  }
}
