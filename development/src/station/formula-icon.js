import {diagramState,topPermutation} from '../adapters/puzzles/333/review/formula-math.js'

// 顶视图中后、前从左向右，右、左从上向下读取。
const rim=[47,46,45,11,10,9,18,19,20,36,37,38]
export const formulaColors={U:'#ffda32',R:'#ff851c',F:'#13a977',D:'#f6f7fa',L:'#e43846',B:'#277aea'}
const cache=new Map()
function svg(name,attrs){
  const node=document.createElementNS('http://www.w3.org/2000/svg',name)
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v)
  return node
}
// 传入 state 时直接绘制该局面，不再由公式推导。
export function formulaIcon(item,alg='',arrows=true,state=''){
  const oll=item.family==='OLL',show=arrows&&!oll
  const key=[item.id,alg,show,state,oll].join('/')
  if(cache.has(key))return cache.get(key).cloneNode(true)
  state||=diagramState(item.name,alg)
  const root=svg('svg',{viewBox:'0 0 120 120','aria-hidden':true})
  function rect(x,y,width,height,face){
    root.append(svg('rect',{x,y,width,height,rx:3.6,fill:oll&&face!=='U'?'#e4e9f1':formulaColors[face]}))
  }
  for(let i=0;i<9;i++)rect(16+i%3*30,16+Math.floor(i/3)*30,28,28,state[i])
  rim.forEach((index,i)=>{
    const face=state[index],v=16+i%3*30
    if(oll&&face!=='U')return
    if(i<3||i>=6&&i<9)rect(v,i<3?1:108,28,11,face)
    else rect(i<6?108:1,v,11,28,face)
  })
  if(show){
    const p=topPermutation(state),tips=[]
    const six=p.filter((j,i)=>j!==i).length===6
    for(const i of [0,2,6,8,1,3,5,7]){
      const j=p[i]
      if(i===j)continue
      const x=j%3-i%3,y=Math.floor(j/3)-Math.floor(i/3),two=p[j]===i
      const transform='translate('+(30+i%3*30)+' '+(30+Math.floor(i/3)*30)+') rotate('+Math.atan2(y,x)*180/Math.PI+')'
      const stroke=i%2?'#0567b2':'#bd2257',end=30*Math.hypot(x,y)-(two?1:4)
      const path=(d,color=stroke,w=3.8)=>svg('path',{transform,d,stroke:color,'stroke-width':w,
        'stroke-linecap':'round','stroke-linejoin':'round',fill:'none'})
      if(!two||i<j){
        const line='M'+(two?1:6)+' 0H'+end
        if(i%2&&six)root.append(path(line,formulaColors.U,7))
        root.append(path(line))
      }
      const tip=path('M'+(end-6.5)+' -5.2L'+end+' 0l-6.5 5.2')
      tip.dataset.from=i;tip.dataset.to=j
      tips.push(tip)
    }
    root.append(...tips)
  }
  if(cache.size>=240)cache.clear()
  cache.set(key,root)
  return root.cloneNode(true)
}
