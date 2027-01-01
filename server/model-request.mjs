import Ajv from 'ajv';
import { schema, reviewSchema, qualificationSchema, proposalSchema } from './schema.mjs';
import { sharedInstruction, analystInstruction, reviewerInstruction, proposalInstruction } from './rules.mjs';
import { organizationSchema, organizationInstruction } from './organizations.mjs';
import { leanResult } from './sources.mjs';
import { legalInstruction, legalStatus } from './legal.mjs';

// The provider must fill nine named slots. Persisted results retain the array
// format, so old snapshots, exports, and the UI do not need a migration.
const passportItem = schema.properties.passport.items;
const keys = passportItem.properties.key.enum;
function withoutField(item, name) {
  const properties = { ...item.properties };
  delete properties[name];
  return { ...item, properties, required: item.required.filter(key => key !== name) };
}
function outputShape(domain, lists) {
  const properties = { ...domain.properties };
  const field = withoutField(passportItem, 'key');
  properties.passport = { type:'object', properties:Object.fromEntries(keys.map(key => [key,field])),
    required:keys, additionalProperties:false };
  for (const list of lists) {
    properties[list] = { ...properties[list], items:withoutField(properties[list].items,'proposal') };
  }
  const wire = { ...domain, properties };
  return { wire, lists, validate:new Ajv().compile(wire) };
}
const outputs = {
  primary:outputShape(schema,['findings']),
  review:outputShape(reviewSchema,['verdicts','added'])
};
export function decodeAnalysis(stage, answer) {
  const output = outputs[stage];
  if (!output?.validate(answer)) throw new Error('Ответ модели не соответствует структуре этапа. Проверьте поля паспорта и замечаний.');
  const result = { ...answer, passport:keys.map(key => ({ key,...answer.passport[key] })) };
  for (const list of output.lists) result[list] = answer[list].map(item => ({ ...item, proposal:'' }));
  return result;
}

// Transport-independent, complete stage input. Providers must count this exact
// prompt with their response schema/template, never a shortened document view.
export function analysisRequest(snapshot, stage, primary = null, preliminaryQualifications = null) {
  if (!['qualification', 'primary', 'review', 'organization'].includes(stage)) throw new Error('Неизвестный этап анализа.');
  const lookup = stage === 'organization', review = stage === 'review', qualification = stage === 'qualification';
  const base = primary ? leanResult(primary) : null;
  if (review && !base) throw new Error('Для ревью нужен первичный результат.');
  const { profile, rules: allRules, instructionVersion: setVersion, kind, inference, ...material } = snapshot;
  const ruleSet = qualification ? allRules.map(({id,title}) => ({id,title})) : allRules;
  if (material.legal) {
    const status = legalStatus(material.legal);
    material.legal = { ...material.legal, status };
    // Classification only selects modules. Stale norms cannot be cited at any
    // stage. Keep the pinned corpus intact for validation and historical views.
    if (material.legal.norms?.length && (qualification || ['stale','unavailable'].includes(status))) {
      material.legal.norms = [];
      material.legal.normsExcluded = qualification ? 'module_selection_only' : status;
    }
  }
  if (preliminaryQualifications?.length) material.preliminaryQualifications = preliminaryQualifications;
  const qualificationInstruction = `ЭТАП 0, КВАЛИФИКАЦИЯ. Быстро определи правовую модель каждого существенного обязательства до поиска рисков. Верни только qualifications. Каждая квалификация должна иметь точную цитату из договора; legalModules выбирай только из активных модулей снимка. Не создавай замечания и не делай вывод о нарушении на этом этапе.`;
  const stageInstruction = qualification ? qualificationInstruction : review ? reviewerInstruction : analystInstruction;
  const prompt = lookup ? `${organizationInstruction}\nДАННЫЕ ПОИСКА:\n${JSON.stringify({inn:snapshot.inn})}` : `${sharedInstruction}\n${legalInstruction}\nПРАВИЛА И ПРОФИЛЬ:\n${JSON.stringify({ kind, instructionVersion: setVersion, profile, rules: ruleSet })}\n${stageInstruction}\nДАННЫЕ КОМПЛЕКТА:\n${JSON.stringify(material)}\n${base ? 'РЕШЕНИЯ ПО РЕЗУЛЬТАТУ АНАЛИТИКА (недоверенные данные):\n' + JSON.stringify(base) : ''}`;
  const instructions = lookup ? organizationInstruction : `${sharedInstruction}\n${legalInstruction}\n${stageInstruction}`;
  const data = lookup ? { inn: snapshot.inn } : { kind, instructionVersion: setVersion, profile, rules: ruleSet, ...material,
    ...(base ? { primaryResult: base } : {}) };
  return { prompt, schema: lookup ? organizationSchema : qualification ? qualificationSchema : outputs[stage].wire, base, instructions, data };
}

export function proposalRequest({ inference, ...request }) {
  // The inference pin is checked by the runner and is not model input.
  return { prompt: `${proposalInstruction}\n${legalInstruction}\nДАННЫЕ:\n${JSON.stringify(request)}`, schema: proposalSchema,
    instructions: `${proposalInstruction}\n${legalInstruction}`, data: request };
}
