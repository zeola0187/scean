import { deflateSync, inflateSync } from 'node:zlib';
import { CardError, canonical, crc32, pngChunk, sha, strictJson } from './codec.js';

const MiB=1024*1024;
export const PORTABLE_SCRIPT_LIMITS=Object.freeze({fileBytes:32*MiB,payloadBytes:16*MiB,coverBytes:8*MiB,decodedCoverBytes:64*MiB,coverPixels:4096*4096,depth:96,entries:300_000});
export const PORTABLE_SCRIPT_FORMAT='scean-portable-script';
const version=1,marker='scEN'; // ancillary, private, reserved uppercase, unsafe to copy after image editing
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
const bytesOf=data=>{
  if(!Buffer.isBuffer(data)&&!(data instanceof Uint8Array))bad('PORTABLE_BYTES','Expected file bytes.');
  return Buffer.isBuffer(data)?data:Buffer.from(data.buffer,data.byteOffset,data.byteLength);
};
function bad(code,message){throw new CardError(code,message);}
function requireSize(bytes,limit){if(!bytes.length||bytes.length>limit)bad('PORTABLE_LIMIT','The file or its contents exceed the portable script size limit.');}
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const validDigest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const own=(value,key)=>Object.hasOwn(value,key);
function validateJsonTree(value){
  let entries=0;
  const seen=new Set();
  function visit(v,depth){
    if(++entries>PORTABLE_SCRIPT_LIMITS.entries||depth>PORTABLE_SCRIPT_LIMITS.depth)bad('PORTABLE_LIMIT','Portable script JSON exceeds its complexity limit.');
    if(v===null||typeof v==='string'||typeof v==='boolean')return;
    if(typeof v==='number'){
      if(!Number.isFinite(v)||Object.is(v,-0))bad('PORTABLE_JSON','Non-canonical number in portable script.');
      return;
    }
    if(typeof v!=='object'||seen.has(v))bad('PORTABLE_JSON','Portable script must be an acyclic JSON value.');
    seen.add(v);
    const proto=Object.getPrototypeOf(v);
    const names=Reflect.ownKeys(v),array=Array.isArray(v);
    if(array?proto!==Array.prototype||names.length!==v.length+1:proto!==Object.prototype&&proto!==null)bad('PORTABLE_JSON','Unexpected JSON object or sparse array.');
    for(const k of names){
      if(array&&k==='length')continue;
      if(typeof k!=='string'||['__proto__','prototype','constructor'].includes(k)||(array&&(!/^(?:0|[1-9]\d*)$/.test(k)||Number(k)>=v.length)))bad('PORTABLE_JSON','Unsafe JSON field in portable script.');
      const field=Object.getOwnPropertyDescriptor(v,k);
      if(!field.enumerable||!own(field,'value'))bad('PORTABLE_JSON','Non-data JSON field in portable script.');
      visit(field.value,depth+1);
    }
    seen.delete(v);
  }
  if(!object(value))bad('PORTABLE_JSON','Portable script payload must be an object.');
  visit(value,0);
}
function payloadHash(payload){
  validateJsonTree(payload);
  const bytes=Buffer.from(canonical(payload),'utf8');
  requireSize(bytes,PORTABLE_SCRIPT_LIMITS.payloadBytes);
  return sha(bytes);
}
function readJson(bytes){
  try{return strictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{maxBytes:PORTABLE_SCRIPT_LIMITS.fileBytes});}
  catch(e){if(e.code==='LIMIT')bad('PORTABLE_LIMIT','Portable script JSON exceeds its bounds.');bad('PORTABLE_JSON','Invalid or ambiguous UTF-8 JSON in portable script.');}
}
function pngStructure(bytes,{withAsset=false}={}){
  requireSize(bytes,withAsset?PORTABLE_SCRIPT_LIMITS.fileBytes:PORTABLE_SCRIPT_LIMITS.coverBytes);
  const fail=()=>bad('PORTABLE_PNG','Invalid, damaged or unsupported PNG cover.');
  if(!bytes.subarray(0,8).equals(signature))fail();
  let offset=8,count=0,canvas=null,palette=0,transparent=false,iend=false,idatState=0,asset=null;
  const image=[],blocks=[];
  while(offset<bytes.length){
    if(++count>8192||offset+12>bytes.length)fail();
    const n=bytes.readUInt32BE(offset),end=offset+n+12;
    if(end>bytes.length)fail();
    const raw=bytes.subarray(offset,end),tb=raw.subarray(4,8),type=tb.toString('latin1'),data=raw.subarray(8,-4);
    if(!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type)||crc32(raw.subarray(4,-4))!==raw.readUInt32BE(raw.length-4))fail();
    if(!canvas&&type!=='IHDR')fail();
    if(type!=='IDAT'&&idatState===1)idatState=2;
    if(type==='IHDR'){
      if(canvas||n!==13)fail();
      const width=data.readUInt32BE(0),height=data.readUInt32BE(4),depth=data[8],color=data[9],interlace=data[12];
      const depths={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
      if(!width||!height||width*height>PORTABLE_SCRIPT_LIMITS.coverPixels||width>4096||height>4096||!depths[color]?.includes(depth)||data[10]||data[11]||interlace>1)fail();
      canvas={width,height,depth,color,interlace};
      image.push(raw);
    }else if(type==='PLTE'){
      if(palette||idatState||transparent||!n||n%3||n>768||[0,4].includes(canvas.color)||(canvas.color===3&&n/3>2**canvas.depth))fail();
      palette=n/3;image.push(raw);
    }else if(type==='tRNS'){
      if(transparent||idatState||![0,2,3].includes(canvas.color)||(canvas.color===0&&n!==2)||(canvas.color===2&&n!==6)||(canvas.color===3&&(!n||n>palette)))fail();
      transparent=true;image.push(raw);
    }else if(type==='IDAT'){
      if(idatState===2||(canvas.color===3&&!palette))fail();
      idatState=1;image.push(raw);blocks.push(data);
    }else if(type==='IEND'){
      if(n||!idatState||end!==bytes.length)fail();
      iend=true;image.push(raw);break;
    }else if(type===marker&&withAsset){
      if(asset!==null||!n)bad('PORTABLE_PNG','Multiple or empty portable script chunks.');
      asset=data;
    }else if(/^[A-Z]/.test(type)||['acTL','fcTL','fdAT'].includes(type))fail();
    // All other ancillary chunks, including EXIF, text, and Tavern metadata,
    // are stripped. Never copy arbitrary text/profile payloads into a cover.
    offset=end;
  }
  if(!iend)fail();
  const {width,height,depth,color,interlace}=canvas,channels={0:1,2:3,3:1,4:2,6:4}[color];
  const passes=interlace?[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:[[0,0,1,1]];
  let total=0;const rows=[];
  for(const [left,top,stepX,stepY] of passes){
    const w=Math.ceil((width-left)/stepX),h=Math.ceil((height-top)/stepY);
    if(w<=0||h<=0)continue;
    const size=1+Math.ceil(w*depth*channels/8);
    total+=size*h;rows.push([size,h]);
  }
  if(total>PORTABLE_SCRIPT_LIMITS.decodedCoverBytes)bad('PORTABLE_LIMIT','The PNG cover decodes beyond its pixel data limit.');
  const compressed=Buffer.concat(blocks);
  let pixels;
  try{
    const result=inflateSync(compressed,{maxOutputLength:total,info:true});
    if(result.engine.bytesWritten!==compressed.length)fail();
    pixels=result.buffer;
  }catch{fail();}
  if(pixels.length!==total)fail();
  offset=0;
  for(const [size,n] of rows)for(let i=0;i<n;i++,offset+=size)if(pixels[offset]>4)fail();
  const clean=Buffer.concat([signature,...image]);
  requireSize(clean,PORTABLE_SCRIPT_LIMITS.coverBytes);
  return {asset,clean};
}
function defaultCover(){
  // A small, deterministic curtain motif; no external file, font, or runtime.
  const width=640,height=900,header=Buffer.alloc(13),stride=1+3*width,raw=Buffer.alloc(height*stride);
  header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*stride+1+x*3,centre=Math.abs(x-width/2),curtain=centre>width*(.23+.13*y/height)||y<48,stage=y>height*.76;
    const line=(x===18||x===width-19||y===18||y===height-19),light=1-(Math.abs(x-width/2)/width+Math.abs(y-height*.5)/height)*.65;
    const c=line?[151,103,59]:curtain?[75+18*Math.sin(x/22),19,33]:stage?[54*light,38*light,42*light]:[30*light,27*light,44*light];
    raw[i]=c[0];raw[i+1]=c[1];raw[i+2]=c[2];
  }
  return Buffer.concat([signature,pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(raw)),pngChunk('IEND',Buffer.alloc(0))]);
}
let builtIn;
export function encodePortableScript({payload,format,coverPng}={}){
  if(!['png','json'].includes(format))bad('PORTABLE_FORMAT','Portable script format must be PNG or JSON.');
  const hash=payloadHash(payload);
  const cover=coverPng==null?(format==='png'?(builtIn??=defaultCover()):null):pngStructure(bytesOf(coverPng)).clean;
  const envelope={format:PORTABLE_SCRIPT_FORMAT,version,hash,coverHash:cover?sha(cover):null,payload};
  if(format==='json'){
    const file=Buffer.from(JSON.stringify({...envelope,...cover?{coverPng:cover.toString('base64')}:{}},null,2)+'\n');
    requireSize(file,PORTABLE_SCRIPT_LIMITS.fileBytes);
    return file;
  }
  const chunk=pngChunk(marker,Buffer.from(canonical(envelope)));
  const file=Buffer.concat([cover.subarray(0,-12),chunk,cover.subarray(-12)]);
  requireSize(file,PORTABLE_SCRIPT_LIMITS.fileBytes);
  return file;
}
export function decodePortableScript(data){
  const bytes=bytesOf(data);
  requireSize(bytes,PORTABLE_SCRIPT_LIMITS.fileBytes);
  const png=bytes.subarray(0,8).equals(signature);
  let coverPng=null,json=bytes;
  if(png){
    const {asset,clean}=pngStructure(bytes,{withAsset:true});
    if(asset===null)bad('PORTABLE_FORMAT','This PNG has no SCEAN portable script.');
    coverPng=clean;json=asset;
  }
  const envelope=readJson(json);
  if(!object(envelope)||envelope.format!==PORTABLE_SCRIPT_FORMAT)bad('PORTABLE_FORMAT','Not a SCEAN portable script.');
  if(envelope.version!==version)bad('PORTABLE_VERSION','Unsupported SCEAN portable script version.');
  const {payload,hash,coverHash}=envelope;
  const keys=new Set(['format','version','hash','coverHash','payload',...(!png&&own(envelope,'coverPng')?['coverPng']:[])]);
  if(Object.keys(envelope).length!==keys.size||Object.keys(envelope).some(k=>!keys.has(k)))bad('PORTABLE_JSON','Unexpected or missing portable script envelope field.');
  if(!validDigest(hash)||payloadHash(payload)!==hash)bad('PORTABLE_HASH','Portable script integrity check failed.');
  if(!png&&own(envelope,'coverPng')){
    if(typeof envelope.coverPng!=='string'||!envelope.coverPng.length||envelope.coverPng.length>Math.ceil(PORTABLE_SCRIPT_LIMITS.coverBytes/3)*4)bad('PORTABLE_PNG','Invalid embedded cover.');
    const cover=Buffer.from(envelope.coverPng,'base64');
    if(cover.toString('base64')!==envelope.coverPng)bad('PORTABLE_PNG','Embedded cover is not canonical base64.');
    coverPng=pngStructure(cover).clean;
    if(!coverPng.equals(cover))bad('PORTABLE_PNG','Unexpected private metadata in embedded cover.');
  }
  if((coverPng?sha(coverPng):null)!==coverHash)bad('PORTABLE_HASH','Portable script cover integrity check failed.');
  return {payload,coverPng,hash};
}
export function isPortableScript(data){
  const bytes=bytesOf(data);
  if(!bytes.length||bytes.length>PORTABLE_SCRIPT_LIMITS.fileBytes)return false;
  if(bytes.subarray(0,8).equals(signature)){
    // Sniff the type before reading CRC/content so a damaged asset reports a
    // portable asset error rather than silently taking the ordinary card path.
    for(let off=8,seen=0;off+8<=bytes.length&&seen++<8192;){
      if(bytes.toString('latin1',off+4,off+8)===marker)return true;
      off+=12+bytes.readUInt32BE(off);
    }
    return false;
  }
  try{return JSON.parse(bytes.toString('utf8'))?.format===PORTABLE_SCRIPT_FORMAT;}
  catch{return /"format"\s*:\s*"scean-portable-script"/.test(bytes.toString('utf8',0,4096));}
}

