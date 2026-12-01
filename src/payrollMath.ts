export type PayrollRule={prefix:string;mode:'exclude'|'fixed';rate:number;key?:string}
export type PayrollOption={key:string;label:string;unit:string;category:string}
export type PayrollLine={label:string;quantity:number;unit:string;amount:number;payrollKey?:string}
export type PayrollEstimate={total:number;lines:PayrollLine[]}
// Import template only; these text aliases are never active payroll rules.
const legacyDefaults:PayrollRule[]=[
 {prefix:'Блоки живлення',mode:'exclude',rate:0},{prefix:'Блок живлення',mode:'exclude',rate:0},
 ...['Кріплення та встановлення світильників','Монтаж світильників','Встановлення світильників','Монтаж точкових світильників','Кріплення під точкові світильники','Монтаж люстри','Монтаж люстр','Кріплення під люстру','Кріплення та встановлення люстри','Кріплення та встановлення точкових світильників','Встановлення люстри','Встановлення точкових світильників'].map(prefix=>({prefix,mode:'fixed' as const,rate:300}))
]
export const cents=(n:number)=>Math.round((n+Number.EPSILON)*100)
export function jobAmounts(e:PayrollEstimate,rules:PayrollRule[]){
 if(!Number.isFinite(e.total)||e.total<0)throw new Error('Некоректна сума кошторису')
 let excluded=0,fixed=0;const matches:{label:string;amount:number;fixed:number}[]=[]
 if(!validRules(rules))throw new Error('Спочатку збережи правила за каталогом.')
 const keyed=new Map(rules.map(r=>[r.key!,r]))
 for(const row of e.lines){if(!Number.isFinite(row.amount)||row.amount<0||!Number.isFinite(row.quantity)||row.quantity<0)throw new Error(`Некоректна позиція: ${row.label}`);const rule=row.payrollKey?keyed.get(row.payrollKey):undefined;if(!rule)continue
  if(rule.mode==='fixed'&&(row.unit!=='шт.'&&row.unit!=='шт'))throw new Error(`Фіксований тариф «${row.label}» потребує одиниці «шт.»`)
  const add=rule.mode==='fixed'?cents(row.quantity*rule.rate):0;excluded+=cents(row.amount);fixed+=add;matches.push({label:row.label,amount:row.amount,fixed:add/100})
 }
 return {base_cents:Math.max(0,cents(e.total)-excluded),fixed_cents:fixed,matches}
}
export function workerAmounts(base:number,fixed:number,team:string[],worker:string,rate:number,workedDays:number,totalDays:number){
 const sorted=[...new Set(team)].sort(),index=sorted.indexOf(worker);if(index<0||!sorted.length)throw new Error('Не знайдено учасника монтажу')
 if(!Number.isFinite(rate)||rate<0||rate>100)throw new Error('Некоректний відсоток')
 if(!Number.isSafeInteger(workedDays)||!Number.isSafeInteger(totalDays)||workedDays<1||totalDays<workedDays)throw new Error('Перевір дні участі в табелі об’єкта')
 return {percent_cents:Math.round(base*rate/100*workedDays/totalDays),share_cents:Math.floor(fixed/sorted.length)+(index<fixed%sorted.length?1:0)}
}

const norm=(s:string)=>s.trim().toLocaleLowerCase('uk-UA')
export function legacyRuleFamily(prefix:string){
 const p=norm(prefix)
 if(['блок живлення','блоки живлення'].includes(p))return 'Блоки живлення'
 if(['монтаж люстри','монтаж люстр','кріплення під люстру','кріплення та встановлення люстри','встановлення люстри','кріплення люстр','кріплення люстри'].includes(p))return 'Кріплення люстр'
 if(['монтаж точкових світильників','кріплення під точкові світильники','кріплення та встановлення точкових світильників','встановлення точкових світильників','кріплення точкових світильників','кріплення точкових'].includes(p))return 'Кріплення точкових світильників'
 if(['кріплення та встановлення світильників','монтаж світильників','встановлення світильників'].includes(p))return 'Встановлення світильників'
 return prefix.trim()
}
export function ruleIdentity(r:PayrollRule){return r.key||''}
export function validRules(rules:PayrollRule[]){return rules.every(r=>!!r.key&&r.prefix.trim()&&['exclude','fixed'].includes(r.mode)&&Number.isFinite(r.rate)&&r.rate>=0)&&new Set(rules.map(ruleIdentity)).size===rules.length}
export function catalogPayrollOptions(catalog:readonly {id:string;name:string;unit:string;category:string}[]):PayrollOption[]{
 return [...catalog.map(v=>({key:'catalog:'+v.id,label:v.name,unit:v.unit,category:v.category==='LED-профілі'?'Освітлення основне':v.category})),
 {key:'extra:power',label:'Блоки живлення (всі профілі)',unit:'шт.',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:grille',label:'Магнітні решітки',unit:'шт.',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:corner',label:'Кути профілів',unit:'шт.',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:led',label:'LED-підсвітка',unit:'м',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:curve',label:'Заокруглення',unit:'м',category:'Додаткові роботи та комплектуючі'}]
}

export function effectiveOptionRule(option:PayrollOption,rules:PayrollRule[]):PayrollRule|undefined{
 return rules.find(r=>r.key===option.key)
}
const sameTariff=(a:PayrollRule,b:PayrollRule)=>a.mode===b.mode&&(a.mode==='exclude'||a.rate===b.rate)
// One-time transfer; only real catalog IDs or actual estimate accessory keys survive.
// Never silently choose a tariff when several historical values conflict.
export function migrateCatalogRules(rules:PayrollRule[],options:PayrollOption[]){
 const result=rules.filter(r=>r.key).map(r=>({...r}))
 const old=rules.filter(r=>!r.key&&r.prefix.trim())
 const used=new Set<PayrollRule>(),conflicts:string[]=[]
 for(const o of options){
  if(result.some(r=>r.key===o.key))continue
  const family=legacyRuleFamily(o.key==='extra:power'?'Блоки живлення':o.label)
  const aliases=old.filter(r=>norm(legacyRuleFamily(r.prefix))===norm(family))
  const direct=old.filter(r=>norm(o.label).startsWith(norm(r.prefix))).sort((a,b)=>norm(b.prefix).length-norm(a.prefix).length)
  // Prefer exact/longest direct match for actual catalog positions; accessory
  // variants are merged only when the stored rates agree.
  const candidates=o.key==='extra:power'?aliases:direct.length?direct.filter(r=>norm(r.prefix).length===norm(direct[0].prefix).length):aliases
  const first=candidates[0]
  if(!first)continue
  if(!candidates.every(r=>sameTariff(first,r))||first.mode==='fixed'&&!['шт.','шт'].includes(o.unit)){
   conflicts.push(o.label);continue
  }
  candidates.forEach(r=>used.add(r))
  result.push({key:o.key,prefix:o.label,mode:first.mode,rate:first.mode==='exclude'?0:first.rate})
 }
 // Known redundant factory aliases need no separate review. Custom unmatched
 // values are explicitly reported; never persist the transfer without approval.
 const unmatched=old.filter(r=>!used.has(r)&&!legacyDefaults.some(d=>norm(d.prefix)===norm(r.prefix)&&sameTariff(d,r))).map(r=>r.prefix)
 return {rules:result,conflicts:[...new Set(conflicts)],unmatched:[...new Set(unmatched)]}
}
export function defaultCatalogRules(options:PayrollOption[]){return migrateCatalogRules(legacyDefaults,options).rules}
