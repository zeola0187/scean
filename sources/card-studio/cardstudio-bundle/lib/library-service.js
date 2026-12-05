import { decodeDocument } from './document-projection.js';
import { randomUUID } from 'node:crypto';
import { canonical, clone, sha } from './codec.js';
import { DEFAULT_PRESET } from './preset-default.js';
import { createPresetStore, normalizePreset } from './preset-store.js';
import { nativePortableCardBytes, portableRevisionFields } from './portable-script-studio.js';
import { decodePortableScript, PORTABLE_SCRIPT_LIMITS } from './portable-script-codec.mjs';
import { AuthoringCardService } from './authoring-service.js';
import { LibraryImages } from './library-image.js';
import { LibraryIndex } from './library-index.js';
import { errorResult,contained,atomicReplace } from './card-service.js';
import { assertScopeOperation } from './authoring-scope.js';
import { fail } from './codec.js';
import * as fs from 'node:fs/promises';
import path from 'node:path';
export class LibraryCardService extends AuthoringCardService {
  constructor(root,options){super(root,options);this.library=new LibraryIndex(root);this.libraryImages=new LibraryImages(this.library);this.libraryController=new AbortController();this.libraryRevision=0;this.retiredLibraries=new Set();}
  async init(){
    try{if((await fs.lstat(path.join(this.root,'.cardstudio-scean'))).isSymbolicLink())fail('LIBRARY_PATH','Workspace metadata must not be redirected.');}catch(error){if(error.code!=='ENOENT')throw error;}
    await super.init();
    try{
      let settings;try{settings=JSON.parse(await fs.readFile(await contained(this.root,'.cardstudio-scean/library-settings.json',{existing:true}),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
      if(settings){if(settings.schema_version!==1||settings.path!==null&&(typeof settings.path!=='string'||!path.isAbsolute(settings.path)))fail('LIBRARY_PATH','Invalid saved Library path.');this.library=new LibraryIndex(this.root,{sourcePath:settings.path});this.libraryImages=new LibraryImages(this.library);}
      await this.library.init();
    }catch(error){this.libraryError=error;}
  }
  librarySettings(){return {path:this.library.sourceRoot??this.library.sourcePath??path.join(this.root,'library'),custom:!!this.library.sourcePath,revision:this.libraryRevision,...this.libraryError?{error:errorResult(this.libraryError).error}:{}};}
  async setLibraryRoot(request,signal,assertCurrent=()=>{},{allowedRoots}={}){
    return this.serial('#workspace-operations',async()=>{
      assertCurrent();signal?.throwIfAborted();if(this.closing)fail('CLOSING','Workspace is closing.');
      if(!request||Object.keys(request).some(k=>!['path','expected_revision'].includes(k))||request.expected_revision!==this.libraryRevision)fail('LIBRARY_CHANGED','Library changed; reload the current folder setting.');
      if(request.path!==null&&(typeof request.path!=='string'||!path.isAbsolute(request.path)||request.path.includes('\0')))fail('LIBRARY_PATH','Choose an absolute local Library directory.');
      const next=new LibraryIndex(this.root,{sourcePath:request.path});
      try{
        // Check before any cache creation: a source may not contain our writes.
        const metadata=await fs.realpath(path.join(this.root,'.cardstudio-scean')),sourceRoot=request.path===null?path.join(await fs.realpath(this.root),'library'):await fs.realpath(request.path),relative=path.relative(sourceRoot,metadata);
        if(allowedRoots&&!allowedRoots.some(root=>{const r=path.relative(root,sourceRoot);return r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);}))fail('LIBRARY_CAPABILITY','Library folder leaves the current remote capability.');
        if(!relative||relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative))fail('LIBRARY_PATH','Library source cannot contain Card Studio metadata.');
        await next.init();await next.boundary();if(next.sourceRoot!==sourceRoot)fail('LIBRARY_CAPABILITY','Library folder changed while selecting.');assertCurrent();signal?.throwIfAborted();
        await atomicReplace(await contained(this.root,'.cardstudio-scean/library-settings.json'),Buffer.from(JSON.stringify({schema_version:1,path:request.path===null?null:next.sourceRoot})),signal);
      }catch(error){await next.close();throw error;}
      this.libraryController.abort(new DOMException('Library root changed','AbortError'));
      const old=this.library,images=this.libraryImages;const retired=Promise.allSettled([images.close(),old.close()]);this.retiredLibraries.add(retired);retired.finally(()=>this.retiredLibraries.delete(retired));
      this.library=next;this.libraryImages=new LibraryImages(next);this.libraryController=new AbortController();this.libraryRevision++;this.libraryError=null;
      return this.librarySettings();
    });
  }
  async read(id){
    const saved=await super.read(id),{record}=await this.load(id,saved.revision);
    if(!record.portableBaseline)return saved;
    if(sha(Buffer.from(canonical(record.portableBaseline)))!==record.portableBaselineHash)fail('VERIFY','Portable script baseline does not match its stored hash.');
    const original=(await this.load(id,0)).decoded.card.data.extensions?.scean??{};
    const now=saved.card.data.extensions?.scean??{};
    const portableBaseline=clone(record.portableBaseline);
    for(const key of Object.keys(portableBaseline.effective))if(canonical(original[key]??null)!==canonical(now[key]??null))delete portableBaseline.effective[key];
    if(canonical(original.characters??null)!==canonical(now.characters??null))delete portableBaseline.characters;
    return {...saved,portableBaseline};
  }
  async coverForPortable(documentId,revision){
    const {decoded}=await this.load(documentId,revision);
    if(decoded.kind!=='png')return null;
    const pixels=new Set(['IHDR','PLTE','tRNS','IDAT','IEND']);
    return Buffer.concat([decoded.original.subarray(0,8),...decoded.chunks.filter(x=>pixels.has(x.type)).map(x=>x.raw)]);
  }
  async importPortable({payload,coverPng,archiveBytes,filename,sessionId,mode,signal,check,validate}){
    if(typeof validate!=='function'||typeof check!=='function')fail('PORTABLE_AUTHORITY','A current Card Studio page authorization is required.');
    await check();await this.lifecycle.assertReady(sessionId);
    return this.serial('#workspace-operations',async()=>{
      await check();
      const decoded=decodePortableScript(archiveBytes);
      if(payload&&canonical(payload)!==canonical(decoded.payload))fail('PORTABLE_HASH','Portable import payload no longer matches uploaded file.');
      const validated=await validate(decoded.payload);
      if(canonical(validated)!==canonical(decoded.payload))fail('PORTABLE_HASH','Portable validation must not change authored content.');
      await check();
      return mode==='collect'?this.collectPortable(archiveBytes,decoded,signal,check):mode==='edit'?this.makePortableCopy(decoded,{filename,sessionId,signal,check}):fail('PORTABLE_ACTION','Choose collect or edit.');
    });
  }
  async portableShelf(create=false){
    let result;
    for(const rel of ['library','library/portable-scripts']){
      result=await contained(this.root,rel);
      if(create)await fs.mkdir(result).catch(e=>{if(e.code!=='EEXIST')throw e;});
      const stat=await fs.lstat(result);
      if(!stat.isDirectory()||stat.isSymbolicLink())fail('PORTABLE_LIBRARY_PATH','Portable Library must remain an ordinary workspace directory.');
    }
    return result;
  }
  async readPortableAsset(assetId,{signal}={}){
    signal?.throwIfAborted();
    if(typeof assetId!=='string'||!/^[a-f0-9]{64}\.(png|json)$/.test(assetId))fail('PORTABLE_ID','Invalid portable script Library identifier.');
    const source=path.join(await this.portableShelf(),assetId),initial=await fs.lstat(source);
    if(!initial.isFile()||initial.isSymbolicLink()||initial.size<1||initial.size>PORTABLE_SCRIPT_LIMITS.fileBytes)fail('PORTABLE_LIBRARY_PATH','Portable Library file must be an ordinary bounded file.');
    const file=await fs.open(source,'r');
    try{
      const actual=await file.stat();
      if(initial.ino!==actual.ino||initial.dev!==actual.dev||initial.size!==actual.size)fail('PORTABLE_LIBRARY_CHANGED','Portable Library file changed while opening.');
      const bytes=Buffer.alloc(actual.size);let offset=0;
      while(offset<bytes.length){
        signal?.throwIfAborted();
        const chunk=await file.read(bytes,offset,bytes.length-offset,offset);
        if(!chunk.bytesRead)fail('PORTABLE_LIBRARY_CHANGED','Portable Library file changed while reading.');
        offset+=chunk.bytesRead;
      }
      if(sha(bytes)!==assetId.split('.')[0])fail('PORTABLE_HASH','Stored portable Library asset failed verification.');
      return bytes;
    }finally{await file.close();}
  }
  async listPortableAssets({signal}={}){
    let folder;
    try{folder=await this.portableShelf();}catch(e){if(e.code==='ENOENT')return [];throw e;}
    const entries=await fs.readdir(folder),assets=[];
    for(const assetId of entries.filter(e=>/^[a-f0-9]{64}\.(png|json)$/.test(e)).slice(0,200)){
      signal?.throwIfAborted();
      try{
        const bytes=await this.readPortableAsset(assetId,{signal}),{payload,hash}=decodePortableScript(bytes);
        assets.push({id:assetId,assetId,asset_id:assetId,title:payload.snapshot.card.data.name,name:payload.snapshot.card.data.name,hash,format:assetId.split('.')[1],bytes:bytes.length});
      }catch(error){if(error.name==='AbortError')throw error;assets.push({id:assetId,assetId,asset_id:assetId,title:assetId,error:error.code??'PORTABLE_READ'});}
    }
    return assets;
  }
  async collectPortable(bytes,decoded,signal,check){
    const parent=await this.portableShelf(true),archiveSha256=sha(bytes),extension=bytes[0]===137?'png':'json';
    const assetId=archiveSha256+'.'+extension,relative_path='portable-scripts/'+assetId;
    const destination=path.join(parent,assetId);
    let alreadyPresent=false;
    try{const current=await this.readPortableAsset(assetId,{signal});if(!bytes.equals(current))fail('PORTABLE_LIBRARY_CONFLICT','Existing file conflicts with its verified archive identifier.');alreadyPresent=true;}catch(error){if(error.code!=='ENOENT')throw error;}
    if(!alreadyPresent)await atomicReplace(destination,bytes,signal,async()=>{signal?.throwIfAborted();await check();if(await this.portableShelf()!==parent)fail('PORTABLE_LIBRARY_CHANGED','Portable Library changed.');});
    this.library.lastScan=0;
    return {mode:'collect',title:decoded.payload.snapshot.card.data.name,assetId,asset_id:assetId,relative_path,archiveSha256,alreadyPresent};
  }
  async makePortableCopy({payload,coverPng},{filename,sessionId,signal,check,librarySource}){
    const guard=async()=>{signal?.throwIfAborted();await check();this.assertScopeCurrent();if(this.closing)fail('CLOSING','Workspace is closing.');if((await this.bindingStatus(sessionId)).status!=='unbound')fail('SESSION_CARD_MISMATCH','Open a new conversation to edit this imported script.');};
    await guard();
    const snapshot=payload.snapshot,preset=normalizePreset(snapshot.preset);
    if(canonical(preset)!==canonical(snapshot.preset))fail('PORTABLE_PRESET','Preset does not round-trip through the native Preset editor.');
    const presets=createPresetStore({root:this.root,defaultPreset:DEFAULT_PRESET});
    const cardBytes=nativePortableCardBytes(snapshot.card,coverPng);
    decodeDocument(cardBytes,'card');
    const name=typeof filename==='string'?path.basename(filename,path.extname(filename)):'portable-script';
    const wantsStandalone=payload.worldbookKind==='saved_document'||canonical(snapshot.worldbook)!==canonical(snapshot.card.data.character_book??{entries:[]});
    const bookBytes=wantsStandalone?Buffer.from(JSON.stringify(snapshot.worldbook)):null;
    if(bookBytes)decodeDocument(bookBytes,'worldbook');
    const fields=portableRevisionFields(snapshot,null,payload.bookLineage);
    let standalone,result,presetDocumentId;
    try{
      if(bookBytes){
        await guard();
        standalone=await this.importBytes({name:name+'-worldbook.json',type:'worldbook',bytes:bookBytes},signal,async()=>{await guard();return {};});
      }
      result=await this.importBytes({name:name+(coverPng?'.png':'.json'),type:'card',bytes:cardBytes,librarySource},signal,async({id})=>{
        await guard();
        presetDocumentId=id;
        await presets.save({documentId:id,expectedRevision:0,operationId:randomUUID(),preset,signal,check:guard});
        if(!standalone)return fields;
        const portableBaseline={...fields.portableBaseline,worldbookDocumentId:standalone.id};
        return {...fields,portableBaseline,portableBaselineHash:sha(Buffer.from(canonical(portableBaseline)))};
      });
      await guard();
      await this.associate(sessionId,result.id,{selected:true,created:true,signal});
      return {...result,mode:'edit',...standalone?{worldbookDocumentId:standalone.id}:{}};
    }catch(error){
      // Retain any durably selected working copy; otherwise clean up only files
      // created for this exact import and still matching its initial revision.
      const binding=await this.bindingStatus(sessionId).catch(()=>null);
      if(binding&&(!result||binding.document_id!==result.id)){
        const cleanup=async relative=>{
          try{await fs.unlink(await contained(this.root,relative,{existing:true}));}catch(e){if(e.code!=='ENOENT')throw e;}
        };
        for(const draft of [result,standalone].filter(Boolean)){
          const {record}=await this.load(draft.id,0).catch(()=>({}));
          if(!record||record.sha256!==draft.sha256)continue;
          const dir='.cardstudio-scean/documents/'+draft.id;
          await cleanup(dir+'/current.json');
          await cleanup(dir+'/0.json');
          await contained(this.root,dir,{existing:true}).then(x=>fs.rmdir(x)).catch(()=>{});
          await cleanup(record.source);
        }
        if(presetDocumentId){
          const dir='.cardstudio-scean/presets/'+sha(Buffer.from(presetDocumentId));
          await cleanup(dir+'/current.json');
          await contained(this.root,dir+'/tickets',{existing:true}).then(x=>fs.rmdir(x)).catch(()=>{});
          await contained(this.root,dir,{existing:true}).then(x=>fs.rmdir(x)).catch(()=>{});
        }
      }
      throw error;
    }
  }
  async operation(action,args,signal,context={}){
    if(!this.bindingContext.getStore())return this.withBindingOperation(action,args,context,()=>this.operation(action,args,signal,context));
    if(!['library','library_copy','library_folder','library_image'].includes(action))return super.operation(action,args,signal,context);
    try{
      assertScopeOperation(this.scopePolicy(),action,args);signal?.throwIfAborted();if(this.closing)fail('CLOSING','Workspace is closing.');
      if(typeof context.sessionId!=='string'||!context.sessionId.trim())fail('SESSION','A trusted DSH Session is required.');
      await this.lifecycle.assertReady(context.sessionId);
      const library=this.library,images=this.libraryImages;signal=AbortSignal.any([this.libraryController.signal,...signal?[signal]:[]]);
      const current=()=>{signal.throwIfAborted();if(library!==this.library)fail('LIBRARY_CHANGED','Library root changed.');};
      if(action==='library_folder'){if(!args||Object.keys(args).some(k=>k!=='status')||args.status!==undefined&&args.status!==true)fail('LIBRARY_ARGUMENT','Library folder accepts no paths.');if(args?.status===true)return {ok:true,value:this.librarySettings()};if(this.libraryError)throw this.libraryError;const folder=await fs.realpath(await library.boundary());current();return {ok:true,value:{...this.librarySettings(),path:folder,relative_path:'library',scope:'workspace'}};}
      if(this.libraryError)throw this.libraryError;
      if(action==='library_image'||action==='library'){const value=await (action==='library_image'?images.read(args,signal):library.operation(args,signal));current();return {ok:true,value:{...value,library_settings:this.librarySettings()}};}
      if(!args||Object.keys(args).some(k=>!['item_id','source_sha256'].includes(k)))fail('LIBRARY_ARGUMENT','Copy accepts only an observed ID and hash.');
      return await this.serial('#workspace-operations',async()=>{
        assertScopeOperation(this.scopePolicy(),action,args);await this.lifecycle.assertReady(context.sessionId);await this.associations();
        current();const source=await library.verified(args,signal);current();
        if(source.portable)fail('PORTABLE_SCRIPT_COPY','Use Import Script or the Portable Scripts section to copy this complete script.');
        const value=await this.importBytes({bytes:source.bytes,name:source.row.relative_path.split('/').at(-1),type:'card',librarySource:{item_id:source.row.item_id,source_sha256:source.source_sha256,relative_path:'library/'+source.row.relative_path,source_name:source.row.name}},signal);
        await this.associate(context.sessionId,value.id,{selected:true,created:true,signal});
        return {ok:true,value:{...value,library_source:{item_id:args.item_id,source_sha256:args.source_sha256},synchronization:'Independent working copy. No automatic synchronization with library source.'}};
      });
    }catch(error){return errorResult(error);}
  }
  async close(){this.libraryController.abort();await Promise.allSettled(this.retiredLibraries);await this.libraryImages.close();await this.library.close();await super.close();}
}
