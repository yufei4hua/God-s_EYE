// 局部格网到固定色系的对应关系，兼容镜像输入。
import {FACELETS} from '../blind/bld-cube.js'
import {FRAMES} from '../review/view-math.js'
const reflect=v=>[-v[0],v[1],v[2]]
const ref=FACELETS.map(({pos,n})=>FACELETS.findIndex(c=>
  String(c.pos)===String(reflect(pos))&&String(c.n)===String(reflect(n))))
export const charts=[false,true].map(mirror=>FRAMES.map(f=>({
  indices:mirror?ref.map(i=>f.indices[i]):f.indices,
  axes:f.rows.map((x,j)=>mirror&&j<3?-x:x)
})))
