import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/main.mjs';
import {rules} from '../server/rules.mjs';
import {createProgressiveAnalysis} from '../server/progressive-analysis.mjs';

// Decode the real wire request. Only the model's HTTP response is synthetic.
export function cycleAnswer(body, stages) {
  const shape=body?.response_format?.json_schema?.schema || body?.output_config?.format?.schema;
  if (!shape?.properties?.qualifications) return null;
  const data=JSON.parse(body.messages.at(-1).content.split('\n').at(-1));
  const document=data.documents[0], block=document.blocks[0];
  const sources=[{fileId:document.id,blockId:block.id,quote:block.text}];
  const qualifications=[{type:'works',confidence:'high',note:'Работы',legalModules:[],sources}];
  if (!shape.properties.passport) {
    stages.push('qualification');
    return JSON.stringify({qualifications});
  }
  const passport=['subject','result','term','price','payment','location','acceptance','dependencies','special']
    .map(key=>({key,title:key,value:'Не найдено',status:'missing',sources:[]}));
  const coverage=data.rules.filter(r=>r.coverage!==false).map(r=>({rule:r.id,status:'needs_data',note:'Тест'}));
  const common={summary:'Тест',qualifications,passport,coverage,changes:[],limitations:[]};
  if (shape.properties.verdicts) {
    stages.push('review');
    return JSON.stringify({...common,added:[],verdicts:data.primaryResult.findings.map(({id})=>({
      id,verdict:'confirmed',reason:'Цитата совпала',title:'',description:'',severity:'',legalType:'',proposal:'',sources:[],legalSources:[]
    }))});
  }
  stages.push(data.preliminaryQualifications?.length?'primary':'missing qualification');
  return JSON.stringify({...common,findings:[{id:'one',rule:'LOC-01',title:'Место работ',severity:'medium',
    description:'Уточнить место',sources,legalSources:[],legalType:'not_applicable',proposal:'',review:'primary'}]});
}

export async function checkCycles(t,provider,stages){
  const dir=await mkdtemp(join(tmpdir(),'provider-cycle-'));
  const modelProvider=provider.describe().provider;
  const app=await createApp({dir,runtime:join(dir,'runtime'),autoTick:false,sandbox:false,
    modelProvider,local:{provider},cloud:{provider}});
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true});});
  const stamp=new Date().toISOString();
  app.db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u','owner','dummy',stamp);
  const org=app.quick.organizations.save('u',{name:'Учебный подрядчик',base:'Казань'});
  const blocks=[{id:'b',text:'Подрядчик выполняет работы на объекте.'}];
  const snapshot={documents:[{id:'doc',blocks}],rules,analysisContractVersion:'legal-v2',inference:app.runner.describe()};
  app.db.prepare('INSERT INTO contracts(id,user_id,title,contractor,kind,created) VALUES(?,?,?,?,?,?)').run('c','u','Тест',org.id,'contract',stamp);
  app.db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)').run('r','c',1,null,'[]','Тест',stamp);
  app.db.prepare('INSERT INTO analyses(id,user_id,contract_id,revision_id,status,snapshot,progress,created,updated) VALUES(?,?,?,?,?,?,?,?,?)')
    .run('a','u','c','r','queued',JSON.stringify(snapshot),JSON.stringify(createProgressiveAnalysis({analysisId:'a',at:stamp})),stamp,stamp);
  await app.runner.tick();
  const saved=app.db.prepare('SELECT status,review_result,error FROM analyses').get();
  assert.equal(saved.status,'complete',saved.error);
  assert.equal(JSON.parse(saved.review_result).findings[0].review,'confirmed');
  const packet=app.quick.own(app.quick.create('u',org.id).id,'u');
  packet.files.push({id:'doc',status:'ready',name:'Тест.docx',extraction:{blocks}});
  await app.quick.start(packet);
  await app.runner.tick();
  assert.equal(packet.status,'complete',packet.error);
  assert.equal(packet.review.findings[0].review,'confirmed');
  assert.equal(app.db.prepare('SELECT count(*) n FROM analyses').get().n,1);
  assert.deepEqual(stages,['qualification','primary','review','qualification','primary','review']);
}
