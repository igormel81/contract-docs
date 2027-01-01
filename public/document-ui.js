// Один словарь на все экраны. Раньше критичность называлась «Высокий» на бейдже,
// «Высокая» в форме, «Высокий риск» в разовой проверке и «высокая» в тексте письма.
export const severityLabels = { high:'Высокая', medium:'Средняя', low:'Низкая' };
export const coverageLabels = { checked:'Проверено', needs_data:'Нужны данные', not_applicable:'Не применимо' };
export const stageLabels = { queued:'В очереди', qualification:'Определение типа договора', contract_risks:'Договорные риски', legal_modules:'Нормативная проверка', primary:'Первичный анализ', review:'Независимое ревью', complete:'Ревью завершено', error:'Ошибка этапа', interrupted:'Прервано', cancelled:'Отменено' };
export const legalStatusLabels = {reference_only:'Редакция требует проверки',verified:'Редакция подтверждена',stale:'Срок проверки истёк',unavailable:'Корпус недоступен'};
export function legalReferences(items=[],esc) {
  if(!items.length)return '';
  return `<section class="legal-references"><h3>Нормативные основания</h3>${items.map(s=>{
    let url='';try{const parsed=new URL(s.sourceUrl);if(parsed.protocol==='https:'&&['government.ru','pravo.gov.ru','publication.pravo.gov.ru'].includes(parsed.hostname))url=parsed.href;}catch{ /* A label stays readable even when no trusted link is available. */ }
    const title=[s.title,s.article,s.paragraph].filter(Boolean).join(' · ');
    return `<div class="legal-reference">${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`:`<strong>${esc(title)}</strong>`}<small>${esc(legalStatusLabels[s.verificationStatus]||'Редакция требует проверки')}${s.edition?' · '+esc(s.edition):''}</small>${s.quote?`<blockquote>${esc(s.quote)}</blockquote>`:''}</div>`;
  }).join('')}</section>`;
}
export function legalSnapshotLabel(snapshot){
  if(!snapshot)return 'Нормативная база не была прикреплена к этому анализу';
  if(snapshot.status==='unavailable')return 'Нормативная база недоступна для этого анализа';
  return snapshot.status==='verified'?'Нормативные основания · редакция подтверждена':snapshot.status==='stale'?'Нормативные основания · срок проверки истёк':'Справочные нормы · актуальность не подтверждена';
}
// Exact token comparison: retain every character, including whitespace and numbering.
// Bound the quadratic table for large clauses; full text remains available in fallback.
export function wordDiff(before,after,esc){
  const a=String(before??'').match(/\s+|\S+/gu)||[],b=String(after??'').match(/\s+|\S+/gu)||[];
  if(a.length*b.length>400000)return {before:esc(before),after:esc(after),highlighted:false};
  const width=b.length+1,table=new Uint16Array((a.length+1)*width);
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)table[i*width+j]=a[i]===b[j]?table[(i+1)*width+j+1]+1:Math.max(table[(i+1)*width+j],table[i*width+j+1]);
  let i=0,j=0,old='',next='';
  while(i<a.length||j<b.length){
    if(i<a.length&&j<b.length&&a[i]===b[j]){old+=esc(a[i++]);next+=esc(b[j++]);}
    else if(i<a.length&&(j===b.length||table[(i+1)*width+j]>=table[i*width+j+1]))old+='<del>'+esc(a[i++])+'</del>';
    else next+='<ins>'+esc(b[j++])+'</ins>';
  }
  return {before:old,after:next,highlighted:true};
}
export function locationLabel(block) {
  const location=block?.locator;
  const label=location?.status==='uncertain'?'Номер требует проверки':location?.label||'По цитате (номер не восстановлен)';
  const section=location?.section&&location.section!==label?location.section+', ':'';
  const page=block?.page?`, стр. ${block.page}${block.pageEnd&&block.pageEnd!==block.page?'-'+block.pageEnd:''}`:'';
  return section+label+page;
}
// Stable across analysis runs and revisions: finding.id is unique to one run only.
// Used to hide candidates already registered as risks or explicitly dismissed.
export function findingKey(finding) {
  const norm=value=>String(value??'').replace(/\s+/g,' ').trim().toLowerCase();
  return [finding.rule,norm(finding.title).slice(0,120),norm(finding.sources?.find(s=>s.quote)?.quote||'').slice(0,160)].join('|');
}
export function sourceLabel(source,files=[]) {
  const file=files.find(f=>f.id===source.fileId),block=(file?.extraction?.blocks||file?.blocks)?.find(b=>b.id===source.blockId);
  return `${source.fileName||file?.name||'Документ'}: ${source.location||locationLabel(block)}`;
}
export function documentText(file,selected,esc,prefix='source-') {
  return `<div class="document contract-text">${(file.extraction?.blocks||file.blocks||[]).map(block=>{
    const active=selected?.blockId===block.id;
    // Структура документа: вложенность списков, заголовки, таблицы и сплошное
    // выделение абзаца. Текст пункта при этом остаётся тем же, по которому
    // сверяются цитаты, — иначе подсветка перестанет совпадать с источником.
    let body;
    if(block.cells?.length){
      body=`<table class="clause-table"><tbody>${block.cells.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }else{
      let text=esc(block.text);
      if(active&&selected.quote&&block.text.includes(selected.quote))text=text.replace(esc(selected.quote),'<mark>'+esc(selected.quote)+'</mark>');
      body=block.bold?`<strong>${text}</strong>`:text;
    }
    const kind=block.locator?.kind;
    return `<section class="source-block ${active?'highlight':''} ${kind==='section'?'clause-heading':''} ${kind==='table'?'clause-table-block':''}" style="--indent:${Number(block.level)||0}" id="${prefix+esc(block.id)}">${active?`<small>${esc(locationLabel(block))}</small>`:''}${body}</section>`;
  }).join('')}</div>`;
}
export function compactPassport(result,esc,sources) {
  const statuses={extracted:'Из документа',missing:'Не найдено',uncertain:'Уточнить'};
  const titles={subject:'Предмет',result:'Результат',term:'Сроки',price:'Цена',payment:'Оплата',location:'Места работ',acceptance:'Приёмка',dependencies:'Зависимости',special:'Особые условия'};
  return `<dl class="passport-compact">${result.passport.map(field=>`<div class="passport-row"><dt>${esc(titles[field.key]||field.title)}</dt><dd><p>${esc(field.value)}</p>${field.value.trim()===statuses[field.status]&&!field.sources.length?'':`<div class="passport-evidence"><small>${esc(statuses[field.status])}</small>${sources(field.sources)}</div>`}</dd></div>`).join('')}</dl>`;
}
// Кто с кем сравнивается, решает номер пункта, а при его отсутствии — сам текст.
// Это детерминированная разметка изменений, а не смысловой diff и не вывод об их отсутствии.
export function revisionClauses(revision, files) {
  // Номер входит в текст пункта, поэтому при сравнении текстов его отбрасываем:
  // иначе перенумерованный пункт выглядит как удалённый и заново добавленный.
  const norm=text=>String(text||'').replace(/^\s*(?:[0-9]{1,3}[.)]\s*|[0-9]{1,3}(?:\.[0-9]{1,3})+[.)]?\s+|[IVXLCDM]+[.)]\s*|[а-яa-z][)]\s*)+/i,'').replace(/\s+/g,' ').trim().toLowerCase();
  return (revision?.file_ids||[]).flatMap(id=>{
    const file=files.find(f=>f.id===id);
    return (file?.extraction?.blocks||[]).map(block=>({file:file.name,fileId:id,block,
      number:block.locator?.number||null,text:block.text,key:norm(block.text)}));
  });
}
export function clauseDiff(older, newer, files) {
  const before=revisionClauses(older,files), after=revisionClauses(newer,files);
  const byNumber=new Map();
  for(const item of before) if(item.number){const list=byNumber.get(item.file+'|'+item.number)||[];list.push(item);byNumber.set(item.file+'|'+item.number,list);}
  const byText=new Map();
  for(const item of before){const list=byText.get(item.key)||[];list.push(item);byText.set(item.key,list);}
  const used=new Set(), rows=[];
  for(const item of after){
    const sameNumber=(byNumber.get(item.file+'|'+item.number)||[]).find(x=>!used.has(x));
    if(sameNumber){used.add(sameNumber);rows.push({state:sameNumber.key===item.key?'same':'changed',item,was:sameNumber});continue;}
    const sameText=(byText.get(item.key)||[]).find(x=>!used.has(x));
    if(sameText){used.add(sameText);rows.push({state:sameText.number===item.number?'same':'moved',item,was:sameText});continue;}
    rows.push({state:'new',item,was:null});
  }
  for(const item of before) if(!used.has(item)) rows.push({state:'gone',item:null,was:item});
  return rows;
}
export function qualificationView(progress, esc, reviewed) {
  const items = reviewed?.qualifications ?? progress?.result?.qualifications ?? progress?.results?.qualifications ?? [];
  if (!items.length) return '';
  const names = { works:'Подряд', services:'Услуги', software_creation:'Создание ПО', exclusive_right_assignment:'Передача исключительного права', license:'Лицензия', mixed:'Смешанный договор', equipment_supply:'Поставка оборудования', procurement_44fz:'Закупка по 44-ФЗ', procurement_223fz:'Закупка по 223-ФЗ' };
  return `<details class="flow qualification"><summary>Обязательства · ${items.map(item=>esc(names[item.type] || item.type)).join(', ')}</summary>${reviewed?.qualifications?'':'<p class="muted">Предварительная квалификация. Требуется ревью.</p>'}${items.map(item=>`<div><p><strong>${esc(names[item.type] || item.type)}</strong>${item.note ? ': '+esc(item.note) : ''}</p>${(item.sources || []).map(source=>`<blockquote>${esc(source.quote)}</blockquote>`).join('')}</div>`).join('')}</details>`;
}

export function reviewLabel(decision, reviewed) {
  if (!reviewed) return 'Без ревью';
  switch(decision){
    case 'confirmed': return 'Подтверждено';
    case 'corrected': return 'Исправлено';
    case 'added': return 'Добавлено ревьюером';
    default: return 'Без ревью';
  }
}

export function analysisProgress(run, esc) {
  const phases = run.progress?.progress;
  const steps = phases?.length ? phases : ['primary','review'].map(phase=>({
    phase, status:run.status===phase?'running':phase==='primary'&&run.primary_result?'completed':'pending'
  }));
  const early = !run.primary_result && !run.review_result && run.progress?.result?.findings;
  const labels = {completed:'готово',running:'в работе',failed:'ошибка',pending:'ожидается'};
  return `<div class="step-line">${steps.map(({phase,status})=>
    `<div class="step ${status==='completed'?'done':status==='running'?'running':''}">${esc(stageLabels[phase]||phase)}<small>${esc(labels[status]||'ожидается')}</small></div>`
  ).join('')}</div>${early?.length?`<section class="warning"><strong>Без ревью · предварительные замечания</strong><ul>${early.map(f=>`<li>${esc(f.title)}</li>`).join('')}</ul></section>`:''}`;
}

export function legalWarning(catalog, now=new Date()) {
  if (!catalog || catalog.status==='unavailable') return 'Нормативная база недоступна. Правовые вопросы передайте юристу.';
  const due=Date.parse(catalog.reviewDueAt);
  const expiry=Date.parse(catalog.packageExpiresAt);
  const remaining=(due-Date.parse(now.toISOString().slice(0,10)))/86400000;
  if (expiry<=now.getTime()) return 'Срок действия пакета истёк. Новые правовые выводы заблокированы.';
  if (catalog.status==='stale' || !Number.isFinite(due) || remaining<0) {
    return 'Срок проверки нормативной базы истёк или не указан. Новые правовые выводы заблокированы. Договорные условия можно проверить отдельно.';
  }
  if (expiry<due && expiry-now.getTime()<=14*86400000) return 'Срок действия пакета истекает '+new Date(expiry).toLocaleDateString('ru-RU',{timeZone:'UTC'})+'. Подготовьте подписанное обновление.';
  return remaining<=14 ? 'До '+catalog.reviewDueAt.split('-').reverse().join('.')+' юристу нужно проверить нормативную базу и подготовить подписанное обновление.' : '';
}

export function filterRisks(risks,owner,due,today=new Date().toLocaleDateString('sv-SE')){
  return risks.filter(risk=>(!owner || risk.owner===owner) && (!due || risk.events.some(event=>
    event.kind==='mitigation' && event.state!=='done' && event.due &&
    (due==='today' ? event.due===today : event.due<today))));
}
