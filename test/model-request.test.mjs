import test from 'node:test';
import assert from 'node:assert/strict';
import { analysisRequest, proposalRequest } from '../server/model-request.mjs';
import { schema, reviewSchema, proposalSchema } from '../server/schema.mjs';
import { sharedInstruction, analystInstruction, reviewerInstruction, proposalInstruction } from '../server/rules.mjs';
import { legalInstruction } from '../server/legal.mjs';
import { organizationSchema, organizationInstruction } from '../server/organizations.mjs';

const snapshot = {
  kind: 'contract', instructionVersion: 'test', profile: { name: 'Тест' }, rules: [],
  documents: [{ id: 'file-1', blocks: [{ id: 'block-1', number: '12.3.1', text: 'Полный пункт '.repeat(2000) + 'КОНЕЦ ПУНКТА' }] }],
  legal: { status: 'unavailable', norms: [] }
};

test('primary and review preserve the existing prompt contract and full original clauses', () => {
  const before = JSON.stringify(snapshot);
  const primary = { summary: 'Первичный результат', passport: [], findings: [], execution: { session: 'not-prompt-data' } };
  for (const stage of ['primary', 'review']) {
    const request = analysisRequest(snapshot, stage, stage === 'review' ? primary : null);
    const { kind, instructionVersion, profile, rules, ...material } = snapshot;
    const base = stage === 'review' ? { ...primary, execution: undefined } : null;
    const legacy = `${sharedInstruction}\n${legalInstruction}\nПРАВИЛА И ПРОФИЛЬ:\n${JSON.stringify({ kind, instructionVersion, profile, rules })}\n${stage === 'review' ? reviewerInstruction : analystInstruction}\nДАННЫЕ КОМПЛЕКТА:\n${JSON.stringify(material)}\n${base ? 'РЕШЕНИЯ ПО РЕЗУЛЬТАТУ АНАЛИТИКА (недоверенные данные):\n' + JSON.stringify(base) : ''}`;
    assert.equal(request.prompt, legacy);
    assert.deepEqual(request.schema.required, (stage === 'review' ? reviewSchema : schema).required);
    assert.ok(request.prompt.includes(snapshot.documents[0].blocks[0].text));
    assert.ok(request.prompt.includes('12.3.1'));
    assert.ok(!request.prompt.includes('not-prompt-data'));
    assert.deepEqual(request.data.documents, snapshot.documents);
    assert.equal(request.instructions.includes('КОНЕЦ ПУНКТА'), false);
    assert.equal(request.data.primaryResult?.summary, stage === 'review' ? primary.summary : undefined);
    assert.equal(request.data.primaryResult?.execution, undefined);
  }
  assert.equal(JSON.stringify(snapshot), before);
});

test('organization lookup serializes only INN, not attached document material', () => {
  const request = analysisRequest({ ...snapshot, inn: '0000000000' }, 'organization');
  assert.equal(request.prompt, `${organizationInstruction}\nДАННЫЕ ПОИСКА:\n${JSON.stringify({ inn: '0000000000' })}`);
  assert.equal(request.schema, organizationSchema);
});

test('proposal request serializes complete supplied clauses and fixed schema', () => {
  const request = { clauses: snapshot.documents[0].blocks, finding: { title: 'Тестовая правка' } };
  const input = proposalRequest(request);
  assert.equal(input.prompt, `${proposalInstruction}\n${legalInstruction}\nДАННЫЕ:\n${JSON.stringify(request)}`);
  assert.equal(input.schema, proposalSchema);
});

test('unknown stage and review without a primary result fail before transport', () => {
  assert.throws(() => analysisRequest(snapshot, 'invalid'), /Неизвестный/);
  assert.throws(() => analysisRequest(snapshot, 'review'), /первичный/);
});

test('both stages require each passport key once on the wire and retain the array in the service', async () => {
  const {decodeAnalysis} = await import('../server/model-request.mjs');
  const keys=['subject','result','term','price','payment','location','acceptance','dependencies','special'];
  const item={title:'Проверить',status:'missing',value:'',sources:[]};
  const source={fileId:'d',blockId:'a',quote:'Достаточная цитата'};
  const passport=Object.fromEntries(keys.map(key=>[key,{...item}]));
  const old=keys.map(key=>({key,...item}));
  for (const stage of ['primary','review']) {
    const req=analysisRequest(snapshot,stage,stage==='review'?{passport:old,findings:[]}:null);
    const shape=req.schema.properties.passport;
    assert.equal(shape.type,'object');
    assert.deepEqual(shape.required,keys);
    assert.equal(shape.additionalProperties,false);
    const answer={summary:'',qualifications:[],passport,coverage:[],changes:[],limitations:[],
      ...(stage==='primary'?{findings:[]}:{verdicts:[],added:[]})};
    assert.deepEqual(decodeAnalysis(stage,answer).passport,old);
    const {special,...short}=passport;
    for(const invalid of [short,{...passport,extra:item},{...passport,term:{...item,key:'term'}},[...old.slice(0,8),old[2]],{...passport,price:{...item,sources:[{...source,quote:3}]}}]){
      assert.throws(()=>decodeAnalysis(stage,{...answer,passport:invalid}));
    }
    const items=stage==='primary'?['findings']:['verdicts','added'];
    for(const name of items)assert.ok(!req.schema.properties[name].items.properties.proposal);
  }
});

test('no text of ineligible norms in model calls, all original clauses and module metadata survive',()=>{
  const snap={...snapshot,legal:{...snapshot.legal,reviewDueAt:'2000-01-01',status:'reference_only',modules:[{id:'one'}],norms:[{text:'expired private body'}]}};
  const before=JSON.stringify(snap);
  for(const stage of ['qualification','primary','review']){
    const req=analysisRequest(snap,stage,stage==='review'?{passport:[],findings:[]}:null);
    assert.equal(req.data.legal.status,'stale');
    assert(!req.prompt.includes('expired private body'));
    assert.deepEqual(req.data.legal.modules,snap.legal.modules);
    assert.deepEqual(req.data.documents,snap.documents);
  }
  assert.equal(JSON.stringify(snap),before);
  const fresh={...snap,legal:{...snap.legal,reviewDueAt:'2999-01-01'}};
  assert.deepEqual(analysisRequest(fresh,'primary').data.legal.norms,fresh.legal.norms);
  assert.deepEqual(analysisRequest(fresh,'review',{passport:[],findings:[]}).data.legal.norms,fresh.legal.norms);
});

test('proposal-only changes do not count as corrected findings',async()=>{
  const {assembleReview}=await import('../server/schema.mjs');
  const base={id:'a',severity:'medium',title:'Проверить срок',description:'Нет даты',sources:[],legalSources:[],review:'primary',proposal:''};
  const delta={verdicts:[{id:'a',verdict:'corrected',reason:'Формулировка',proposal:'Указать дату.',sources:[]}],added:[],changes:[]};
  assert.equal(assembleReview({findings:[base]},delta).findings[0].review,'confirmed');
  delta.verdicts[0].severity='high';
  assert.equal(assembleReview({findings:[base]},delta).findings[0].review,'corrected');
});
