import test from 'node:test';
import assert from 'node:assert/strict';
import {createDirectorWorldbookLookup} from '../core/director-worldbook.mjs';
import {hash} from '../core/contracts.mjs';
import {selectRunWorldbooks,nativeAuthorRecords} from '../core/author-worldbook.mjs';

const row=(stableId,title,content,extra={})=>({stableId,title,content,keys:[],revision:1,...extra});

test('worldbook search versus read: Han titles, aliases and compact punctuation, with one-call first-page option',()=>{
 const l=createDirectorWorldbookLookup();
 l.add(row('law1','驛站夜間通行章程','必須有完整許可證。',{keys:['夜間路條']}));l.add(row('law2','繳費處','驛站夜間通行章程已補印。'));
 const hits=l.invoke({action:'search',query:'驛站／夜間通行章程'}); // exact punctuation-insensitive title is not a regex
 assert.equal(hits.status,'matches');assert.equal(hits.hits[0].id,'law1');
 assert.equal(hits.hits[0].content,undefined);assert.ok(hits.hits[0].preview);
 const ref=l.invoke({action:'search',query:'夜間路條',readTop:true});
 assert.equal(ref.status,'reference');assert.equal(ref.content,'必須有完整許可證。');assert.equal(ref.contentHash,hash(ref.content));assert.equal(ref.truncated,false);
 const detail=l.invoke({action:'read',ref:'law1'});assert.equal(detail.ref,ref.ref);assert.equal(detail.revision,1);
 assert.equal(l.invoke({action:'read',ref:'law1',offset:8}).status,'invalid_request');
 assert.equal(l.invoke({action:'search',query:'處'}).status,'lookup_limit');
 assert.deepEqual(l.diagnostics(),{schemaVersion:1,enabled:true,eligibleIndexEntries:2,indexPartial:false,calls:5,searches:2,reads:2,references:2,matches:1,notFound:0,invalid:1,limited:1,truncatedPages:0});
});

test('read pages are verbatim, Unicode scalar-aligned, and downstream uses complete validated original',()=>{
 const l=createDirectorWorldbookLookup(), full='文'.repeat(3999)+'😀'+'章'.repeat(7600)+'END';
 l.add(row('wide','古章程',full));
 const page1=l.invoke({action:'read',ref:'wide'});
 assert.equal(page1.nextOffset,3999);assert.equal(page1.truncated,true);assert.ok(page1.content.isWellFormed());assert.equal(page1.totalChars,full.length);
 assert.deepEqual(l.settlementRules([page1.ref,page1.ref]).map(x=>x.content),[full]);
 const restored=createDirectorWorldbookLookup(l.snapshot());restored.add(row('wide','古章程',full));
 const page2=restored.invoke({action:'read',ref:page1.ref,offset:page1.nextOffset});
 const page3=restored.invoke({action:'read',ref:page1.ref,offset:page2.nextOffset});
 assert.equal(page3.nextOffset,null);assert.equal(page1.content+page2.content+page3.content,full);assert.equal(page2.contentHash,hash(full));
 assert.equal(restored.diagnostics().references,3);
});

test('exact authorized references become stale after version or W08 eligibility changes, and unavailable IDs remain absent',()=>{
 const l=createDirectorWorldbookLookup(), old=row('law','城門','舊規則');
 l.add(old);const hit=l.invoke({action:'read',ref:'law'});
 l.resetView('revised');l.add({...old,content:'新規則',revision:2});
 assert.equal(l.invoke({action:'read',ref:hit.ref}).status,'not_found');assert.equal(l.describe(hit.ref).reason,'superseded');assert.deepEqual(l.settlementRules([hit.ref]),[]);
 const current=l.invoke({action:'read',ref:'law'});assert.equal(current.revision,2);
 l.resetView('ineligible');assert.equal(l.invoke({action:'read',ref:current.ref}).status,'not_found');
 assert.equal(l.describe(current.ref,[{stableId:'law',reason:'condition_false'}]).reason,'condition_false');assert.deepEqual(l.settlementRules([current.ref]),[]);
});

test('real selector catalog excludes copied private metadata and allows untriggered public title',()=>{
 const snapshot={cardId:'t',revision:1,worldbook:{entries:[{id:1,name:'古城條約',keys:['沉水許可'],content:'公開合法設定'},
 {id:2,name:'密封知情',keys:['另個詞'],content:'private sentinel',visibility:'private'},
 {id:3,name:'未支援的門檻',keys:['門檻'],content:'guarded sentinel',condition:true}]}};
 const run={snapshot,turns:[],state:{},memories:[]},l=createDirectorWorldbookLookup();
 const selected=selectRunWorldbooks(run,{records:nativeAuthorRecords(snapshot),conditionGroups:[],generation:0},{playerInput:'無關',onLookupEligible:entry=>l.add(entry)});
 assert.equal(selected.entries.length,0);assert.equal(l.diagnostics().eligibleIndexEntries,1);
 for(const q of ['密封知情','未支援的門檻'])assert.equal(l.invoke({action:'search',query:q}).status,'not_found');
 const hit=l.invoke({action:'search',query:'古城條約',readTop:true});
 assert.equal(hit.content,'公開合法設定');assert.equal(hit.id,nativeAuthorRecords(snapshot)[0].id);
});

test('ties remain explicit and a search preview alone is not a tool reference response',()=>{
 const l=createDirectorWorldbookLookup();l.add(row('a','商約','同一字樣'));l.add(row('b','商約','同一字樣'));
 const q=l.invoke({action:'search',query:'商約',readTop:true});assert.equal(q.status,'matches');
 assert.deepEqual(q.hits.map(h=>h.id),['a','b']);assert.ok(q.hits.every(h=>!h.content));
});

test('legacy in-flight query keeps the old short excerpt field without duplicating content',()=>{
  const l=createDirectorWorldbookLookup(),text='Harbor ordinance: '+ 'long '.repeat(200);
  l.add(row('long','Harbor ordinance',text));
  const old=l.invoke({query:'Harbor ordinance',readTop:true});
  assert.equal(old.excerpt,text.slice(0,880));assert.equal(old.content,undefined);
  assert.equal(l.invoke({action:'read',ref:old.ref,offset:old.nextOffset}).content,text.slice(880));
});
