export type ArtImageResult={url:string;loaded:boolean}

type DecodableImage=Pick<HTMLImageElement,'src'|'currentSrc'|'complete'|'naturalWidth'|'onload'|'onerror'|'decode'|'removeAttribute'|'fetchPriority'>
type ArtProgress=(completed:number,total:number,url:string,loaded:boolean)=>void
type ArtPriority='high'|'low'
type ArtImageJob={image:DecodableImage;url:string;priority:ArtPriority;sequence:number;timeoutMs:number;promise:Promise<boolean>;resolve:(loaded:boolean)=>void;started:boolean;cancel?:()=>void}
const ART_IMAGE_CONCURRENCY=6
const jobsByImage=new WeakMap<object,ArtImageJob>()
const failedImages=new WeakMap<object,string>()
const queuedJobs:ArtImageJob[]=[]
let activeJobs=0,jobSequence=0

export function isArtImageLoading(image:object){return jobsByImage.has(image)}
export function isArtImageFailed(image:object,url?:string){const failedUrl=failedImages.get(image);return failedUrl!==undefined&&(url===undefined||url===failedUrl)}

function pumpArtQueue(){
  while(activeJobs<ART_IMAGE_CONCURRENCY&&queuedJobs.length){
    queuedJobs.sort((a,b)=>(a.priority==='high'?0:1)-(b.priority==='high'?0:1)||a.sequence-b.sequence)
    const job=queuedJobs.shift()!
    if(jobsByImage.get(job.image as object)!==job)continue
    job.started=true
    activeJobs++
    const {image,url}=job
    let settled=false
    let timeout:ReturnType<typeof setTimeout>
    const previousLoad=image.onload,previousError=image.onerror
    let loadHandler:DecodableImage['onload'],errorHandler:DecodableImage['onerror']
    const finish=(loaded:boolean)=>{
      if(settled)return
      settled=true
      clearTimeout(timeout)
      if(image.onload===loadHandler)image.onload=previousLoad
      if(image.onerror===errorHandler)image.onerror=previousError
      if(loaded)failedImages.delete(image as object);else failedImages.set(image as object,url)
      if(jobsByImage.get(image as object)===job)jobsByImage.delete(image as object)
      activeJobs--
      job.resolve(loaded)
      pumpArtQueue()
    }
    const decode=()=>{void image.decode().then(()=>finish(true),()=>finish(false))}
    loadHandler=event=>{previousLoad?.call(image as HTMLImageElement,event);decode()}
    errorHandler=event=>{previousError?.call(image as HTMLImageElement,event);finish(false)}
    image.onload=loadHandler
    image.onerror=errorHandler
    job.cancel=()=>finish(false)
    timeout=setTimeout(()=>{finish(false);image.removeAttribute('src')},Math.max(1,job.timeoutMs))
    image.fetchPriority=job.priority
    if(image.src===url||image.currentSrc===url){
      if(image.complete===true){if((image.naturalWidth??1)>0)decode();else{image.removeAttribute('src');image.src=url}}
    }else image.src=url
  }
}

/** Queue one image request and decode under the shared six-image concurrency cap. */
export function queueArtImage(image:DecodableImage,url:string,priority:ArtPriority='high',retry=false,timeoutMs=20_000):Promise<boolean>{
  const key=image as object,existing=jobsByImage.get(key)
  if(existing){
    if(existing.url!==url){
      if(existing.started){existing.cancel?.();image.removeAttribute('src')}
      else{
        const queuedIndex=queuedJobs.indexOf(existing)
        if(queuedIndex>=0)queuedJobs.splice(queuedIndex,1)
        if(jobsByImage.get(key)===existing)jobsByImage.delete(key)
        existing.resolve(false)
      }
    }else{
      if(priority==='high'&&existing.priority==='low'){
        existing.priority='high'
        image.fetchPriority='high'
        if(!existing.started)pumpArtQueue()
      }
      return existing.promise
    }
  }
  const failedUrl=failedImages.get(key)
  if(failedUrl===url&&!retry)return Promise.resolve(false)
  if(failedUrl!==undefined&&failedUrl!==url)failedImages.delete(key)
  if(retry&&failedUrl===url){image.removeAttribute('src');failedImages.delete(key)}
  let resolveJob!:(loaded:boolean)=>void
  const promise=new Promise<boolean>(resolve=>{resolveJob=resolve})
  const job:ArtImageJob={image,url,priority,sequence:jobSequence++,timeoutMs,promise,resolve:resolveJob,started:false}
  jobsByImage.set(key,job)
  queuedJobs.push(job)
  pumpArtQueue()
  return promise
}

/** Resolve only after decode; failed requests never count as loaded images. */
export async function preloadImageUrls(
  urls:readonly string[],
  createImage:(url:string)=>DecodableImage=()=>new Image() as DecodableImage,
  onProgress:ArtProgress=()=>{},
  timeoutMs=20_000,
  maxConcurrent=6,
  priority:ArtPriority='high',
):Promise<ArtImageResult[]>{
  let completed=0,nextIndex=0
  const images=urls.map(url=>createImage(url)),results:Array<ArtImageResult>=new Array(urls.length)
  const worker=async()=>{
    while(true){
      const index=nextIndex++
      if(index>=urls.length)return
      const url=urls[index],loaded=await queueArtImage(images[index],url,priority,true,timeoutMs)
      completed++
      onProgress(completed,urls.length,url,loaded)
      results[index]={url,loaded}
    }
  }
  const concurrency=Math.min(urls.length,Math.max(1,Math.floor(maxConcurrent)||1))
  await Promise.all(Array.from({length:concurrency},()=>worker()))
  return results
}
