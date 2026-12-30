import {readFileSync} from 'node:fs'
import {layerKey,layerPatterns} from '../src/adapters/puzzles/333/review/last-layer.js'
import {diagramState,matchKey,fixedMoves,startOf,words,topPermutation} from '../src/adapters/puzzles/333/review/formula-math.js'

// 固定名称来自独立的标准局面，不能用待校验公式给自己定义名称。
export function buildFormulas(source=JSON.parse(readFileSync(new URL('../src/data/formulas.json',import.meta.url)))){
  const result={},all=new Set()
  for(const [family,total,count] of [['PLL',288,22],['OLL',216,58]]){
    const cases=result[family]=[]
    for(const [name,{key,algorithms}] of Object.entries(source)){
      if(!key.startsWith(family+'/'))continue
      const skip=name===family+' Skip'
      if(skip!==!algorithms.length||all.has(key))throw Error('重复或缺失局面 '+name)
      all.add(key)
      const methods=algorithms.map(alg=>{
        const state=diagramState(name,alg)
        if([startOf(alg),state].some(s=>layerKey(s,'D',family)!==key))throw Error('公式与标准局面不符 '+name+' '+alg)
        return {alg,match:matchKey(fixedMoves(alg)),referenceSteps:words(alg).filter(m=>!/[xyz]/.test(m)).length}
      })
      if(new Set(methods.map(m=>m.match)).size!==methods.length)throw Error('重复手法 '+name)
      const patterns=layerPatterns(startOf(algorithms[0]||''),'D',family)
      if(!patterns.has(key))throw Error('局面无效 '+name)
      cases.push({id:family+'-'+(skip?'Skip':name.replace('OLL ','')),family,name,skip,key,methods,
        theory:patterns.size/total})
    }
    cases.sort((a,b)=>a.skip-b.skip||a.name.localeCompare(b.name,'en',{numeric:true}))
    if(cases.length!==count||Math.abs(cases.reduce((v,c)=>v+c.theory,0)-1)>1e-10)
      throw Error(family+' 局面不完整')
  }
  const perm=n=>topPermutation(diagramState(n,source[n].algorithms[0]))
  for(const [a,b] of [['Ga','Gb'],['Gc','Gd']]){
    const p=perm(a)
    if(!perm(b).every((j,i)=>p[j]===i))throw Error(a+' 与 '+b+' 未按逆循环配对')
  }
  return result
}
