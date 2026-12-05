import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {pngChunk} from '../cardstudio-bundle/lib/codec.js';
import {encodePortableScript,decodePortableScript,isPortableScript,PORTABLE_SCRIPT_FORMAT} from '../cardstudio-bundle/lib/portable-script-codec.mjs';

const payload={script:{title:'星光下的試演',world:['下雨',3,null],panel:{html:'<div data-thing>主角</div>'}},data:{b:1,a:'台詞'}};
const sig=Buffer.from([137,80,78,71,13,10,26,10]);
function png({text=false,filters=0,trailer=false}={}){
  const h=Buffer.alloc(13);h.writeUInt32BE(1);h.writeUInt32BE(1,4);h[8]=8;h[9]=2;
  return Buffer.concat([sig,pngChunk('IHDR',h),...text?[pngChunk('tEXt',Buffer.from('Comment\0PRIVATE_EXIF_USER')),pngChunk('tEXt',Buffer.from('chara\0PRIVATE_LEGACY_TAVERN_CARD'))]:[],pngChunk('IDAT',deflateSync(Buffer.from([filters,220,0,55]))),pngChunk('IEND',Buffer.alloc(0)),...trailer?[Buffer.from('junk')]:[]]);
}
const write=(obj,n=0)=>Buffer.from(JSON.stringify(obj,null,n));
function mutate(buf,fn){const obj=JSON.parse(buf);fn(obj);return write(obj);}
const formats=['png','json'];

test('PNG/JSON round trip the complete opaque JSON payload with the same canonical identity',()=>{
  const sample=png(),hashes=formats.map(format=>{
    const bytes=encodePortableScript({payload,format,coverPng:sample});
    assert.equal(isPortableScript(bytes),true);
    const read=decodePortableScript(bytes);
    assert.deepEqual(read.payload,payload);
    assert.deepEqual(read.coverPng,sample);
    assert.equal(read.hash.length,64);
    assert.equal(decodePortableScript(encodePortableScript({payload:{data:payload.data,script:payload.script},format})).hash,read.hash);
    return read.hash;
  });
  assert.equal(hashes[0],hashes[1]);
  assert.equal(decodePortableScript(encodePortableScript({payload,format:'json'})).coverPng,null);
  const img=decodePortableScript(encodePortableScript({payload,format:'png'})).coverPng;
  assert.equal(img.readUInt32BE(16),640);
  assert.equal(img.readUInt32BE(20),900);
});

test('ordinary PNG, Tavern PNG and JSON are not identified as portable scripts',()=>{
  for(const bytes of [png(),png({text:true}),write({spec:'chara_card_v3',data:{description:'scean-portable-script'}})]){
    assert.equal(isPortableScript(bytes),false);
    assert.throws(()=>decodePortableScript(bytes),{code:'PORTABLE_FORMAT'});
  }
});

test('old cover metadata is stripped rather than shipped as a second card/private profile',()=>{
  for(const format of formats){
    const asset=encodePortableScript({format,payload,coverPng:png({text:true})});
    assert(!asset.includes(Buffer.from('PRIVATE_')));
    assert.deepEqual(decodePortableScript(asset).coverPng,png());
  }
});

test('malformed byte streams, trailer, bad CRC and bad raster filter are rejected',()=>{
  const cover=png();cover[29]^=2;
  for(const data of [cover,png({filters:8}),png({trailer:true})])for(const format of formats)assert.throws(()=>encodePortableScript({format,payload,coverPng:data}),{code:'PORTABLE_PNG'});
  const asset=encodePortableScript({payload,format:'png',coverPng:png()});
  const offset=asset.indexOf('scEN');
  asset[offset+4]^=1;
  assert(isPortableScript(asset));
  assert.throws(()=>decodePortableScript(asset),{code:'PORTABLE_PNG'});
});

test('payload hash, cover hash, canonical base64, format version and envelope shape are enforced',()=>{
  const good=encodePortableScript({payload,format:'json',coverPng:png()});
  for(const [edit,code] of [
    [e=>e.payload.script.world.push('change'),'PORTABLE_HASH'],
    [e=>e.coverHash='0'.repeat(64),'PORTABLE_HASH'],
    [e=>e.coverPng+='\n','PORTABLE_PNG'],
    [e=>e.version=2,'PORTABLE_VERSION'],
    [e=>e.extra='could affect approval','PORTABLE_JSON'],
    [e=>delete e.coverHash,'PORTABLE_JSON'],
  ])assert.throws(()=>decodePortableScript(mutate(good,edit)),{code});
  const duplicate=Buffer.from(good.toString().replace('"version": 1','"version": 1, "version": 2'));
  assert(isPortableScript(duplicate));
  assert.throws(()=>decodePortableScript(duplicate),{code:'PORTABLE_JSON'});
  assert.throws(()=>decodePortableScript(Buffer.from('{"format":"'+PORTABLE_SCRIPT_FORMAT+'","version":')), {code:'PORTABLE_JSON'});
});

test('non-JSON trees do not silently lose data or activate accessors',()=>{
  const cycle={};cycle.next=cycle;
  const sparse=[,1];
  const getter={get danger(){assert.fail('getter must not execute');}};
  for(const bad of [cycle,{missing:undefined},{n:Infinity},{n:-0},{sparse},{getter},JSON.parse('{"__proto__":{"polluted":true}}'),new Date()]){
    assert.throws(()=>encodePortableScript({payload:bad,format:'json'}),{code:'PORTABLE_JSON'});
  }
});

