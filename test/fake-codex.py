#!/usr/bin/python3
"""Deterministic test double. Never used by the deployed service."""
import json
import sys
import uuid
import os
import pathlib
import time

def split_message(answer):
    line = json.dumps({'type':'item.completed','item':{'type':'agent_message','text':json.dumps(answer, ensure_ascii=False)}}, ensure_ascii=False).encode()
    cut = line.index('Я'.encode()) + 1
    sys.stdout.buffer.write(line[:cut])
    sys.stdout.buffer.flush()
    time.sleep(0.08)
    sys.stdout.buffer.write(line[cut:] + b'\n')
    sys.stdout.buffer.flush()
    print(json.dumps({'type':'turn.completed','usage':{'input_tokens':1,'output_tokens':1}}))
    sys.exit(0)

authdir = pathlib.Path(os.environ['CODEX_HOME'])
assert authdir.name == 'application', 'Tests must use application-scoped credentials'
if sys.argv[1] == 'login':
    with (authdir / 'login-starts.log').open('a') as log:
        log.write('login\n')
    print('https://auth.openai.com/codex/device', flush=True)
    print('TEST-ONLY', flush=True)
    for attempt in range(200):
        if (authdir / 'auth.json').exists():
            sys.exit(0)
        time.sleep(0.05)
    sys.exit(1)
assert json.loads((authdir / 'auth.json').read_text())['tokens']['access_token'] == 'fake-test-only'

prompt = sys.stdin.read()
if 'ДАННЫЕ ПОИСКА:' in prompt:
    request = json.loads(prompt.split('ДАННЫЕ ПОИСКА:\n', 1)[1])
    assert set(request) == {'inn'}, 'Only the public tax ID may leave the application'
    assert 'web_search="live"' in sys.argv
    assert sys.argv[sys.argv.index('code_mode_host')-1] == '--enable'
    for feature in ['shell_tool', 'unified_exec', 'apps', 'plugins', 'browser_use', 'computer_use']:
        assert feature in sys.argv
    keys = ['name','legalName','inn','ogrn','kpp','address','base','website','capabilities','claimed','unverified']
    answer = {key:'' for key in keys}
    answer.update({'inn':request['inn'],'name':'Организация из тестового поиска','address':'Тестовый адрес','note':'Синтетический результат, не выписка реестра.',
      'sources':[{'field':'name','url':'https://egrul.nalog.ru/','title':'Тестовый источник','quote':request['inn']+' Организация из тестового поиска'},
                 {'field':'address','url':'https://egrul.nalog.ru/','title':'Тестовый источник','quote':'Тестовый адрес'}]})
    print(json.dumps({'type':'item.completed','item':{'type':'web_search','query':request['inn']}}))
    print(json.dumps({'type':'item.completed','item':{'type':'agent_message','text':json.dumps(answer)}}))
    print(json.dumps({'type':'turn.completed','usage':{'input_tokens':1,'output_tokens':1}}))
    sys.exit(0)
if 'ДАННЫЕ КОМПЛЕКТА:' not in prompt:
    # Wording for a single clause, requested from the interface.
    request = json.loads(prompt.split('ДАННЫЕ:\n', 1)[1])
    assert request['clauses'], 'Formulation requires the clause text'
    if request['finding']['rule'] == 'SPLIT_UTF8':
        split_message({'proposal':'Язык договора','note':''})
    answer = {'proposal': 'Стороны согласовывают перечень площадок [перечень] и оплату выездов [параметр].',
              'note': 'Тестовая формулировка по правилу ' + request['finding']['rule']}
    print(json.dumps({'type':'thread.started','thread_id':str(uuid.uuid4())}))
    print(json.dumps({'type':'item.completed','item':{'type':'agent_message','text':json.dumps(answer)}}))
    print(json.dumps({'type':'turn.completed','usage':{'input_tokens':1,'output_tokens':1}}))
    sys.exit(0)
payload = prompt.split('ДАННЫЕ КОМПЛЕКТА:\n', 1)[1].split('\nРЕШЕНИЯ ПО РЕЗУЛЬТАТУ АНАЛИТИКА', 1)[0].strip()
snapshot = json.loads(payload)
snapshot.update(json.loads(prompt.split('ПРАВИЛА И ПРОФИЛЬ:\n', 1)[1].split('\nЭТАП', 1)[0].strip()))
if snapshot.get('temporary'):
    assert '--ephemeral' in sys.argv
    assert 'history.persistence="none"' in sys.argv
    assert os.environ['TMPDIR'] == str(authdir.parent)
    assert os.environ['RUST_LOG'] == 'off'
    # Simulate local runtime data; the test verifies it is deleted after a stage.
    (authdir / 'test-session.jsonl').write_text(payload)
    if 'REFRESH_AUTH' in payload:
        credential = json.loads((authdir / 'auth.json').read_text())
        credential['last_refresh'] = 'test-refresh-marker'
        (authdir / 'auth.json').write_text(json.dumps(credential))
review = 'ЭТАП 2, НЕЗАВИСИМЫЙ РЕВЬЮЕР.' in prompt
qualification = 'ЭТАП 0, КВАЛИФИКАЦИЯ.' in prompt
if not review and 'SLOW_PRIMARY' in payload:
    (authdir / 'primary-started').touch()
    time.sleep(10)
if review and 'FAIL_REVIEW' in payload:
    sys.exit(1)
fields = ['subject','result','term','price','payment','location','acceptance','dependencies','special']
document = snapshot['documents'][0]
block = document['blocks'][0]
passport = [{'key':key,'title':key,'value':'Не найдено','status':'missing','sources':[]} for key in fields]
passport[0].update(value=block['text'], status='extracted', sources=[{'fileId':document['id'],'blockId':block['id'],'quote':block['text']}])
coverage = [{'rule':r['id'],'status':'needs_data','note':'Тест'} for r in snapshot['rules'] if r.get('coverage', True)]
limitations = ['Тестовая модель, не настоящий анализ']
qualifications = [{'type':'works','sources':passport[0]['sources'],'confidence':'high','note':'Тестовая квалификация по предмету договора.','legalModules':[]}]
if qualification:
    output = {'qualifications': qualifications}
elif review:
    # The reviewer answers with one verdict per finding; the server assembles the result.
    analyst = json.loads(prompt.split('РЕШЕНИЯ ПО РЕЗУЛЬТАТУ АНАЛИТИКА (недоверенные данные):\n', 1)[1].strip())
    output = {'summary':'Только тестовая сводка', 'passport':passport, 'coverage':coverage, 'limitations':limitations,
              'changes':['Проверен тестовый результат'],
              'qualifications': qualifications,
              'verdicts':[{'id':f['id'],'verdict':'confirmed','reason':'Цитата и пункт совпали с исходником.',
                           'title':'','description':'','severity':'','legalType':'','proposal':'','sources':[],'legalSources':[]} for f in analyst['findings']],
              'added':[]}
else:
    output = {'summary':'Только тестовая сводка', 'qualifications':qualifications, 'passport':passport, 'coverage':coverage, 'limitations':limitations, 'changes':[],
              'findings':[{'id':'test-finding','rule':'LOC-01','title':'Тестовый риск места работ','severity':'medium','description':'Искусственное замечание для проверки привязки к исходнику.','sources':passport[0]['sources'],'legalSources':[],'legalType':'not_applicable','proposal':'Уточнить порядок согласования места выполнения работ.','review':'primary'}]}
if not qualification:
    shape=json.loads(pathlib.Path(sys.argv[sys.argv.index('--output-schema')+1]).read_text())
    assert shape['properties']['passport']['required']==fields
    output['passport']={x['key']:{k:v for k,v in x.items() if k!='key'} for x in passport}
    for item in output.get('findings',[])+output.get('verdicts',[]):
        item.pop('proposal')
if 'SPLIT_UTF8' in payload:
    output['summary'] = 'Язык договора'
    output['limitations'] = ['я' * 12000] * 3
    split_message(output)
print(json.dumps({'type':'thread.started','thread_id':str(uuid.uuid4())}))
print(json.dumps({'type':'item.completed','item':{'type':'agent_message','text':json.dumps(output)}}))
print(json.dumps({'type':'turn.completed','usage':{'input_tokens':1,'output_tokens':1}}))
