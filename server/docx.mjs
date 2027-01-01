import { crc32, deflateRawSync } from 'node:zlib';

// Small in-memory OPC archive. All part names and relationships are fixed.
// Text is confined to Word runs. No external resources, templates or temporary files.
function zip(parts) {
  const local=[], central=[];
  let offset=0;
  for(const [path,xml] of Object.entries(parts)){
    const name=Buffer.from(path);
    const raw=Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml);
    const bytes=deflateRawSync(raw,{level:3});
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20,4);
    header.writeUInt16LE(8,8);
    header.writeUInt16LE(33,12); // 1980-01-01
    header.writeUInt32LE(crc32(raw),14);
    header.writeUInt32LE(bytes.length,18);
    header.writeUInt32LE(raw.length,22);
    header.writeUInt16LE(name.length,26);
    const entry=Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20,4);
    header.copy(entry,6,4);
    entry.writeUInt32LE(offset,42);
    local.push(header,name,bytes);
    central.push(entry,name);
    offset+=header.length+name.length+bytes.length;
  }
  const end=Buffer.alloc(22), directory=Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length/2,8);
  end.writeUInt16LE(central.length/2,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,directory,end]);
}

const word='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rels='http://schemas.openxmlformats.org/package/2006/relationships';
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const type='application/vnd.openxmlformats-officedocument.wordprocessingml.';
const relation=(kind,target)=>`<Relationships xmlns="${rels}"><Relationship Id="rId1" Type="${office}/${kind}" Target="${target}"/></Relationships>`;
const escape=value=>value.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function paragraph(value,{size=22,color='1D3029',bold=false,before=0,after=70}={}){
  const text=escape(value).replace(/\r\n?|\n/g,'</w:t><w:br/><w:t xml:space="preserve">');
  return `<w:p><w:pPr><w:spacing w:before="${before}" w:after="${after}" w:line="270" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${bold?'<w:b/>':''}<w:color w:val="${color}"/><w:sz w:val="${size}"/><w:lang w:val="ru-RU"/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}
const widths=[2800,4850,4540,2850];
function row(cells,header=false){
  return `<w:tr>${header?'<w:trPr><w:tblHeader/></w:trPr>':''}${cells.map((content,i)=>
    `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/><w:shd w:fill="${header?'285642':i===2?'EEF6F0':'FFFFFF'}"/></w:tcPr>${content}</w:tc>`).join('')}</w:tr>`;
}
function table(rows){
  const borders=['top','left','bottom','right','insideH','insideV'].map(k=>`<w:${k} w:val="single" w:sz="5" w:color="BCCBC3"/>`).join('');
  const margin=['top','left','bottom','right'].map(k=>`<w:${k} w:w="115" w:type="dxa"/>`).join('');
  const header=row(['Документ и пункт','Исходный текст (цитаты)','Предлагаемая редакция','Согласованная редакция'].map(v=>paragraph(v,{bold:true,color:'FFFFFF',after:0})),true);
  const body=rows.map(({sources,proposal})=>{
    const multi=sources.length>1;
    const label=(index,text)=>(multi?`${index+1}. `:'')+text;
    return row([
      sources.map((s,i)=>paragraph(label(i,s.name),{bold:true,size:20})+paragraph(s.location,{size:20,color:'315D48',after:135})).join(''),
      sources.map((s,i)=>paragraph(label(i,s.quote),{after:135})).join(''),
      paragraph(proposal),paragraph('')
    ]);
  }).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="15040" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>${margin}</w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w=>`<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${header}${body}</w:tbl>`;
}

export function protocolDocument({title,revision,customer,contractor,rows,sample=false}){
  const blank='_________________________';
  const content=[
    paragraph(sample?'УЧЕБНЫЙ ПРИМЕР   /   ВЫМЫШЛЕННЫЕ СТОРОНЫ':'ПРОЕКТ ДЛЯ ОБСУЖДЕНИЯ',{bold:true,color:'315D48',size:19}),
    paragraph('Протокол разногласий',{bold:true,size:40,after:90}),
    paragraph(title+(revision?`   /   Редакция ${revision}`:''),{size:25,bold:true}),
    paragraph(`Заказчик   ${customer||blank}        Подрядчик   ${contractor||blank}        Дата   ______________`,{after:210}),
    table(rows),
    paragraph('Перед подписанием сверьте цитаты с полным текстом документов и внесите итог договорённостей в последний столбец.',{size:19,color:'475F54',before:120}),
    paragraph(`От заказчика    ${blank}                         От подрядчика    ${blank}`,{before:260}),
    '<w:sectPr><w:footerReference w:type="default" r:id="rId1"/><w:pgSz w:w="16840" w:h="11906" w:orient="landscape"/><w:pgMar w:top="740" w:right="900" w:bottom="800" w:left="900" w:header="350" w:footer="350" w:gutter="0"/></w:sectPr>'
  ].join('');
  return zip({
    '[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${type}document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="${type}footer+xml"/></Types>`,
    '_rels/.rels':relation('officeDocument','word/document.xml'),
    'word/_rels/document.xml.rels':relation('footer','footer1.xml'),
    'word/footer1.xml':`<w:ftr xmlns:w="${word}"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="475F54"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">Протокол разногласий     /     </w:t></w:r><w:fldSimple w:instr="PAGE"/></w:p></w:ftr>`,
    'word/document.xml':`<w:document xmlns:w="${word}" xmlns:r="${office}"><w:body>${content}</w:body></w:document>`
  });
}
