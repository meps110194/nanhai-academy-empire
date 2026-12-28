import test from 'node:test'
import assert from 'node:assert/strict'
import { preloadImageUrls, queueArtImage } from '../src/v2/art-loader.ts'

test('素材只在載入並完成 decode 後才標記成功',async()=>{
  const progress=[]
  class LoadedImage{onload=null;onerror=null;src='';async decode(){await Promise.resolve()};constructor(){queueMicrotask(()=>this.onload?.())}}
  const result=await preloadImageUrls(['one.webp','two.webp'],()=>new LoadedImage(),(done,total)=>progress.push([done,total]))
  assert.deepEqual(result,[{url:'one.webp',loaded:true},{url:'two.webp',loaded:true}])
  assert.deepEqual(progress,[[1,2],[2,2]])
})

test('圖片請求或 decode 失敗會保留失敗結果，不會偽裝成已載入',async()=>{
  class FailedRequest{onload=null;onerror=null;_src='';set src(value){this._src=value;queueMicrotask(()=>this.onerror?.())}get src(){return this._src}async decode(){}}
  class FailedDecode{onload=null;onerror=null;_src='';set src(value){this._src=value;queueMicrotask(()=>this.onload?.())}get src(){return this._src}async decode(){throw new Error('decode failed')}}
  resultIndex=0
  const result=await preloadImageUrls(['request-failed.webp','decode-failed.webp'],()=>resultIndex++===0?new FailedRequest():new FailedDecode())
  assert.deepEqual(result,[{url:'request-failed.webp',loaded:false},{url:'decode-failed.webp',loaded:false}])
})

test('圖片請求或 decode 永不完成時會逾時並只回報一次',async()=>{
  const progress=[]
  class StalledImage{onload=null;onerror=null;src='';async decode(){return new Promise(()=>{})}removeAttribute(name){if(name==='src')this.src=''}}
  const result=await preloadImageUrls(['stalled.webp'],()=>new StalledImage(),(done,total,url,loaded)=>progress.push([done,total,url,loaded]),5)
  assert.deepEqual(result,[{url:'stalled.webp',loaded:false}])
  assert.deepEqual(progress,[[1,1,'stalled.webp',false]])
})

test('單張圖片逾時只標記該檔失敗，其餘優先佇列仍完成',async()=>{
  const progress=[]
  class StalledImage{onload=null;onerror=null;_src='';set src(value){this._src=value}get src(){return this._src}async decode(){return new Promise(()=>{})}removeAttribute(name){if(name==='src')this._src=''}}
  class LoadedImage{onload=null;onerror=null;_src='';set src(value){this._src=value;queueMicrotask(()=>this.onload?.())}get src(){return this._src}async decode(){return Promise.resolve()}removeAttribute(name){if(name==='src')this._src=''}}
  const result=await preloadImageUrls(['stalled-priority.webp','ready-priority.webp'],url=>url.startsWith('stalled-')?new StalledImage():new LoadedImage(),(done,total,url,loaded)=>progress.push({done,total,url,loaded}),20,2,'high')
  assert.deepEqual(result,[{url:'stalled-priority.webp',loaded:false},{url:'ready-priority.webp',loaded:true}])
  assert.ok(progress.some(item=>item.url==='ready-priority.webp'&&item.loaded),'其他圖片應在卡住圖片逾時前完成')
  assert.ok(progress.some(item=>item.url==='stalled-priority.webp'&&!item.loaded),'卡住圖片只回報一次失敗')
})

test('逾時圖片可以使用明確 retry 重新載入',async()=>{
  class RetryImage{onload=null;onerror=null;_src='';attempts=0;set src(value){this._src=value;this.attempts++;if(this.attempts>1)queueMicrotask(()=>this.onload?.())}get src(){return this._src}async decode(){return Promise.resolve()}removeAttribute(name){if(name==='src')this._src=''}}
  const image=new RetryImage()
  assert.equal(await queueArtImage(image,'retry-after-timeout.webp','high',true,5),false)
  assert.equal(await queueArtImage(image,'retry-after-timeout.webp','high',true,100),true)
  assert.equal(image.attempts,2,'重試應發出新的圖片請求')
})

test('同一張圖片改指向新素材時會取消舊工作並載入新網址',async()=>{
  class ReassignedImage{
    onload=null;onerror=null;_src='';fetchPriority='low'
    set src(value){this._src=value;if(value==='new-era.webp')queueMicrotask(()=>this.onload?.())}
    get src(){return this._src}
    async decode(){return Promise.resolve()}
    removeAttribute(name){if(name==='src')this._src=''}
  }
  const image=new ReassignedImage()
  const oldRequest=queueArtImage(image,'old-era.webp','low',true,1000)
  const newRequest=queueArtImage(image,'new-era.webp','high',true,1000)
  assert.equal(await oldRequest,false,'replaced work should settle as cancelled')
  assert.equal(await newRequest,true,'the new URL should be loaded and decoded')
  assert.equal(image.src,'new-era.webp','late completion of the old request must not restore the old artwork')
})

test('素材預載最多同時啟動指定數量的圖片',async()=>{
  let active=0,peak=0
  class DelayedImage{
    onload=null;onerror=null;_src='';complete=false
    set src(value){this._src=value;active++;peak=Math.max(peak,active);setTimeout(()=>{this.complete=true;this.onload?.()},5)}
    get src(){return this._src}
    async decode(){active--;return Promise.resolve()}
    removeAttribute(name){if(name==='src')this._src=''}
  }
  const urls=Array.from({length:8},(_,index)=>`batch-${index}.webp`)
  const result=await preloadImageUrls(urls,()=>new DelayedImage(),()=>{},1000,2)
  assert.equal(result.every(image=>image.loaded),true)
  assert.equal(peak,2,'預載 worker pool 應將同時請求數限制在設定上限')
})

test('執行中 lazy 與重試圖片共用六張全域載入上限',async()=>{
  let active=0,peak=0
  class DelayedImage{
    onload=null;onerror=null;_src='';complete=false;fetchPriority='low'
    set src(value){this._src=value;active++;peak=Math.max(peak,active);setTimeout(()=>{this.complete=true;this.onload?.()},5)}
    get src(){return this._src}
    async decode(){active--;return Promise.resolve()}
    removeAttribute(name){if(name==='src')this._src=''}
  }
  const jobs=Array.from({length:10},(_,index)=>queueArtImage(new DelayedImage(),`runtime-${index}.webp`,index%2?'low':'high',true,1000))
  const result=await Promise.all(jobs)
  assert.equal(result.every(Boolean),true)
  assert.equal(peak,6,'開局 loader 以外的 lazy／重試請求也必須共用全域上限')
})

let resultIndex=0
