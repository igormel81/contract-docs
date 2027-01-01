import { protocolDocument } from './docx.mjs';
import { sourceRecord } from './sources.mjs';
import { HttpError } from './security.mjs';
import { example } from '../public/example.js';

const sample=protocolDocument({...example,sample:true,rows:[{
  sources:example.clauses.map(([name,location,quote])=>({name,location,quote})),proposal:example.proposal
}]});

export function sendProtocol(res,bytes=sample) {
  res.writeHead(200,{
    'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Content-Disposition':`attachment; filename="${bytes===sample?'example-':''}protocol.docx"`,
    'Content-Length':bytes.length
  });
  res.end(bytes);
}

// Only the server's copy is authoritative. Recheck the previewed wording as
// well as the decision in case another tab changed it before the download.
export function makeProtocol({status,review,documents,items,wording,meta}) {
  if(status!=='complete'||!review)throw new HttpError(409,'Дождитесь завершения ревью.');
  if(!Array.isArray(items)||!items.length||items.length>review.findings.length)
    throw new HttpError(400,'Выберите правки для протокола.');
  const selected=new Map();
  for(const item of items) {
    if(!item?.id||typeof item.id!=='string'||typeof item.text!=='string'||selected.has(item.id))
      throw new HttpError(400,'Проверьте список правок.');
    selected.set(item.id,item.text);
  }
  const rows=[];
  let length=0;
  for(const finding of review.findings) {
    if(!selected.has(finding.id))continue;
    const proposal=wording(finding);
    if(!proposal?.trim()||proposal!==selected.get(finding.id))
      throw new HttpError(409,'Формулировка или решение изменились. Обновите страницу и проверьте выбор.');
    const sources=(finding.sources?.length?finding.sources:[null]).map(s=>{
      const record=s&&sourceRecord(s,documents);
      return record?{name:record.fileName,location:record.location,quote:record.quote}:
        {name:'Требует проверки',location:'Пункт не подтверждён',quote:'Условие не найдено или цитата не подтверждена. Сверьте с оригиналом.'};
    });
    length+=proposal.length+sources.reduce((n,s)=>n+s.name.length+s.location.length+s.quote.length,0);
    if(length>500000)throw new HttpError(413,'Выберите меньше правок и выгрузите протокол по частям.');
    rows.push({sources,proposal});
  }
  if(rows.length!==selected.size)throw new HttpError(400,'Замечание не найдено в итогах ревью.');
  return protocolDocument({...meta,rows});
}
