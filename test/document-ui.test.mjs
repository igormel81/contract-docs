import test from 'node:test';
import assert from 'node:assert/strict';
import {wordDiff,legalReferences,legalSnapshotLabel} from '../public/document-ui.js';
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
test('clause comparison preserves long text and marks additions and removals safely',()=>{
  const prefix='6.2. '+('Обязанности сторон согласованы. '.repeat(20));
  const before=prefix+'Оплата 10 дней. <script>нет</script>',after=prefix+'Оплата 30 дней. <script>нет</script>';
  const diff=wordDiff(before,after,esc);
  assert.equal(diff.highlighted,true);assert.match(diff.before,/<del>10<\/del>/);assert.match(diff.after,/<ins>30<\/ins>/);
  assert.equal(diff.before.replace(/<\/?del>/g,''),esc(before));assert.equal(diff.after.replace(/<\/?ins>/g,''),esc(after));
  assert.ok(!diff.before.includes('<script>'));
  const huge=('пункт '.repeat(1000))+'Последнее условие';
  const fallback=wordDiff(huge,huge+' изменено',esc);
  assert.equal(fallback.highlighted,false);assert.equal(fallback.before,huge);assert.equal(fallback.after,huge+' изменено');
});
test('normative references retain status and only link to official HTTPS sources',()=>{
  const cards=[{title:'ГК РФ',article:'702',sourceUrl:'https://pravo.gov.ru/proxy/ips/?docbody',quote:'<обязанность>',verificationStatus:'reference_only'},{title:'Подмена',sourceUrl:'javascript:alert(1)'},{title:'Подмена домена',sourceUrl:'https://pravo.gov.ru.example.org/'}];
  const html=legalReferences(cards,esc);
  assert.equal((html.match(/<a /g)||[]).length,1);assert.match(html,/Редакция требует проверки/);assert.match(html,/&lt;обязанность&gt;/);
  assert.ok(!html.includes('javascript:'));assert.match(legalSnapshotLabel(null),/не была прикреплена/);
  assert.match(legalSnapshotLabel({status:'reference_only'}),/не подтверждена/);
});

import * as ui from '../public/document-ui.js';
test('public progress shows qualifications and preserves escaped quotes',()=>{
  const result={qualifications:[{type:'works',sources:[{quote:'<пункт>'}]}]};
  assert.match(ui.qualificationView({result},esc),/Подряд.*&lt;пункт&gt;/);
  assert.match(ui.qualificationView({results:result},esc),/Подряд/);
});
test('review labels require a reviewed result and a known decision',()=>{
  assert.equal(ui.reviewLabel('confirmed',null),'Без ревью');
  assert.equal(ui.reviewLabel('unknown',{}),'Без ревью');
  assert.equal(ui.reviewLabel('confirmed',{}),'Подтверждено');
});
test('phase display uses public progress and keeps early findings read-only',()=>{
  const html=ui.analysisProgress({status:'contract_risks',progress:{progress:[{phase:'qualification',status:'completed'},{phase:'contract_risks',status:'running'}],result:{findings:[{title:'<оплата>'}]}}},esc);
  assert.match(html,/готово.*Договорные риски.*в работе/s);
  assert.match(html,/Без ревью.*&lt;оплата&gt;/s);
  assert.doesNotMatch(html,/<button/);
  assert.match(ui.analysisProgress({status:'primary'},esc),/Первичный анализ/);
});

test('legal warning starts fourteen UTC days before review and never upgrades stale data',()=>{
  const catalog={status:'reference_only',reviewDueAt:'2027-01-15'};
  assert.equal(ui.legalWarning(catalog,new Date('2026-12-31T23:59:59Z')),'');
  assert.match(ui.legalWarning(catalog,new Date('2027-01-01')),/15.01.2027/);
  assert.match(ui.legalWarning(catalog,new Date('2027-01-16')),/заблокированы/);
  assert.match(ui.legalWarning({...catalog,status:'stale'},new Date('2026-12-01')),/заблокированы/);
  assert.match(ui.legalWarning({status:'unavailable'}),/недоступна/);
});
test('risk filters combine owner and overdue open mitigations only',()=>{
  const risks=[{owner:'Иван',events:[{kind:'mitigation',state:'open',due:'2026-10-01'}]},
    {owner:'Иван',events:[{kind:'mitigation',state:'done',due:'2026-10-01'}]},
    {owner:'Олег',events:[{kind:'mitigation',state:'open',due:'2026-10-01'}]}];
  assert.deepEqual(ui.filterRisks(risks,'Иван','overdue','2026-10-02'),[risks[0]]);
  assert.equal(ui.filterRisks(risks,'','today','2026-10-01').length,2);
});
