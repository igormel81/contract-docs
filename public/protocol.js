export function protocolButton(run,btn) {
  return run?.status==='complete'&&run.review_result?.findings.length
    ?btn('Протокол разногласий · DOCX','protocol',run.temporary?'quick':'stored','compact-action'):'';
}

export function openProtocol({run,contract,drafts,esc,expired}) {
  const quick=run.temporary;
  const rows=[];
  let unsaved=false;
  for(const finding of run.review_result.findings){
    if(!quick&&drafts.has(run.id+':'+finding.id)){unsaved=true;continue;}
    const text=quick?(run.proposals.find(p=>p.finding_id===finding.id)?.proposal||finding.proposal)
      :contract.recommendations.find(r=>r.analysis_id===run.id&&r.finding_id===finding.id&&r.status==='planned')?.text;
    if(text?.trim())rows.push({finding,text});
  }
  const dialog=document.createElement('dialog');
  dialog.className='protocol-dialog';
  dialog.setAttribute('aria-labelledby','protocol-title');
  dialog.innerHTML=`<form class="flow">
    <div class="row between"><h2 id="protocol-title">Протокол разногласий</h2><button type="button">Закрыть</button></div>
    <p>${quick?'Выберите нужные формулировки. Чтобы добавить новую, нажмите «Предложить формулировку» у замечания.':'Откройте замечание, проверьте формулировку и сохраните решение «В плане правок». Затем выберите нужные пункты здесь.'}</p>
    ${unsaved?'<p class="error">Замечания с несохранёнными изменениями исключены. Сначала сохраните решение.</p>':''}
    ${rows.length?`<p class="muted">В Word попадут названия сторон, имена файлов, цитаты и выбранные формулировки. Перед отправкой проверьте документ.</p>
      ${rows.map(({finding,text},i)=>`<label class="protocol-choice"><input type="checkbox" value="${i}"><span><strong>${esc(finding.title)}</strong><small>${esc(finding.sources?.map(s=>[s.fileName,s.location].filter(Boolean).join(' · ')).filter(Boolean).join(' / ')||'Сверьте с оригиналом')}</small>${esc(text)}</span></label>`).join('')}`:'<strong>Пока нет правок для выгрузки.</strong>'}
    <p class="error" role="alert"></p>
    <button class="primary" type="submit" disabled>Скачать DOCX</button>
  </form>`;
  const form=dialog.querySelector('form'),submit=form.querySelector('[type=submit]');
  const choices=()=>[...form.querySelectorAll('input:checked')].map(el=>rows[Number(el.value)]);
  const controller=new AbortController();
  form.querySelector('[type=button]').onclick=()=>dialog.close();
  dialog.onclose=()=>{controller.abort();dialog.remove();};
  form.onchange=()=>{
    submit.disabled=!choices().length;
    submit.textContent='Скачать DOCX · '+choices().length;
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const items=choices().map(({finding,text})=>({id:finding.id,text}));
    if(!items.length||submit.disabled)return;
    submit.disabled=true;
    for(const input of form.querySelectorAll('input'))input.disabled=true;
    try{
      const response=await fetch(`/docs/api/${quick?'quick-checks':'analyses'}/${run.id}/protocol`,{
        method:'POST',headers:{'Content-Type':'application/json','X-Docs-Request':'1'},body:JSON.stringify({items}),signal:controller.signal
      });
      if(response.status===401){dialog.close();expired();return;}
      if(!response.ok)throw new Error((await response.json()).error);
      const blob=await response.blob();
      if(!dialog.open)return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(blob);
      link.download='Протокол разногласий.docx';
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      dialog.close();
    }catch(error){
      form.querySelector('.error').textContent=error.message||'Не удалось скачать протокол.';
      for(const input of form.querySelectorAll('input'))input.disabled=false;
      submit.disabled=false;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
}
