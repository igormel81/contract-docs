import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {makeProtocol,sendProtocol} from '../server/protocol.mjs';

function inspect(bytes) {
  return JSON.parse(execFileSync('python3',['-c',`import io,json,sys,zipfile,xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 assert not z.testzip()
 assert len(z.namelist()) == 5
 for name in z.namelist():
  ET.fromstring(z.read(name))
  assert b'TargetMode="External"' not in z.read(name)
 d = ET.fromstring(z.read("word/document.xml"))
 assert d.find(".//{*}tblHeader") is not None
 print(json.dumps({"text":"".join(d.itertext()),"rows":[["".join(c.itertext()) for c in r.findall("{*}tc")] for r in d.findall(".//{*}tr")]}))`],{input:bytes}));
}
const documents=[{name:'Договор & А.docx',id:'file-id',blocks:[{id:'secret-block',text:'6.2. Оплата после приёмки.',locator:{label:'п. 6.2'}}]}];
const source={fileId:'file-id',blockId:'secret-block',quote:'Оплата после приёмки.'};
const review={findings:[{id:'one',sources:[source],description:'internal note'},{id:'two',sources:[{...source,quote:'Подмена фрагмента'}]},{id:'three',sources:[]}]};
const text='Цена < 100 & > 45.\n</w:t>\x00🚀';
const opts={documents,review,status:'complete',items:[{id:'one',text}],wording:f=>f.id==='one'?text:'Правка',meta:{title:'Договор № 4',revision:5}};

test('editable protocol quotes only verified clauses and selected amendments',()=>{
  const doc=inspect(makeProtocol(opts));
  assert.equal(doc.rows.length,2);
  assert.deepEqual(doc.rows[1],['Договор & А.docxп. 6.2',source.quote,text.replace(/[\n\x00]/g,''),'']);
  assert.match(doc.text,/Редакция 5/);
  assert.doesNotMatch(doc.text,/internal note|file-id|secret-block|Подмена|Правка/);
  const missing=inspect(makeProtocol({...opts,items:['two','three'].map(id=>({id,text:'Правка'}))}));
  assert.equal(missing.rows.length,3);
  assert.doesNotMatch(missing.text,/Подмена|secret-block/);
  for(const row of missing.rows.slice(1))assert.match(row[1],/Сверьте с оригиналом/);
});
test('protocol refuses primary, empty, duplicate, unavailable and changed decisions',()=>{
  for(const override of [{status:'review'},{review:null},{items:[]},{items:[...opts.items,...opts.items]},
    {items:[{id:'other',text}]},{wording:()=>undefined},{wording:()=>'Уже изменено'}])
    assert.throws(()=>makeProtocol({...opts,...override}),e=>[400,409].includes(e.status));
});
test('demo is a valid, synthetic Word table with all four excerpts',()=>{
  let bytes;
  sendProtocol({writeHead(status,headers){assert.equal(status,200);assert.match(headers['Content-Disposition'],/example-protocol\.docx/);},end(data){bytes=data;}});
  const doc=inspect(bytes);
  assert.match(doc.text,/УЧЕБНЫЙ ПРИМЕР/);
  assert.match(doc.rows[1][0],/п\. 4\.2.*п\. 3\.1.*п\. 3\.2.*п\. 6\.1/);
  assert.match(doc.rows[1][1],/45 календарных дней/);
  assert.match(doc.rows[1][2],/десяти рабочих дней/);
});
