import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, unlink, rm, readdir } from 'node:fs/promises';
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { validateResult, validateQualifications, parseReview } from './schema.mjs';
import { lookupResult } from './organizations.mjs';
import { now, audit } from './db.mjs';
import { HttpError } from './security.mjs';
import { resultSources } from './sources.mjs';
import { analysisRequest, decodeAnalysis, proposalRequest } from './model-request.mjs';
import { applyProgressEvent } from './progressive-analysis.mjs';

const disabled = ['shell_tool','unified_exec','apps','plugins','remote_plugin','hooks','multi_agent','multi_agent_v2','browser_use','browser_use_external','computer_use','image_generation','view_image','workspace_dependencies','skill_search','code_mode_host','in_app_browser','in_app_local_automation','goals','sleep_tool'];
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise(resolve => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000); timer.unref();
    child.once('close', () => { clearTimeout(timer); resolve(); });
    child.kill('SIGTERM');
  });
}
function requireCodexSnapshot(pin) {
  // Codex snapshots historically have no pin. Never send a pinned runner's data to Codex.
  if (pin != null) throw new HttpError(409, 'Анализ закреплён за другим исполнителем. Передача в Codex запрещена.');
}
export class CodexRunner {
  constructor(db, dir, binary = '/usr/bin/codex') {
    this.db = db; this.dir = dir; this.binary = binary; this.loginState = null; this.active = null;
    this.authOperation = null; this.authEpoch = 0;
    db.prepare("UPDATE analyses SET status='interrupted', error='Сервис перезапущен. Исход предыдущей попытки неизвестен; сохранённые результаты доступны.', updated=? WHERE status IN ('qualification','primary','contract_risks','legal_modules','review','queued')").run(now());
  }
  home() { return join(this.dir, 'codex', 'application'); }
  async initLookup(runtime) {
    this.lookupRoot=join(runtime,'organization-lookups');await mkdir(this.lookupRoot,{recursive:true,mode:0o700});
    for(const entry of await readdir(this.lookupRoot,{withFileTypes:true}))if(entry.isDirectory()&&/^lookup-[a-f0-9-]{36}$/.test(entry.name))await rm(join(this.lookupRoot,entry.name),{recursive:true,force:true});
  }
  env() { return { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', CODEX_HOME: this.home() }; }
  // Executor description for HTTP answers and interface texts. Every non-Codex
  // runner overrides it: an installation must never be told to "connect Codex"
  // when Codex is not its executor, and must not be offered an internet lookup
  // the active runner cannot perform.
  capabilities() {
    return { provider: 'codex', label: 'Общий Codex', organizationLookup: true, external: true,
      offline: 'Общий Codex не подключён.', recovery: 'Обратитесь к владельцу приложения.' };
  }
  async status(canManage = false) {
    const epoch = this.authEpoch;
    let connected = false;
    try {
      const data = JSON.parse(await readFile(join(this.home(), 'auth.json'), 'utf8'));
      connected = data.auth_mode === 'chatgpt' && Boolean(data.tokens?.access_token);
    } catch { /* No credentials is a normal disconnected state. */ }
    if (epoch !== this.authEpoch || this.authOperation === 'logout') connected = false;
    const login = this.loginState;
    const state = this.authOperation === 'logout' ? 'disconnecting' : connected ? 'connected' : login?.state === 'pending' ? 'connecting' : login?.state === 'error' ? 'error' : 'disconnected';
    return { scope: 'application', connected, method: connected ? 'ChatGPT' : null, canManage, state,
      login: canManage && !connected && login ? { url: login.url, code: login.code, state: login.state, error: login.error } : null };
  }
  async login() {
    if (this.authOperation) throw new HttpError(409, 'Подключение Codex уже изменяется. Подождите.');
    this.authOperation = 'login';
    try {
    if ((await this.status()).connected || this.loginState?.state === 'pending') return await this.status(true);
    await mkdir(this.home(), { recursive: true, mode: 0o700 });
    const child = spawn(this.binary, ['login', '--device-auth', '-c', 'forced_login_method="chatgpt"', '-c', 'cli_auth_credentials_store="file"'], { env: this.env(), cwd: this.home(), stdio: ['ignore','pipe','pipe'] });
    const state = { child, url: null, code: null, state: 'pending', error: null }; this.loginState = state;
    let output = '';
    const consume = chunk => {
      output = (output + chunk.toString().replace(/\x1b\[[0-9;]*m/g, '')).slice(-12000);
      const url = output.match(/https:\/\/(?:auth\.openai\.com|chatgpt\.com)\/[^\s<>]+/);
      const code = output.match(/\b[A-Z0-9]{4,5}-[A-Z0-9]{4,5}\b/);
      if (url) state.url = url[0]; if (code) state.code = code[0];
    };
    child.stdout.setEncoding('utf8').on('data', consume); child.stderr.setEncoding('utf8').on('data', consume);
    const timer = setTimeout(() => child.kill('SIGTERM'), 15 * 60000); timer.unref();
    child.on('error', () => { state.state = 'error'; state.error = 'Не удалось запустить вход Codex.'; });
    child.on('close', code => { clearTimeout(timer); state.state = code === 0 ? 'complete' : 'error'; if (code !== 0) state.error = 'Вход не завершён. Проверьте доступность входа по коду в настройках ChatGPT и повторите.'; state.code = null; });
    return await this.status(true);
    } finally { this.authOperation = null; }
  }
  async logout() {
    if (this.authOperation) throw new HttpError(409, 'Подключение Codex уже изменяется. Подождите.');
    this.authOperation = 'logout'; this.authEpoch++;
    try {
      const login = this.loginState; this.loginState = null;
      this.db.prepare("UPDATE analyses SET status='cancelled',error='Общее подключение Codex отключено владельцем приложения',updated=? WHERE status IN ('queued','qualification','primary','contract_risks','legal_modules','review')").run(now());
      this.temporary?.cancelAll();
      // Wait for every credential writer to stop before removing the shared login.
      await Promise.all([stopChild(login?.child), stopChild(this.active?.child)]);
      await unlink(join(this.home(), 'auth.json')).catch(e => { if (e.code !== 'ENOENT') throw e; });
    } finally { this.authOperation = null; }
  }
  async execute(user, analysis, snapshot, stage, primary, context = {}) {
    requireCodexSnapshot(snapshot?.inference);
    requireCodexSnapshot(primary?.execution?.inference);
    const epoch = this.authEpoch;
    if (!(await this.status()).connected) throw new Error('Владелец приложения должен подключить общий Codex через ChatGPT.');
    const cwd = context.directory || join(this.dir, 'jobs', analysis, stage);
    const isolatedHome = context.temporary ? join(cwd, 'application') : null;
    let originalAuth;
    try {
    await mkdir(cwd, { recursive: true, mode: 0o700 });
    if (isolatedHome) {
      await mkdir(isolatedHome, { recursive: true, mode: 0o700 });
      originalAuth = await readFile(join(this.home(), 'auth.json'), 'utf8');
      await writeFile(join(isolatedHome, 'auth.json'), originalAuth, { mode: 0o600 });
    }
    const lookup = stage === 'organization';
    const review = stage === 'review';
    const drafting = stage === 'proposal';
    const { prompt, schema: outputSchema, base } = drafting ? proposalRequest(snapshot) : analysisRequest(snapshot, stage, primary, context.preliminaryQualifications);
    const schemaPath = join(cwd, 'schema.json'); await writeFile(schemaPath, JSON.stringify(outputSchema), { mode: 0o600 });
    const args = ['exec','--ignore-user-config','--ignore-rules','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--json','--color','never','--output-schema',schemaPath,'-C',cwd,'-c','approval_policy="never"','-c','forced_login_method="chatgpt"','-c','cli_auth_credentials_store="file"','-c',lookup ? 'web_search="live"' : 'web_search="disabled"'];
    for (const feature of disabled.filter(f=>!lookup||f!=='code_mode_host')) args.push('--disable', feature);
    if(lookup)args.push('--enable','code_mode_host');
    if (isolatedHome) args.push('-c', 'history.persistence="none"');
    args.push('-');
    // Stable first, variable last: instructions, rules and profile repeat across every
    // run, the documents do not. Whether the provider caches that prefix is measured,
    // not assumed; the order costs nothing either way.
    const alive = context.alive || (() => ['queued','qualification','primary','contract_risks','legal_modules','review'].includes(this.db.prepare('SELECT status FROM analyses WHERE id=?').get(analysis)?.status));
    if (this.closing || epoch !== this.authEpoch || this.authOperation === 'logout' || !alive()) throw new Error('Анализ отменён или подключение Codex отключено.');
    const startedAt = Date.now();
    return await new Promise((resolve, reject) => {
      const env = isolatedHome ? { ...this.env(), CODEX_HOME: isolatedHome, CODEX_SQLITE_HOME: isolatedHome, TMPDIR: cwd, XDG_CACHE_HOME: join(cwd,'cache'), RUST_LOG: 'off', OTEL_SDK_DISABLED: 'true' } : this.env();
      const child = spawn(this.binary, args, { cwd, env, stdio: ['pipe','pipe','pipe'] });
      this.active = { child, user, analysis };
      let output = '', errorText = '', exceeded = false, timedOut = false;
      const timer = setTimeout(() => { timedOut = true; void stopChild(child); }, (lookup || drafting ? 3 : 12) * 60000); timer.unref();
      child.stdout.setEncoding('utf8').on('data', chunk => { if(exceeded)return;output += chunk; if (output.length > 4 * 1024 * 1024) { exceeded = true; output = ''; void stopChild(child); } });
      child.stderr.setEncoding('utf8').on('data', chunk => { errorText = (errorText + chunk).slice(-10000); });
      child.stdin.on('error', () => {}); child.stdin.end(prompt);
      child.on('error', e => { clearTimeout(timer); reject(new Error('Исполнитель Codex недоступен.')); });
      child.on('close', code => {
        clearTimeout(timer); this.active = null;
        if (exceeded || timedOut) return reject(new Error(exceeded ? 'Ответ Codex превысил допустимый объём.' : 'Истекло время выполнения этапа Codex.'));
        if (code !== 0) return reject(new Error(/limit|quota|usage/i.test(errorText + output) ? 'Лимит Codex. Результаты сохранены; повторите после восстановления лимита.' : 'Codex не завершил этап. Проверьте подключение и повторите; первичный результат сохранён, если был получен.'));
        try {
          const events = output.split('\n').filter(Boolean).map(x => JSON.parse(x));
          if (events.some(e => e.type === 'turn.failed' || e.type === 'error')) throw new Error('Codex сообщил об ошибке этапа.');
          const messages = events.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message');
          const answer = JSON.parse(messages.at(-1)?.item.text || '{}');
          if(lookup)context.onEventSummary?.(events.map(e=>({type:e.type,itemType:e.item?.type,keys:Object.keys(e),itemKeys:Object.keys(e.item||{}),warning:e.item?.type==='error'?String(e.item.message).slice(0,1200).replace(/(?:sk-|eyJ)[A-Za-z0-9_.-]+/g,'[redacted]'):undefined})));
          if (!alive() || epoch !== this.authEpoch || this.closing) throw new Error('Запрос отменён.');
          if (drafting) {
            if (typeof answer.proposal !== 'string' || !answer.proposal.trim() || answer.proposal.length>15000 ||
                typeof answer.note !== 'string' || answer.note.length>15000) throw new HttpError(503,'Некорректная формулировка.');
            return resolve({proposal:answer.proposal,note:answer.note});
          }
          if(lookup)return resolve(lookupResult(answer,snapshot.inn,events));
          if (stage === 'qualification') return resolve(validateQualifications(answer, snapshot));
          const decoded = decodeAnalysis(stage,answer);
          const result = resultSources(validateResult(review ? parseReview(base, decoded) : decoded, snapshot, stage),snapshot,context.temporary?null:analysis);
          const session = events.find(e => e.type === 'thread.started')?.thread_id ?? null;
          const usage = events.find(e => e.type === 'turn.completed')?.usage ?? null;
          // Usage stays null when Codex does not report it: an absent number is not zero.
          resolve({ ...result, execution: { session, usage, stage, completed: now(), promptChars: prompt.length, durationMs: Date.now() - startedAt } });
        } catch (e) { reject(e); }
      });
    });
    } finally {
      if (isolatedHome) {
        // Keep only refreshed credentials. Never copy logs, prompts or session state.
        // Synchronous compare-and-replace cannot race an application logout.
        if (!this.closing && epoch === this.authEpoch && !this.authOperation && originalAuth) {
          let temp;
          try {
            const shared = join(this.home(), 'auth.json');
            const fresh = readFileSync(join(isolatedHome, 'auth.json'), 'utf8');
            const parsed = JSON.parse(fresh);
            if (fresh !== originalAuth && fresh.length < 65536 && parsed.auth_mode === 'chatgpt' && parsed.tokens?.access_token && readFileSync(shared,'utf8') === originalAuth) {
              temp = join(this.home(), `auth-refresh-${randomUUID()}.json`);
              writeFileSync(temp, fresh, { mode: 0o600, flag: 'wx' }); renameSync(temp, shared); temp = null;
            }
          } catch { /* A failed refresh must never restore revoked credentials. */ }
          finally { if (temp) { try { unlinkSync(temp); } catch {} } }
        }
        await rm(cwd, { recursive: true, force: true });
      }
    }
  }
  // One clause, one wording, on request. Kept out of the analysis queue: it is short,
  // it belongs to a person waiting at the screen, and it must never displace a run.
  async proposal(request, context = {}) {
    requireCodexSnapshot(request?.inference);
    if (this.busy || this.active || this.closing) throw new HttpError(409, 'Сейчас выполняется запрос Codex. Повторите, когда очередь освободится.');
    if (request.temporary) {
      if (!context.directory || !context.alive) throw new HttpError(409,'Нет временного рабочего места.');
      this.busy=true;
      try { return await this.execute(context.user,context.analysis,request,'proposal',null,{...context,temporary:true}); }
      finally { this.busy=false; }
    }
    this.busy=true;
    const cwd = join(this.dir, 'jobs', 'proposal-' + randomUUID());
    try {
      if (!(await this.status()).connected) throw new HttpError(409, 'Общий Codex не подключён.');
      await mkdir(cwd, { recursive: true, mode: 0o700 });
      const schemaPath = join(cwd, 'schema.json');
      const requestInput = proposalRequest(request);
      await writeFile(schemaPath, JSON.stringify(requestInput.schema), { mode: 0o600 });
      const args = ['exec','--ignore-user-config','--ignore-rules','--ephemeral','--skip-git-repo-check','--sandbox','read-only','--json','--color','never','--output-schema',schemaPath,'-C',cwd,'-c','approval_policy="never"','-c','forced_login_method="chatgpt"','-c','cli_auth_credentials_store="file"','-c','web_search="disabled"'];
      for (const feature of disabled) args.push('--disable', feature);
      args.push('-');
      return await new Promise((resolve, reject) => {
        const child = spawn(this.binary, args, { cwd, env: this.env(), stdio: ['pipe','pipe','pipe'] });
        this.active={child,user:null,analysis:'proposal'};
        let output = '', errorText = '', exceeded = false;
        const timer = setTimeout(() => void stopChild(child), 3 * 60000); timer.unref();
        child.stdout.setEncoding('utf8').on('data', chunk => { if (exceeded) return; output += chunk; if (output.length > 512 * 1024) { exceeded = true; output = ''; void stopChild(child); } });
        child.stderr.setEncoding('utf8').on('data', chunk => { errorText = (errorText + chunk).slice(-4000); });
        child.stdin.on('error', () => {}); child.stdin.end(requestInput.prompt);
        child.on('error', () => { clearTimeout(timer); reject(new HttpError(503, 'Исполнитель Codex недоступен.')); });
        child.on('close', code => {
          clearTimeout(timer);this.active=null;
          if (exceeded || code !== 0) return reject(new HttpError(503, /limit|quota|usage/i.test(errorText + output) ? 'Лимит Codex. Повторите позже.' : 'Не удалось получить формулировку. Повторите позже.'));
          try {
            const events = output.split('\n').filter(Boolean).map(line => JSON.parse(line));
            const message = events.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message').at(-1);
            const answer = JSON.parse(message?.item.text || '{}');
            if (typeof answer.proposal !== 'string' || !answer.proposal.trim()) throw new Error('empty');
            resolve({ proposal: answer.proposal.slice(0, 15000), note: String(answer.note || '').slice(0, 2000), usage: events.find(e => e.type === 'turn.completed')?.usage ?? null });
          } catch { reject(new HttpError(503, 'Ответ исполнителя не удалось разобрать. Повторите позже.')); }
        });
      });
    } finally { try{await rm(cwd, { recursive: true, force: true });}finally{this.busy=false;} }
  }
  async organizationLookup(user, job, inn, alive, onEventSummary) {
    if(this.busy||this.active||this.closing)throw new HttpError(409,'Codex занят. Повторите позже или заполните вручную.');
    this.busy=true;
    try{return await this.execute(user,job,{inn},'organization',null,{temporary:true,directory:join(this.lookupRoot,'lookup-'+job),alive,onEventSummary});}
    finally{this.busy=false;}
  }
  async tick() {
    if (this.busy || this.closing) return; this.busy = true;
    try {
      const job = this.db.prepare("SELECT * FROM analyses WHERE status='queued' ORDER BY created LIMIT 1").get();
      const temporary = this.temporary?.next();
      if (temporary && (!job || temporary.queuedAt < job.created)) { await this.temporary.run(temporary); return; }
      if (!job) return;
      const snapshot = JSON.parse(job.snapshot); let primary = job.primary_result && JSON.parse(job.primary_result);
      const progressive = snapshot.analysisContractVersion === 'legal-v2' && job.progress;
      const stillActive = () => !this.closing && (progressive ? ['queued','qualification','primary','contract_risks','legal_modules','review'].includes(this.db.prepare('SELECT status FROM analyses WHERE id=?').get(job.id)?.status) : ['queued','primary','review'].includes(this.db.prepare('SELECT status FROM analyses WHERE id=?').get(job.id)?.status));
      const progressEvent = (event, status) => {
        if (!progressive) return;
        const before = JSON.parse(this.db.prepare('SELECT progress FROM analyses WHERE id=?').get(job.id).progress);
        const after = applyProgressEvent(before, event);
        this.db.prepare('UPDATE analyses SET progress=?,status=?,updated=? WHERE id=?').run(JSON.stringify(after), status, event.at, job.id);
      };
      const phase = async (name, status) => progressEvent({ id: `${job.id}:${name}:start:${randomUUID()}`, type:'phase_started', phase:name, at:now() }, status);
      const phaseResult = (name, output, status) => progressEvent({ id: `${job.id}:${name}:result:${randomUUID()}`, type:'phase_result', phase:name, output, at:now() }, status);
      const phaseFailed = (name, error) => {
        try {
          const at = now();
          progressEvent({ id: `${job.id}:${name}:failed:${randomUUID()}`, type:'phase_failed', phase:name, error:{ code:'MODEL_FAILED', message:error.message, retryable:true }, at }, 'error');
          this.db.prepare('UPDATE analyses SET error=? WHERE id=?').run(error.message, job.id);
        } catch { /* preserve original failure */ }
      };
      try {
        if (progressive && primary) {
          const seeded = JSON.parse(this.db.prepare('SELECT progress FROM analyses WHERE id=?').get(job.id).progress);
          if (seeded.phases.qualification.status === 'pending') {
            await phase('qualification','qualification');
            phaseResult('qualification', { qualifications: primary.qualifications || [] }, 'running');
            await phase('contract_risks','contract_risks');
            phaseResult('contract_risks', { qualifications: primary.qualifications || [], findings: primary.findings || [] }, 'running');
            await phase('legal_modules','legal_modules');
            const selected = new Set((primary.qualifications || []).flatMap(item => item.legalModules || []));
            const modules = (snapshot.legal?.modules || []).filter(module => selected.has(module.id));
            phaseResult('legal_modules', { qualifications: primary.qualifications || [], findings: primary.findings || [], legalModules: modules }, 'review');
          }
        }
        if (!primary) {
          if (progressive) {
            await phase('qualification','qualification');
            const qualification = await this.execute(job.user_id, job.id, snapshot, 'qualification', null, { preliminaryQualifications:null });
            if (!stillActive()) return;
            phaseResult('qualification', { qualifications: qualification.qualifications }, 'running');
            await phase('contract_risks','contract_risks');
            primary = await this.execute(job.user_id, job.id, snapshot, 'primary', null, { preliminaryQualifications: qualification.qualifications });
            if (!stillActive()) return;
            phaseResult('contract_risks', { qualifications: primary.qualifications, findings: primary.findings }, 'running');
            await phase('legal_modules','legal_modules');
            const selected = new Set(primary.qualifications.flatMap(item => item.legalModules));
            const modules = (snapshot.legal?.modules || []).filter(module => selected.has(module.id));
            phaseResult('legal_modules', { qualifications: primary.qualifications, findings: primary.findings, legalModules: modules }, 'review');
          } else {
            this.db.prepare("UPDATE analyses SET status='primary',updated=? WHERE id=?").run(now(), job.id);
            primary = await this.execute(job.user_id, job.id, snapshot, 'primary');
          }
          if (!stillActive()) return;
          this.db.prepare("UPDATE analyses SET primary_result=?,status='review',updated=? WHERE id=?").run(JSON.stringify(primary), now(), job.id);
        }
        if (!stillActive()) return;
        if (progressive) await phase('review','review');
        else this.db.prepare("UPDATE analyses SET status='review',updated=? WHERE id=?").run(now(), job.id);
        const reviewed = await this.execute(job.user_id, job.id, snapshot, 'review', primary);
        if (!stillActive()) return;
        if (progressive) {
          const after = new Map(reviewed.findings.map(item => [item.id, item]));
          const decisions = primary.findings.map(item => {
            const next = after.get(item.id);
            if (!next) return { id:item.id, verdict:'rejected', reason:'Отклонено ревьюером.' };
            const changed = next.review === 'corrected';
            return { id:item.id, verdict:changed?'corrected':'confirmed', reason:changed?'Уточнено ревьюером.':'Подтверждено ревьюером.', ...(changed?{patch:next}:{}) };
          });
          phaseResult('review', { findings: reviewed.findings, decisions }, 'awaiting_finalization');
          progressEvent({ id:`${job.id}:final:${randomUUID()}`, type:'analysis_finalized', at:now() }, 'complete');
        }
        this.db.prepare("UPDATE analyses SET review_result=?,status='complete',error=NULL,updated=? WHERE id=?").run(JSON.stringify(reviewed), now(), job.id);
        audit(this.db, job.user_id, job.contract_id, 'Анализ и ревью завершены', job.id);
      } catch (e) {
        if (stillActive()) {
          if (progressive) {
            const current = this.db.prepare('SELECT progress FROM analyses WHERE id=?').get(job.id).progress;
            const state = JSON.parse(current); const running = Object.entries(state.phases).find(([, value]) => value.status === 'running')?.[0];
            if (running) phaseFailed(running, e);
            else this.db.prepare("UPDATE analyses SET status='error',error=?,updated=? WHERE id=?").run(e.message, now(), job.id);
          } else this.db.prepare("UPDATE analyses SET status='error',error=?,updated=? WHERE id=?").run(e.message, now(), job.id);
        }
      }
    } finally { this.busy = false; }
  }
  cancel(user, analysis) {
    if (this.active?.user === user && this.active.analysis === analysis) return stopChild(this.active.child);
    return Promise.resolve();
  }
  async stop() {
    this.closing = true;
    await Promise.all([stopChild(this.active?.child), stopChild(this.loginState?.child)]);
  }
}
