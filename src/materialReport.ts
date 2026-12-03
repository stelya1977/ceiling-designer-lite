import {reportMoney as money,reportDate as date,reportTable as table,reportNote as note} from './reportPrint'
export type MaterialLine={key:string;label:string;unit:string;quantity:number;cents:number|null;consumable?:boolean}
export type MaterialReportData={fabric:{key:string;label:string;quantity:number}[];fabricInvoice:number|null;hasFabric:boolean;items:MaterialLine[];stale:boolean}
export type MaterialObject={id:string;client:string;day:string;data?:MaterialReportData;warnings?:string[]}
export type WarehouseLine=MaterialLine&{kind:'issue'|'return'}
const round=(n:number)=>Math.round(n*1e6)/1e6
const qty=(n:number)=>n.toLocaleString('uk-UA',{maximumFractionDigits:3})
export function groupMaterialLines(lines:MaterialLine[]){
 const groups=new Map<string,{label:string;unit:string;quantity:number;knownCents:number;missing:number}>()
 for(const line of lines){const key=JSON.stringify([line.key,line.label,line.unit]),r=groups.get(key)||{label:line.label,unit:line.unit,quantity:0,knownCents:0,missing:0};r.quantity=round(r.quantity+line.quantity);if(line.cents===null)r.missing++;else r.knownCents+=line.cents;groups.set(key,r)}
 return [...groups.values()].sort((a,b)=>a.label.localeCompare(b.label,'uk')||a.unit.localeCompare(b.unit,'uk'))
}
export function detailedMaterials(objects:MaterialObject[]){
 const fabric=groupMaterialLines(objects.flatMap(o=>(o.data?.fabric||[]).map(n=>({...n,unit:'м²',cents:null}))))
 const components=groupMaterialLines(objects.flatMap(o=>o.data?.items.filter(x=>!x.consumable)||[]))
 const consumables=groupMaterialLines(objects.flatMap(o=>o.data?.items.filter(x=>x.consumable)||[]))
 const fabricInvoice=objects.reduce((n,o)=>n+(o.data?.fabricInvoice??0),0),missingInvoices=objects.filter(o=>o.data?.hasFabric&&o.data.fabricInvoice===null).length
 const missingObjects=objects.filter(o=>!o.data||o.data.stale||!!o.warnings?.length).length
 const materialCents=[...components,...consumables].reduce((n,r)=>n+r.knownCents,0)+fabricInvoice
 return {fabric,components,consumables,area:round(fabric.reduce((n,r)=>n+r.quantity,0)),fabricInvoice,missingInvoices,missingObjects,materialCents,missingPrices:[...components,...consumables].reduce((n,r)=>n+r.missing,0)}
}
export function materialReportBody(objects:MaterialObject[],warehouse:WarehouseLine[],from:string,to:string,synced:boolean,unknownDates=0){
 const s=detailedMaterials(objects),row=(r:ReturnType<typeof groupMaterialLines>[number])=>[r.label,qty(r.quantity),r.unit,money(r.knownCents)+(r.missing?' (неповна)':'')]
 const columns=['Матеріал','Кількість','Од.','Відома собівартість']
 const issues=groupMaterialLines(warehouse.filter(r=>r.kind==='issue')),returns=groupMaterialLines(warehouse.filter(r=>r.kind==='return'))
 const net=groupMaterialLines(warehouse.map(r=>({...r,quantity:r.kind==='return'?-r.quantity:r.quantity,cents:r.cents===null?null:r.kind==='return'?-r.cents:r.cents})))
 return note('Період: '+date(from)+' — '+date(to)+' · Завершено об’єктів: '+objects.length+(synced?'':' · Увага: дані не синхронізовані.'))+
 table('Полотна',['Назва','Площа, м²'],[...s.fabric.map(r=>[r.label,qty(r.quantity)]),['Разом',qty(s.area)]])+
 table('Вартість виготовлення полотен',['Об’єкт','Дата завершення','Площа, м²','Рахунок виробника'],[...objects.filter(o=>o.data?.hasFabric).map(o=>[o.client||o.id,date(o.day),qty((o.data?.fabric||[]).reduce((n,r)=>n+r.quantity,0)),money(o.data?.fabricInvoice)]),['Разом відома сума','','',money(s.fabricInvoice)+(s.missingInvoices?' (неповна)':'')]])+
 note('Площа — за геометрією кімнат із полотном, не фактичний розкрій рулону. Рахунок виробника враховано один раз на об’єкт.')+
 table('Комплектуючі',columns,s.components.map(row))+
 table('Розхідні матеріали',columns,s.consumables.map(row))+
 table('Підсумок матеріалів',['Показник','Сума'],[['Полотна (відомі рахунки)',money(s.fabricInvoice)],['Комплектуючі',money(s.components.reduce((n,r)=>n+r.knownCents,0))],['Розхідні матеріали',money(s.consumables.reduce((n,r)=>n+r.knownCents,0))],['Разом відома собівартість',money(s.materialCents)]])+
 note('Кількість і собівартість розраховані за завершеними у вибраному періоді об’єктами. Профілі — з урахуванням цілих планок; розхідники — за нормами або ручними кількостями. Зафіксовані ціни збережені, інші — з поточного каталогу. Це не підтвердження фактичного списання.')+
 (s.missingInvoices||s.missingPrices||s.missingObjects?note('Увага: відсутні рахунки полотен — '+s.missingInvoices+'; позиції без закупівельної ціни — '+s.missingPrices+'; об’єкти з неповними або застарілими даними — '+s.missingObjects+'. Підсумок неповний.'):'')+
 (s.missingObjects?table('Об’єкти, які потрібно перевірити',['Об’єкт','Примітка'],objects.filter(o=>!o.data||o.data.stale||!!o.warnings?.length).map(o=>[o.client||o.id,[...(!o.data?['Немає розрахунку']:[]),...(o.data?.stale?['Застаріла фіксація']:[]),...(o.warnings||[])].join('; ')])):'')+
 table('Фактичні видачі зі складу за датою операції',columns,issues.map(row))+
 table('Фактичні повернення на склад за датою операції',columns,returns.map(row))+
 table('Фактичні видачі мінус повернення',columns,net.map(row))+
 note('Складські операції відображено за датою видачі або повернення, незалежно від дати завершення об’єкта. Вони не додаються до розрахункової собівартості повторно. '+(warehouse.length?'':'За цей період немає зареєстрованих видач або повернень; це не означає, що матеріали не використовувалися. ')+(unknownDates?'Операції без дати: '+unknownDates+'.':''))
}
