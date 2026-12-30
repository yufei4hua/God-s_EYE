import test from 'node:test'
import assert from 'node:assert/strict'
import {visionStart,reviewLimit,restoreTimeline} from '../src/adapters/puzzles/333/vision/offline-policy.js'
import {searchWindow} from '../src/adapters/puzzles/333/vision/search-window.js'

test('只为已知起表的普通录像预过滤，保留缓冲和定位预热帧',()=>{
  const mark={start:12,at:25}
  assert(Math.abs(visionStart(mark,26)-11.35)<1e-8)
  for(const other of [null,{...mark,blind:true},{...mark,estimated:true},
    {...mark,start:NaN},{...mark,start:1},{...mark,start:26}]){
    assert.equal(visionStart(other,26),0)
  }
  assert.equal(visionStart(mark,12.1),0)
})

test('跳过观察后恢复原片帧号、相邻帧、姿态和格网证据，时间戳不重复累加',()=>{
  for(const hz of [25,29,60]){
    const mark={start:6,at:10}
    const all=Array.from({length:11*hz},(_,i)=>i/hz).filter((_,i)=>i%23)
    const begin=all.findIndex(t=>t>=visionStart(mark,11))
    const times=all.slice(begin)
    const result=searchWindow(times,times,times.length-3,mark,rows=>({
      ok:true,events:[{frame:5,sec:rows[5]}],support:new Float32Array(rows.length*3).fill(1),poses:rows
    }),true)
    result.info={frames:times.length,searchWindow:result.searchWindow}
    result.times=times.slice(0,-3)
    restoreTimeline(result,all.slice(0,begin))
    const {info,events:[e]}=result
    assert.equal(info.frames,all.length)
    assert.equal(info.processedFrames,times.length)
    assert.equal(info.omitted,begin)
    assert.equal(e.sec,all[e.frame])
    assert.equal(all[e.frame-1],result.times[e.frame-1])
    assert.equal(result.poses[e.frame-info.searchWindow.offset],e.sec)
    assert.equal(result.support.length,3*result.times.length)
    assert.equal(result.support[3*info.searchWindow.offset-1],0)
    assert.equal(result.support[3*info.searchWindow.offset],1)
  }
})

test('裁剪窗口失败不在预热帧上重复搜索，首步在边界时标明需要恢复原片',()=>{
  const times=Array.from({length:120},(_,i)=>i/30)
  for(const boundary of [false,true]){
    let count=0
    const out=searchWindow(times,times,times.length,{start:1},()=>{
      count++
      return {ok:boundary,events:[{frame:0}]}
    },true)
    assert.equal(count,1)
    assert.equal(out.ok,false)
    assert.equal(out.searchWindow.boundary,boundary)
  }
})

test('自动复查只在取景不稳定且有剩余时间时启动，手动不限时且保留全部复查',()=>{
  const weak={points:14,sparseRatio:.1,inference:8000,search:1000}
  const good={...weak,points:19,sparseRatio:.01}
  assert.equal(reviewLimit({},weak,13000),'')
  assert.equal(reviewLimit({},{...good,sparseRatio:.12},13000),'')
  assert.match(reviewLimit({},good,13000),/稳定/)
  assert.match(reviewLimit({},weak,5000),/时间/)
  assert.match(reviewLimit({review:true},weak,13000),/复核/)
  assert.match(reviewLimit({conflict:true},weak,13000),/打乱/)
  assert.equal(reviewLimit(null,good,0),'')
})
