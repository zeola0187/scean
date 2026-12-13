
import { generateImage } from './vendor/lib/image-providers.js'
import { inspectRaster, stripPngMetadata } from './raster.mjs'
const origin='https://api.openai.com'
export function createOpenAIImages({model,credential,fetchImpl=globalThis.fetch,maxRefs=3,allowExternal=false}={}){
  if(typeof model!=='string'||!/^gpt-image-[a-zA-Z0-9.-]+$/.test(model)||typeof credential!=='function'||typeof fetchImpl!=='function')throw Error('IMAGES_CONFIGURATION_INVALID')
  return async ({prompt,refs,options={},mark,signal})=>{
    if(!allowExternal && fetchImpl===globalThis.fetch)throw Error('EXTERNAL_TRANSPORT_DISABLED')
    if(refs.length>maxRefs)throw Error('TOO_MANY_REFERENCES')
    const apiKey=await credential()
    const validQuality=['low','medium','high'].includes(options.quality)?options.quality:'low'
    const size=['1024x1024','1024x1536','1536x1024'].includes(options.size)?options.size:'1024x1024'
    let posted=false
    const out=await generateImage({provider:'openai',baseUrl:origin+'/v1',model,apiKey,authMode:apiKey?'bearer':'none',options:{size,quality:validQuality,outputFormat:'png',timeoutMs:590000}},
      {positive:prompt,quality:validQuality,references:refs.map(x=>({data:stripPngMetadata(x.bytes),mediaType:'image/png'}))},
      {signal,onGenerationSubmit:mark,maxImageBytes:16*1024*1024,fetchImpl:async(url,init)=>{
        const u=new URL(url)
        if(posted||u.origin!==origin||u.username||u.password||u.search||u.hash||init?.method!=='POST'||u.pathname!==(refs.length?'/v1/images/edits':'/v1/images/generations'))throw Error('ONLY_INLINE_OFFICIAL_IMAGES')
        posted=true
        return fetchImpl(u.href,{...init,redirect:'error'})
      }})
    const bytes=Buffer.from(out.bytes)
    inspectRaster(bytes)
    return {bytes:stripPngMetadata(bytes),usage:out.usage??null}
  }
}

