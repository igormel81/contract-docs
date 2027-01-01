import { example } from './example.js';

const arrow='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>';
const download='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>';
export const telegram=`<a class="pilot-link" href="https://t.me/igoruan" target="_blank" rel="noopener noreferrer">Обсудить пилот в Telegram ${arrow}</a>`;
export const sample=`<a class="sample-link" href="/docs/demo/protocol.docx" download>${download} Скачать образец DOCX</a>`;

export function clause(index) {
  const [file,ref,quote,highlight]=example.clauses[index];
  return `<div class="paper-clause"><div><strong>${file}</strong><span>${ref}</span></div>
    <blockquote>${quote.replace(highlight,`<mark>${highlight}</mark>`)}</blockquote></div>`;
}

export function landingView(disclosure,standalone=false){
  return `<div class="landing">
    <header class="landing-head landing-width">
      <div class="brand"><img class="mark" src="/docs/logo.svg" width="30" height="34" alt="" aria-hidden="true">Договоры и риски</div>
      <nav aria-label="О сервисе"><a href="#example">Демо</a><a href="#word">Протокол DOCX</a><a href="#faq">Вопросы</a></nav>
      ${standalone?'<a class="promo-signin" href="/docs/?login=1">Войти</a>':'<button class="promo-signin" type="button" data-action="auth-focus" aria-haspopup="dialog">Войти</button>'}
    </header>
    <main id="main">
      <section class="landing-hero landing-width" aria-labelledby="promo-title">
        <div class="hero-copy">
          <h1 id="promo-title"><span class="overline">Проверка договоров для ИТ-подрядчиков</span>Когда вам <br>заплатят<br><em>900 000 ₽?</em></h1>
          <p>В договоре на разработку — 10 рабочих дней. В приложении — 45 календарных. ИИ сверит условия и покажет спорные пункты. Вы сможете выбрать правки для переговоров.</p>
          <div class="hero-actions"><button class="landing-button" type="button" data-answer="show">Показать разбор ${arrow}</button>${telegram}</div>
          <small>Учебный пример без регистрации и загрузки файлов</small>
        </div>
        <div id="example" class="demo-desk">
          <div class="paper-stack">
            <section class="clause-example" aria-label="Пример разбора">
              <div class="paper-top"><span>Пример разбора</span><span>№ Т-17</span></div>
              ${clause(0)}${clause(1)}
              <div class="demo-choice" role="group" aria-labelledby="choice-title">
                <strong id="choice-title">Какой срок оплаты указать в плане?</strong>
                <div>${['10 рабочих дней','45 календарных','Пока неясно'].map((answer,i)=>`<button type="button" data-answer="${i}">${answer}</button>`).join('')}</div>
              </div>
            </section>
          </div>
        </div>
      </section>
      <section class="demo-result landing-width" hidden aria-labelledby="answer-title">
        <div><div class="overline">Результат сверки</div><h2 tabindex="-1" id="answer-title"></h2>
          <p>Платёж зависит от согласования без срока. Договор и приложение равны по силе. До подписания договоритесь, от какого события отсчитывать дни.</p>
          <button type="button" data-reset>Выбрать другой ответ</button>
        </div>
        <div class="evidence">${clause(2)}${clause(3)}
          <div class="demo-fix"><strong>Что предложить заказчику</strong><p>Оставить 10 рабочих дней с даты приёмки. Убрать зависимость оплаты от внутреннего согласования.</p>
          <details><summary>Посмотреть формулировку</summary><p>${example.proposal}</p></details>${sample}</div>
        </div>
      </section>
      <section class="outcomes"><div class="landing-width">
        <div class="section-intro"><h2>Что вы получите до подписания</h2><p class="promo-audience">Для подрядчиков, юристов и руководителей проектов</p></div>
        <ul class="promo-benefits">
          <li><span>01</span><h3>Условия всей сделки</h3><p>Загрузите договор, ТЗ и приложения в PDF, DOC или DOCX. В паспорте собраны сроки, стоимость, порядок приёмки и оплаты.</p></li>
          <li><span>02</span><h3>Замечания с цитатами</h3><p>Первичный анализ с отдельным ревью даёт список рисков со ссылками на исходные пункты. Сверьте каждый вывод с оригиналом.</p></li>
          <li><span>03</span><h3>Правки для переговоров</h3><p>Выберите формулировки для заказчика. Скачайте проект протокола, а когда придёт новая редакция, сравните её с предыдущей.</p></li>
        </ul>
      </div></section>
      <section id="word" class="word-preview landing-width">
        <div><div class="overline">Редактируемый Word</div><h2>Протокол разногласий</h2>
          <p>По каждому замечанию рядом стоят исходная цитата и ваша редакция. В последнем столбце можно зафиксировать, о чём договорились стороны.</p>${sample}<a class="guide-link" href="/docs/protokol-raznoglasiy/">Как заполнить протокол разногласий</a></div>
        <div class="word-sheet"><div>Протокол разногласий<span>№ Т-17</span></div>
          <table><caption>Фрагмент учебного примера</caption><thead><tr><th>Пункт</th><th>Цитата</th><th>Предложение</th></tr></thead>
          <tbody><tr><td>Прил. № 1<br>п. 3.1</td><td>…в течение 45 календарных дней…</td><td>…в течение десяти рабочих дней с даты приёмки…</td></tr>
          <tr><td>Прил. № 1<br>п. 3.2</td><td>Срок утверждения платежа финансовым директором не ограничен.</td><td>Исключить пункт</td></tr></tbody></table>
        </div>
      </section>
      <section id="faq" class="landing-width answers">
        <h2>Частые вопросы</h2>
        <div><details><summary>Как проверить свой договор?</summary><p>Доступ к рабочему месту выдаёт администратор. Напишите в Telegram, чтобы договориться о пилоте на учебном примере. Не отправляйте договоры в чат.</p></details>
        <details><summary>Можно обойтись без сохранения договора?</summary><p>Разовая проверка без добавления в хранилище поддерживает до 20 файлов по 20 МБ, всего до 100 МБ. Скачайте результат до завершения временной сессии.</p></details>
        <details><summary>Где обрабатывается текст?</summary><p>${disclosure} Для собственной установки предусмотрен локальный режим, который отдельно настраивает администратор.</p></details>
        <details><summary>Что проверяет специалист?</summary><p>Сверьте цитаты и нумерацию, заполните пропуски и согласуйте предложенные условия с юристом. Сервис может пропустить важное условие или ошибиться в трактовке.</p></details></div>
      </section>
      <section class="invitation"><div class="landing-width"><div><h2>Разберём вашу задачу?</h2><p>Покажем проверку на учебном договоре. Конфиденциальные документы не нужны.</p></div>${telegram}</div></section>
    </main>
    <footer class="landing-width"><p class="promo-disclaimer">ИИ помогает в проверке, но не заменяет юридическую экспертизу. ${disclosure}</p>
      <div><a href="/docs/local-installation/" target="_blank" rel="noopener">Локальная установка</a><a href="https://github.com/igormel81/contract-docs" target="_blank" rel="noopener noreferrer" aria-label="Код на GitHub (новая вкладка)">Код на GitHub</a></div>
    </footer>
  </div>`;
}

// This example is completely local. Even the answer choice stays in the page.
if(typeof document!=='undefined')document.addEventListener('click',event=>{
  const button=event.target.closest('[data-answer],[data-reset]');
  if(!button)return;
  const result=document.querySelector('.demo-result');
  const answers=document.querySelectorAll('.demo-choice button');
  const value=button.dataset.answer;
  result.hidden=value===undefined;
  answers.forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.answer===value)));
  if(result.hidden){answers[0].focus();document.querySelector('#example').scrollIntoView({block:'center'});return;}
  const heading=document.getElementById('answer-title');
  heading.textContent=[
    '10 дней указаны только в договоре',
    'Отсчёт 45 дней может не начаться',
    'Верно, срок пока неясен'
  ][value]||'Дату платежа определить нельзя';
  heading.focus({preventScroll:true});
  result.scrollIntoView({block:'start'});
});
