import {readFileSync} from 'node:fs'
import {layerKey,layerPatterns} from '../src/adapters/puzzles/333/review/last-layer.js'
import {diagramState,matchKey,fixedMoves,startOf,words,gripKey,topPermutation} from '../src/adapters/puzzles/333/review/formula-math.js'

// 同一手序可能有多种括号或半转记法。优先保留 GAN 的教学写法，
// 同一固定轴路径下的不同换握、左右手和宽转仍能作为独立选项。
function compile(name,family,{key,gan=[],jperm=[],algorithms}){
  const methods=new Map()
  for(const [source,list] of [['GAN',gan],['J Perm',jperm],['',algorithms]]){
    for(const alg of list){
      const tokens=words(alg)
      if(tokens[0]?.startsWith('y'))throw Error('起手偏航应移至图标 '+name)
      const state=diagramState(name,alg)
      if([startOf(alg),state].some(s=>layerKey(s,'D',family)!==key))throw Error('公式与标准局面不符 '+name+' '+alg)
      const match=matchKey(fixedMoves(alg)),grip=gripKey(tokens)
      const same=methods.get(grip)
      if(same){
        if(same.match!==match)throw Error('手法索引冲突 '+name)
        if(source&&!same.source.includes(source))same.source+=' · '+source
        continue
      }
      methods.set(grip,{alg,source,match,grip,referenceSteps:tokens.filter(m=>!/[xyz]/.test(m)).length})
    }
  }
  return [...methods.values()]
}

// 固定名称来自独立的标准局面，不能用待校验公式给自己定义名称。
export function buildFormulas(source=JSON.parse(readFileSync(new URL('../src/data/formulas.json',import.meta.url)))){
  const result={},all=new Set()
  for(const [family,total,count] of [['PLL',288,22],['OLL',216,58]]){
    const cases=result[family]=[]
    for(const [name,{key}] of Object.entries(source)){
      if(!key.startsWith(family+'/'))continue
      const skip=name===family+' Skip'
      const methods=compile(name,family,source[name])
      if(skip!==!methods.length||all.has(key))throw Error('重复或缺失局面 '+name)
      all.add(key)
      const patterns=layerPatterns(startOf(methods[0]?.alg||''),'D',family)
      if(!patterns.has(key))throw Error('局面无效 '+name)
      cases.push({id:family+'-'+(skip?'Skip':name.replace('OLL ','')),family,name,skip,key,methods,
        theory:patterns.size/total})
    }
    cases.sort((a,b)=>a.skip-b.skip||a.name.localeCompare(b.name,'en',{numeric:true}))
    if(cases.length!==count||Math.abs(cases.reduce((v,c)=>v+c.theory,0)-1)>1e-10)
      throw Error(family+' 局面不完整')
  }
  // 原库这两对使用同一正面。其他教学手法的正面由实际首步决定。
  const perm=n=>topPermutation(diagramState(n,source[n].algorithms[0]))
  for(const [a,b] of [['Ga','Gb'],['Gc','Gd']]){
    const p=perm(a)
    if(!perm(b).every((j,i)=>p[j]===i))throw Error(a+' 与 '+b+' 未按逆循环配对')
  }
  return result
}
