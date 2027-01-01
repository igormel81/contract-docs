import { landingView, sample, clause, telegram } from '../public/landing.js';
import { example } from '../public/example.js';

const demo='/docs/demo/';
const guide='/docs/protokol-raznoglasiy/';
const pages=new Map([
  [demo,{
    title:'Проверка договора на риски с ИИ — Договоры и риски',
    description:'Проверьте, как договор и приложение меняют срок оплаты. Сверьте цитаты, разберите риск и скачайте протокол разногласий в Word. Демо без регистрации.'
  }],
  [guide,{
    title:'Протокол разногласий к договору — образец в Word',
    description:'Скачайте редактируемый образец протокола разногласий в DOCX. На примере договора разработки разберём, как записать спорный пункт и согласовать срок оплаты.'
  }]
]);

function protocolGuide(){
  return `<div class="landing guide">
    <header class="landing-head landing-width">
      <a href="${demo}" class="brand"><img class="mark" src="/docs/logo.svg" width="30" height="34" alt="">Договоры и риски</a>
      <a class="promo-signin" href="/docs/?login=1">Войти</a>
    </header>
    <main id="main">
      <section class="guide-intro landing-width">
        <div class="overline">Образец в Word</div>
        <h1>Протокол разногласий к договору</h1>
        <p>В договоре на разработку модуля заказчик обещает оплату в течение 10 рабочих дней после приёмки. В приложении отсчёт 45 календарных дней начинается только после согласования платежа. Покажем, как предложить единый срок.</p>
        <div class="hero-actions">${sample}<a href="${demo}">Проверить себя на примере</a></div>
        <small>Учебный договор № Т-17 с вымышленными сторонами. Скачивание без регистрации.</small>
      </section>
      <section class="guide-content landing-width">
        <div><h2>Как заполнить протокол</h2>
          <ol>
            <li><strong>Укажите договор и стороны.</strong> Замените учебные реквизиты, уточните номер редакции и дату.</li>
            <li><strong>Назовите спорные пункты.</strong> Укажите документ и исходный номер каждой цитаты. В примере важны также п. 3.2 приложения и п. 6.1 договора.</li>
            <li><strong>Предложите свою редакцию.</strong> Укажите событие, с которого считаете дни, и вид дней. Если меняете приложение, проверьте соседние пункты.</li>
            <li><strong>Запишите итог переговоров.</strong> Оставьте последний столбец пустым до согласования. Перед подписанием сверьте изменения с полным текстом и юристом.</li>
          </ol>
        </div>
        <div class="guide-paper"><h2>Исходные условия</h2>${clause(0)}${clause(1)}${clause(2)}${clause(3)}</div>
      </section>
      <section class="guide-proposal landing-width">
        <h2>Пример правки условия об оплате</h2>
        <blockquote>${example.proposal}</blockquote>
        <p>В кабинете после ревью сохраните нужные решения «В плане правок». В разовой проверке запросите формулировки отдельно. Откройте «Протокол разногласий», отметьте строки и скачайте документ.</p>
        <div class="hero-actions">${sample}<a href="${demo}">Проверка договора на риски с ИИ</a></div>
      </section>
    </main>
    <footer class="landing-width"><p>Учебный пример не заменяет юридическую экспертизу.</p>${telegram}</footer>
  </div>`;
}

function renderPage(path,canonical,capabilities){
  const {title,description}=pages.get(path);
  const processing=capabilities.provider==='codex'?'В рабочем кабинете текст передаётся в Codex.':capabilities.external
    ?'В рабочем кабинете текст передаётся внешнему провайдеру.':'В рабочем кабинете обработка выполняется внутри контура установки.';
  const disclosure='Учебный пример работает в браузере. '+processing;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
    <meta name="description" content="${description}">
    <link rel="canonical" href="${canonical}">
    <meta property="og:url" content="${canonical}">
    <meta property="og:type" content="${path===demo?'website':'article'}">
    <meta property="og:locale" content="ru_RU">
    <meta property="og:site_name" content="Договоры и риски">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <link rel="icon" href="/docs/logo.svg" type="image/svg+xml">
    <link rel="stylesheet" href="/docs/app.css"><link rel="stylesheet" href="/docs/landing.css">
    ${path===demo?'<script type="module" src="/docs/landing.js"></script>':''}</head>
    <body><a class="skip" href="#main">К содержанию</a>${path===demo?landingView(disclosure,true):protocolGuide()}</body></html>`;
}

// Use the configured installation origin only. Never publish request headers,
// campaign tags, user identifiers, API endpoints or uploaded files in the sitemap.
export function serveMarketing(req,res,url,origin,runner){
  if(!['GET','HEAD'].includes(req.method))return false;
  const path=url.pathname;
  if(pages.has(path+'/')){
    res.removeHeader('X-Robots-Tag');
    res.writeHead(308,{Location:path+'/'+url.search});
    res.end();
    return true;
  }
  const sitemap=path==='/docs/sitemap.xml';
  if(!sitemap&&!pages.has(path))return false;
  const canonical=p=>new URL(p,origin).href;
  const body=sitemap
    ?`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...pages.keys()].map(p=>`<url><loc>${canonical(p)}</loc></url>`).join('')}</urlset>`
    :renderPage(path,canonical(path),runner.capabilities());
  res.removeHeader('X-Robots-Tag');
  res.writeHead(200,{'Content-Type':(sitemap?'application/xml':'text/html')+'; charset=utf-8','Content-Length':Buffer.byteLength(body)});
  res.end(req.method==='HEAD'?undefined:body);
  return true;
}
