import test from 'node:test';import assert from 'node:assert/strict';
import {routineFixture} from '../fixtures/w29-routine-synthetic.mjs';import {DEFAULT_STORY_TIME} from '../core/story-clock.mjs';import {calendarView} from '../core/world-routine.mjs';import {hash} from '../core/contracts.mjs';
test('P2C day precision shows current-cut public announcements immediately, hides unannounced plans and rejects stale cut/clock',async()=>{
 for(const precision of ['day','period'])for(const unannounced of [false,true]){const definition=structuredClone(DEFAULT_STORY_TIME);if(precision==='period')definition.initial={dayOrdinal:1,precision:'period',periodId:'morning'};const f=await routineFixture({unannounced,snapshot:{storyTimeDefinition:definition}});try{
  await f.pulse(1);const run=await f.read(),before=hash(run),n=f.calls.length,cut=run.worldRoutine.currentCalendarCut;
  const dto=await f.host.worldRoutine.read({runId:run.runId,view:'player',kind:'calendar',day:2},{principal:'test',allowGlobalSettings:true});assert.equal(dto.entries.length,unannounced?0:1);if(!unannounced)assert.equal(dto.entries[0].status,'planned_not_occurred');assert.equal(run.storyClock.precision,precision);assert.equal(dto.clock.position.earliest.dayOrdinal,1);
  // Historical/default Agent views retain their original conservative cutoff.
  assert.equal(calendarView(run,run.storyClock).length,0);
  assert.throws(()=>calendarView(run,run.storyClock,{currentPublicationCut:'0'.repeat(64)}),{code:'CALENDAR_READER_SOURCE_CHANGED'});
  assert.throws(()=>calendarView(run,{...run.storyClock,revision:run.storyClock.revision+1},{currentPublicationCut:cut}),{code:'CALENDAR_READER_SOURCE_CHANGED'});
  assert.equal(hash(await f.read()),before);assert.equal(f.calls.length,n);
 }finally{await f.host.close();}}
});

test('day-precision calendar stays visible after story time advances and hides publications from a rolled-back turn',async()=>{
 const definition={...structuredClone(DEFAULT_STORY_TIME),initial:{dayOrdinal:1,precision:'day'}};
 const f=await routineFixture({snapshot:{storyTimeDefinition:definition},policy:{forum:false},onCall(a){
  if(a.stage!=='calendar_plan')return;
  const {dayStart,dayEnd,unplannedDays}=a.input.window;
  const dayOrdinal=unplannedDays.find(d=>d>a.input.clock.position.latest.dayOrdinal);
  const events=dayOrdinal===undefined?[]:[{key:'afternoon-maintenance',label:'Synthetic afternoon maintenance',scope:'public_world',start:{dayOrdinal,minuteOfDay:840},end:{dayOrdinal,minuteOfDay:960},announcement:'public',requiredForScene:false}];
  return{text:JSON.stringify({schemaVersion:1,kind:a.stage,dayStart,dayEnd,events})};
 }});
 try{
  await f.pulse(1);
  const read=day=>f.host.worldRoutine.read({runId:f.run.runId,view:'player',kind:'calendar',day},{principal:'test',allowGlobalSettings:true});
  const original=(await read(2)).entries[0];
  assert(original);
  await f.turn({kind:'advance_by',amount:{minutes:15},sourceRefs:['input']},'advance-uncertain-clock');
  const advanced=await f.read();
  assert.equal(advanced.storyClock.precision,'range');
  assert.notDeepEqual(advanced.storyClock,advanced.worldRoutine.publications[0].announcedAt);
  assert.deepEqual((await read(2)).entries,[original]);
  assert.equal(calendarView(advanced).length,0);
  await f.turn({kind:'advance_to',target:{dayOrdinal:2,minuteOfDay:60},sourceRefs:['input']},'advance-into-next-day');
  await f.pulse(1);
  const later=await f.read();
  const publishedLater=later.worldRoutine.publications[1];
  assert(publishedLater?.events.length);
  const laterDay=publishedLater.events[0].start.dayOrdinal;
  assert((await read(laterDay)).entries.some(e=>e.sourceRef.publicationId===publishedLater.id));
  await f.engine.rollback({runId:f.run.runId,expectedVersion:later.version,expectedHead:later.head,operationId:'undo-second-turn'});
  const restored=await f.read();
  assert.equal(restored.head,advanced.head);
  assert.equal(restored.worldRoutine.publications[1].status,'retired');
  assert.deepEqual((await read(2)).entries,[original]);
  assert(!(await read(2)).days.some(d=>d.day===laterDay));
 }finally{await f.host.close();}
});
