import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server/main.mjs';
import {includedSource,assertPublishable,renderMarkdown} from '../scripts/publication.mjs';

test('published documentation escapes markup, renders tables, code and source links without external scripts',()=>{
  const result=renderMarkdown('# Test\n\n## Section\n\n<script>alert(1)</script>\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```sh\nprintf "<hello>"\n```\n\n[Guide](<../references/local-deployment.md>)');
  assert.match(result.html,/&lt;script&gt;/);assert.doesNotMatch(result.html,/<script/);
  assert.match(result.html,/<thead>/);assert.match(result.html,/&lt;hello&gt;/);
  assert.match(result.html,/href="deployment.html"/);assert.equal(result.toc.length,2);
});
test('source publication is allowlisted and rejects credential-like material',()=>{
  for(const file of ['server/main.mjs','server/model-providers/local.mjs','server/legal-packages.mjs','public/app.js','plans/features/(sep-26)-local-installation.md','deploy/onprem/preflight.mjs','references/local-deployment.md'])assert.equal(includedSource(file),true);
  for(const file of ['deploy/route.py','deploy/contract-docs.service','test/vps-smoke.mjs','changelog/(sep-26).md','public/downloads/source.tar.gz','data/contracts.sqlite','.env','auth.json'])assert.equal(includedSource(file),false);
  assert.throws(()=>assertPublishable('data/contracts.sqlite',Buffer.from('x')));
  assert.throws(()=>assertPublishable('server/example.mjs',Buffer.from('sk-'+'x'.repeat(40))));
  assert.doesNotThrow(()=>assertPublishable('server/example.mjs',Buffer.from('no credentials')));
});
test('documents are public while application data and arbitrary source paths stay protected',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'docs-publication-test-'));
  const app=await createApp({dir:join(dir,'data'),runtime:join(dir,'runtime'),origin:'http://127.0.0.1:3107',sandbox:false,autoTick:false});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${app.server.address().port}`;
  try{
    for(const path of ['/docs/local-installation/','/docs/local-installation/architecture.html','/docs/local-installation/deployment.html','/docs/local-installation/normative.html','/docs/local-installation/publication.css']){
      const res=await fetch(base+path);assert.equal(res.status,200,path);assert.equal(res.headers.get('x-content-type-options'),'nosniff');assert.ok((await res.text()).length>100);
    }
    const head=await fetch(base+'/docs/local-installation/architecture.html',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
    const md=await fetch(base+'/docs/local-installation/deployment.md');assert.equal(md.status,200);assert.match(md.headers.get('content-disposition'),/attachment/);
    const deployment=await md.text();
    assert.match(deployment,/без весов моделей и без Codex CLI/);
    assert.match(deployment,/DOCS_MODEL_PROVIDER/);
    // The downloadable .md is read from its own directory: repository paths and
    // sibling documents must not stay as links that resolve nowhere.
    assert.doesNotMatch(deployment,/\]\(<?\.\.\//);
    assert.match(deployment,/\]\(architecture\.md\)/,'sibling documents keep working links');
    const architectureMarkdown=await (await fetch(base+'/docs/local-installation/architecture.md')).text();
    assert.doesNotMatch(architectureMarkdown,/\]\(<?\.\.\//);
    assert.match(architectureMarkdown,/\(в архиве: server\/main\.mjs\)/,'repository paths become archive references');
    for(const path of ['/docs/api/bootstrap','/docs/api/legal-base','/docs/api/codex'])assert.equal((await fetch(base+path)).status,401);
    for(const path of ['/docs/downloads/auth.json','/docs/local-installation/server/main.mjs','/docs/downloads/%2e%2e%2fdata/contracts.sqlite','/docs/local-installation/__proto__'])assert.equal((await fetch(base+path)).status,404);
    assert.equal((await fetch(base+'/docs/local-installation/architecture.html',{method:'POST'})).status,404);
    const application=await (await fetch(base+'/docs/app.js')).text();
    const landing=await (await fetch(base+'/docs/landing.js')).text();
    const demo=await fetch(base+'/docs/demo/');
    const page=await demo.text();
    assert.equal(demo.status,200);assert.equal(demo.headers.get('x-robots-tag'),null);
    assert.match(page,/https:\/\/t.me\/igoruan/);assert.match(page,/data-answer="2"/);
    assert.doesNotMatch(page,/data-form="auth"|\/docs\/app.js/);
    assert.match((await fetch(base+'/docs/')).headers.get('x-robots-tag'),/noindex/);
    const example=await fetch(base+'/docs/demo/protocol.docx');
    assert.match(example.headers.get('content-type'),/wordprocessingml/);
    assert.equal(Buffer.from(await example.arrayBuffer()).readUInt32LE(),0x04034b50);
    const logo=await fetch(base+'/docs/logo.svg');assert.equal(logo.status,200);assert.match(logo.headers.get('content-type'),/^image\/svg\+xml/);assert.equal(logo.headers.get('x-content-type-options'),'nosniff');assert.match(await logo.text(),/<svg/);
    assert.match(application,/Локальная установка/);
    const repositoryLink=/href="https:\/\/github\.com\/igormel81\/contract-docs" target="_blank" rel="noopener noreferrer" aria-label="Код на GitHub \(новая вкладка\)">Код на GitHub<\/a>/g;
    assert.equal([...(application+landing).matchAll(repositoryLink)].length,2,'Repository is linked before and after login');
    assert.match(await (await fetch(base+'/docs/local-installation/')).text(),repositoryLink);
    const architecture=await (await fetch(base+'/docs/local-installation/architecture.html')).text();
    assert.match(architecture,/128 ГБ RAM/);
    assert.match(architecture,/Qwen\/Qwen3\.5-27B/);
    assert.match(architecture,/Qwen\/Qwen3\.6-27B/);
    assert.match(architecture,/не испытана в этом сервисе/);
    assert.match(architecture,/huggingface\.co\/Qwen\/Qwen3\.5-27B/);
  }finally{await app.close();await rm(dir,{recursive:true,force:true});}
});

test('SEO publishes only the two canonical public pages and preserves the private perimeter',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'docs-seo-'));
  const origin='http://127.0.0.1:3107';
  const app=await createApp({dir:join(dir,'data'),runtime:join(dir,'runtime'),origin,sandbox:false,autoTick:false});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${app.server.address().port}`;
  try{
    const urls=['/docs/demo/','/docs/protokol-raznoglasiy/'];
    const map=await fetch(base+'/docs/sitemap.xml');
    assert.equal(map.status,200);
    assert.match(map.headers.get('content-type'),/^application\/xml/);
    const xml=await map.text();
    assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]),urls.map(path=>origin+path));
    const titles=new Set();
    for(const path of urls){
      const response=await fetch(base+path+'?utm_source=check',{headers:{'X-Forwarded-Host':'other.example'}});
      const html=await response.text();
      assert.equal(response.status,200);
      assert.equal(response.headers.get('x-robots-tag'),null);
      assert.doesNotMatch(html,/noindex|other\.example|utm_source|data-form="auth"/);
      assert.equal(html.match(/<h1\b/g).length,1);
      assert.ok(html.includes(`<link rel="canonical" href="${origin+path}">`));
      assert.ok(html.includes(`property="og:url" content="${origin+path}"`));
      assert.match(html,/<meta name="description" content="[^"]{70,180}"/);
      assert.ok(html.includes(`href="${urls.find(u=>u!==path)}"`));
      assert.ok(html.includes('href="/docs/demo/protocol.docx"'));
      titles.add(html.match(/<title>(.+?)<\/title>/)[1]);
      const redirect=await fetch(base+path.slice(0,-1)+'?ref=test',{redirect:'manual'});
      assert.equal(redirect.status,308);assert.equal(redirect.headers.get('location'),path+'?ref=test');
      assert.equal((await fetch(base+path,{method:'HEAD'})).status,200);
      assert.equal((await fetch(base+path,{method:'POST'})).status,404);
    }
    assert.equal(titles.size,2);
    for(const path of ['/docs/','/docs/api/me','/docs/demo/protocol.docx','/docs/local-installation/','/docs/demo/unknown'])
      assert.match((await fetch(base+path)).headers.get('x-robots-tag'),/noindex/);
  }finally{await app.close();await rm(dir,{recursive:true,force:true});}
});
