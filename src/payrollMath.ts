export type PayrollRule={prefix:string;mode:'exclude'|'fixed';rate:number;key?:string}
export type PayrollOption={key:string;label:string;unit:string;category:string}
export type PayrollLine={label:string;quantity:number;unit:string;amount:number;payrollKey?:string}
export type PayrollEstimate={total:number;lines:PayrollLine[]}
export const defaultRules:PayrollRule[]=[
 {prefix:'Блоки живлення',mode:'exclude',rate:0},{prefix:'Блок живлення',mode:'exclude',rate:0},
 ...['Кріплення та встановлення світильників','Монтаж світильників','Встановлення світильників','Монтаж точкових світильників','Кріплення під точкові світильники','Монтаж люстри','Монтаж люстр','Кріплення під люстру','Кріплення та встановлення люстри','Кріплення та встановлення точкових світильників','Встановлення люстри','Встановлення точкових світильників'].map(prefix=>({prefix,mode:'fixed' as const,rate:300}))
]
export const cents=(n:number)=>Math.round((n+Number.EPSILON)*100)
export function jobAmounts(e:PayrollEstimate,rules:PayrollRule[]){
 if(!Number.isFinite(e.total)||e.total<0)throw new Error('Некоректна сума кошторису')
 let excluded=0,fixed=0;const matches:{label:string;amount:number;fixed:number}[]=[]
 const keyed=new Map(rules.filter(r=>r.key).map(r=>[r.key!,r]))
 const normalized=rules.filter(r=>!r.key&&r.prefix.trim()).map(r=>({...r,key:r.prefix.trim().toLocaleLowerCase('uk-UA')})).sort((a,b)=>b.key.length-a.key.length)
 for(const row of e.lines){if(!Number.isFinite(row.amount)||row.amount<0||!Number.isFinite(row.quantity)||row.quantity<0)throw new Error(`Некоректна позиція: ${row.label}`);const rule=(row.payrollKey?keyed.get(row.payrollKey):undefined)||normalized.find(r=>row.label.trim().toLocaleLowerCase('uk-UA').startsWith(r.key));if(!rule)continue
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
export function legacyRuleGroups(rules:PayrollRule[]){
 const groups=new Map<string,{label:string;rule:PayrollRule;indices:number[];prefixes:string[]}>()
 rules.forEach((r,i)=>{if(r.key)return;const label=legacyRuleFamily(r.prefix),k=JSON.stringify([norm(label),r.mode,r.rate]);const old=groups.get(k);if(old){old.indices.push(i);old.prefixes.push(r.prefix)}else groups.set(k,{label,rule:r,indices:[i],prefixes:[r.prefix]})})
 return [...groups.values()]
}
export function ruleIdentity(r:PayrollRule){return r.key?'id:'+r.key:'text:'+norm(r.prefix)}
export function validRules(rules:PayrollRule[]){return rules.every(r=>r.prefix.trim()&&Number.isFinite(r.rate)&&r.rate>=0)&&new Set(rules.map(ruleIdentity)).size===rules.length}
export function catalogPayrollOptions(catalog:readonly {id:string;name:string;unit:string;category:string}[]):PayrollOption[]{
 return [...catalog.map(v=>({key:'catalog:'+v.id,label:v.name,unit:v.unit,category:v.category==='LED-профілі'?'Освітлення основне':v.category})),
 {key:'extra:power',label:'Блоки живлення (всі профілі)',unit:'шт.',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:grille',label:'Магнітні решітки',unit:'шт.',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:corner',label:'Кути профілів',unit:'шт.',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:led',label:'LED-підсвітка',unit:'м',category:'Додаткові роботи та комплектуючі'},
 {key:'extra:curve',label:'Заокруглення',unit:'м',category:'Додаткові роботи та комплектуючі'}]
}

// For the editor, display the rule which actually applies to the current catalog name.
// Do not migrate ambiguous historical names into a different catalog item automatically.
export function effectiveOptionRule(option:PayrollOption,rules:PayrollRule[]):PayrollRule|undefined{
 const explicit=rules.find(r=>r.key===option.key)
 if(explicit)return explicit
 const labels=option.key==='extra:power'?['Блоки живлення','Блок живлення']:option.key==='extra:corner'?['Кути профілів']:option.key==='extra:led'?['LED-підсвітка']: [option.label]
 const legacy=rules.filter(r=>!r.key&&r.prefix.trim()).sort((a,b)=>norm(b.prefix).length-norm(a.prefix).length)
 const matches=labels.map(label=>legacy.find(r=>norm(label).startsWith(norm(r.prefix))))
 const first=matches[0]
 return first&&matches.every(r=>r&&r.mode===first.mode&&r.rate===first.rate)?first:undefined
}
