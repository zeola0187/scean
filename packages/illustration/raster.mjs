
import { inflateSync } from 'node:zlib'
const png = Buffer.from('89504e470d0a1a0a','hex')
const crcTable=Uint32Array.from({length:256},(_,i)=>{let n=i;for(let j=0;j<8;j++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n})
function crc(b){let n=0xffffffff;for(const v of b)n=crcTable[(n^v)&255]^(n>>>8);return (n^0xffffffff)>>>0}
const bad=()=>{throw Error('INVALID_OR_UNSUPPORTED_RASTER')}
function dims(w,h){if(!w||!h||w>8192||h>8192||w*h>34_000_000)bad()}
export function inspectRaster(b){
  if(b.length<24||b.length>16*1024*1024)bad()
  if(b.subarray(0,8).equals(png)){
    let w,h,depth,kind,ended=false,plte=false;const data=[]
    for(let p=8;p<b.length;){
      if(p+12>b.length)bad()
      const n=b.readUInt32BE(p),head=p+4,d=p+8,end=d+n,t=b.toString('ascii',head,d)
      if(end+4>b.length||crc(b.subarray(head,end))!==b.readUInt32BE(end))bad()
      if(p===8&&t!=='IHDR')bad()
      if(t==='IHDR'){if(p!==8||n!==13)bad();w=b.readUInt32BE(d);h=b.readUInt32BE(d+4);dims(w,h);depth=b[d+8];kind=b[d+9];if(b[d+10]||b[d+11]||b[d+12])bad()}
      else if(t==='PLTE'){if(!n||n%3||n>768)bad();plte=true}
      else if(t==='IDAT')data.push(b.subarray(d,end))
      else if(t==='IEND'){if(n||end+4!==b.length)bad();ended=true;break}
      else if(t[0]===t[0]?.toUpperCase())bad()
      p=end+4
    }
    const channels={0:1,2:3,3:1,4:2,6:4}[kind],depths={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]}[kind]
    if(!ended||!data.length||!channels||!depths.includes(depth)||(kind===3&&!plte))bad()
    const stride=Math.ceil(w*channels*depth/8)+1,n=stride*h;if(n>128*1024*1024)bad()
    let raw;try{raw=inflateSync(Buffer.concat(data),{maxOutputLength:n})}catch{bad()}
    if(raw.length!==n)bad();for(let i=0;i<n;i+=stride)if(raw[i]>4)bad()
    return {mime:'image/png',width:w,height:h,byteLength:b.length}
  }
  // JPEG/WebP are accepted by the host decoder path only, not this strict PNG ingress.
  return bad()
}


export function stripPngMetadata(bytes){
  const b=Buffer.from(bytes)
  inspectRaster(b)
  const chunks=[b.subarray(0,8)]
  for(let p=8;p<b.length;){const n=b.readUInt32BE(p),t=b.toString('ascii',p+4,p+8),end=p+n+12;if(['IHDR','PLTE','tRNS','IDAT','IEND'].includes(t))chunks.push(b.subarray(p,end));p=end}
  return Buffer.concat(chunks)
}