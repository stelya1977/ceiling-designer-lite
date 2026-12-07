import type {Consumable} from './consumables'
import type {WarehouseData} from './warehouse'
export type Category = 'Полотна' | 'Профілі' | 'Карнизи' | 'Освітлення основне' | 'Інше'
export type CatalogCategory = Category | 'LED-профілі'
export type Unit = 'м' | 'шт.' | 'м²'
export type PurchasePrices = { purchasePrice?: string; cornerPurchasePrice?: string; ledPurchasePrice?: string; powerPurchasePrice?: string; grillePurchasePrice?: string }
export type CatalogItem = PurchasePrices & { curvePrice?: string; consumables?: Consumable[]; warehouse?: WarehouseData; id: string; category: CatalogCategory; name: string; price: string; unit: Unit; stockLength: string; cornerPrice: string; freeCorners: string; description: string; billStock?: boolean; ledPrice?: string; powerPrice?: string; grillePrice?: string }
export type Selection = { id: string; item: CatalogItem; quantity: string; corners: string; color: 'white'|'black'; ledEnabled: boolean; ledLength: string; ledColor: string; includedLedDisabled?: boolean; includedLedLength?: string; power: string; grilles: string }
export type RoomPricing = { fabric: CatalogItem | null; standard: CatalogItem; insert: CatalogItem; insertColor: 'white'|'black'; insertOverride: string; standardCorners: string; cornerMode?: 'auto'|'manual'; items: Selection[] }
export const categories: Category[] = ['Полотна', 'Профілі', 'Карнизи', 'Освітлення основне', 'Інше']
export const categoryOf = (item: CatalogItem): Category => item.category === 'LED-профілі' ? 'Освітлення основне' : item.category
export const num = (value: unknown) => { const n = Number(String(value ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0 }
const item = (id: string, category: Category, name: string, price: string, unit: Unit, extra: Partial<CatalogItem> = {}): CatalogItem => ({id, category, name, price, unit, stockLength:'',cornerPrice:'0',freeCorners:'0',description:'',...extra})
export const baseItems = [item('fabric-msd','Полотна','Полотно MSD Premium','700','м²'), item('standard-profile','Профілі','Стандартний профіль','0','м',{cornerPrice:'400',freeCorners:'4',curvePrice:'500'}), item('decorative-insert','Інше','Декоративна вставка','100','м')]
const defaults: Record<string, Partial<CatalogItem>> = {
  'alutat-fly': {billStock:true, powerPrice:'1000',grillePrice:'900'},
  'shadow-ud': {billStock:false},
  'alutat-sk30': {billStock:true,ledPrice:'250',powerPrice:'600',grillePrice:'900'},
  'fn27': {billStock:true,powerPrice:'1000',grillePrice:'900'},
}
export function effectiveCatalog(raw: CatalogItem[]): CatalogItem[] {
  const list: CatalogItem[] = raw.map(v => ({...defaults[v.id],...v,category:categoryOf(v)}))
  for (const v of baseItems) if (!list.some(x => x.id === v.id)) list.push({...v})
  return list
}
// Owner-only purchase prices stay in the catalog in this release, not sales snapshots.
export function snapshot(item: CatalogItem): CatalogItem {
  const { purchasePrice, cornerPurchasePrice, ledPurchasePrice, powerPurchasePrice, grillePurchasePrice, consumables, warehouse, ...sales } = item
  return {...sales,category:categoryOf(item)}
}
export const CUSTOM_FABRIC_ID='room-fabric-custom'
// A room-specific fabric is a sales snapshot, not an automatically added catalog/warehouse item.
export function newCustomFabric(price:string):CatalogItem {
  return item(CUSTOM_FABRIC_ID,'Полотна','Інша плівка',price,'м²')
}
export function newPricing(catalog: CatalogItem[]): RoomPricing {
  const get = (id: string) => snapshot(catalog.find(v=>v.id===id) || baseItems.find(v=>v.id===id)!)
  return {fabric:get('fabric-msd'),standard:get('standard-profile'),insert:get('decorative-insert'),insertColor:'white',insertOverride:'',standardCorners:'4',cornerMode:'auto',items:[]}
}
export function newSelection(v: CatalogItem, id: string): Selection {
  return {id,item:snapshot(v),quantity:v.unit==='шт.'?'1':'',corners:'0',color:'white',ledEnabled:false,ledLength:'',ledColor:'Тепле 3000K',power:'0',grilles:'0'}
}
// FLY and FN-27 normally include lighting in the sale price. Keep the material
// quantity independent of the sales tariff, with an explicit opt-out.
export const hasIncludedLed=(v:CatalogItem)=>['alutat-fly','fn27'].includes(v.id)&&(v.ledPrice===undefined||v.ledPrice==='')
export function ledMaterialLength(s:Selection):number {
 if(!num(s.quantity))return 0
 if(hasIncludedLed(s.item))return s.includedLedDisabled?0:s.includedLedLength!==undefined&&s.includedLedLength!==''?num(s.includedLedLength):s.ledEnabled&&s.ledLength!==''?num(s.ledLength):num(s.quantity)
 return s.ledEnabled?num(s.ledLength):0
}
export function stockPlan(need: number, text: string): {length:number; bars:{length:number; count:number}[]} {
  if (!(need>0)) return {length:0,bars:[]}
  // Centimetre resolution, integer arithmetic, bounded memory. Prefer fewer bars on ties.
  const bars = [...new Set(text.split(/[;\s]+/).map(num).map(x=>Math.round(x*100)).filter(x=>x>0&&x<=10000))].sort((a,b)=>b-a)
  if (!bars.length) return {length:need,bars:[]}
  const target=Math.ceil(need*100-1e-7), max=target+bars[0]
  if (max>200000) { const n=Math.ceil(target/bars[0]); return {length:n*bars[0]/100,bars:[{length:bars[0]/100,count:n}]} }
  const counts=new Int32Array(max+1).fill(-1), prev=new Int32Array(max+1); counts[0]=0
  for(let i=0;i<=max;i++) if(counts[i]>=0) for(const b of bars) if(i+b<=max&&(counts[i+b]<0||counts[i]+1<counts[i+b])) {counts[i+b]=counts[i]+1;prev[i+b]=b}
  let end=target;while(end<=max&&counts[end]<0)end++
  const tally=new Map<number,number>();for(let i=end;i>0;i-=prev[i]){const b=prev[i];if(!b)break;tally.set(b,(tally.get(b)||0)+1)}
  return {length:end/100,bars:[...tally].map(([length,count])=>({length:length/100,count}))}
}
export type PriceRow = {label:string; amount:number}
export type DetailedPriceRow = {label:string; quantity:number; unit:string; unitPrice:number; amount:number; payrollKey?:string}
export type Material = {label:string; quantity:number; unit:string}
// Client descriptions are presentation-only; technical names stay in warehouse,
// installer tasks and payroll. Never infer a color that the editor did not offer.
export function clientComponentName(id:string,name:string):string {
  const n=name.trim().replace(/\s+/g,' ')
  if(id==='shadow-ud'||/^(?:ALUTAT )?(?:Тіньовий (?:профіль )?)?UD$/i.test(n))return 'Тіньовий UD'
  if(/^(?:Тіньовий (?:профіль )?)TT$/i.test(n)||id==='shadow-tt')return 'Тіньовий TT'
  if(/^(?:Тіньовий (?:профіль )?)FLY$/i.test(n)||id==='shadow-fly')return 'Тіньовий FLY'
  if(id==='alutat-fly'||/^ALUTAT FLY$/i.test(n))return 'Парящий FLY'
  if(id==='alutat-sk30'||/^(?:Карниз )?(?:ALUTAT )?SK[ -]?3[.,]0$/i.test(n))return 'Карниз ALUTAT 3.0'
  if(id==='fn27'||/^(?:LED-профіль )?FN[ -]?27$/i.test(n))return 'Світлова лінія FN-27'
  if(id==='fn40'||/^(?:LED-профіль )?FN[ -]?40$/i.test(n))return 'Світлова лінія FN-40'
  return n
}
export const clientLength=(n:number)=>`${n.toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:3,useGrouping:false})} м`
export function clientLighting(enabled:boolean,temperature?:string):string {
  if(!enabled)return 'без підсвітки'
  const t=(temperature||'').trim()
  if(/тепл/i.test(t))return 'з теплою підсвіткою'+(t.match(/\d{4}/)?.[0]?' '+t.match(/\d{4}/)![0]+' K':'')
  if(/нейтраль/i.test(t))return 'з нейтральною підсвіткою'+(t.match(/\d{4}/)?.[0]?' '+t.match(/\d{4}/)![0]+' K':'')
  if(/холод/i.test(t))return 'з холодною підсвіткою'+(t.match(/\d{4}/)?.[0]?' '+t.match(/\d{4}/)![0]+' K':'')
  return t?`з підсвіткою (${t})`:'з підсвіткою'
}
export function clientSelectionLabel(s:Selection):string {
  const v=s.item, parts=[clientComponentName(v.id,v.name)]
  if(v.unit==='м')parts.push('довжина '+clientLength(num(s.quantity)))
  if(categoryOf(v)==='Карнизи'&&(s.color==='white'||s.color==='black'))parts.push(s.color==='black'?'чорний':'білий')
  if(hasIncludedLed(v)||v.ledPrice!==undefined&&v.ledPrice!=='')parts.push(clientLighting(hasIncludedLed(v)?!s.includedLedDisabled:s.ledEnabled,s.ledColor))
  return parts.join(', ')
}
// Only outer, non-rounded corners are allocated automatically. Length alone cannot
// identify which profile occupies each vertex of a mixed perimeter.
export function contourCornerCount(shape:'rectangle'|'polygon',sideCount:number,rounds:{corner:number;radius:string}[]=[]):number {
 const n=shape==='rectangle'?4:Math.max(0,Math.floor(sideCount));
 const rounded=new Set(rounds.filter(r=>Number.isInteger(r.corner)&&r.corner>=0&&r.corner<n&&num(r.radius)>0).map(r=>r.corner));
 return n-rounded.size;
}
export function cornerAllocation(p:RoomPricing,perimeter:number|null,total:number){
 const special=p.items.filter(s=>categoryOf(s.item)==='Профілі'&&s.item.unit==='м'&&num(s.quantity)>0);
 const used=special.reduce((n,s)=>n+num(s.quantity),0),known=perimeter!==null&&perimeter>0;
 // A small measurement tolerance is not used to guess a mixed profile.
 const single=special.length===0?'standard':known&&special.length===1&&Math.abs(used-perimeter!)<1e-6?special[0].id:null;
 const assigned=(special.length===0||!known||perimeter!>used+1e-6?num(p.standardCorners):0)+special.reduce((n,s)=>n+num(s.corners),0);
 const overrun=known&&used>perimeter!+1e-6;
 return {single,assigned,total,mixed:single===null,overrun,known};
}
export function applyContourCorners(p:RoomPricing,perimeter:number|null,total:number):RoomPricing{
 if(p.cornerMode!=='auto')return p;
 const {single}=cornerAllocation(p,perimeter,total);
 if(single===null)return p;
 return {...p,standardCorners:single==='standard'?String(total):'0',items:p.items.map(s=>categoryOf(s.item)==='Профілі'&&s.item.unit==='м'?{...s,corners:s.id===single?String(total):'0'}:s)};
}
export function calculate(p: RoomPricing, area: number, perimeter: number, clientLabels=false) {
  const rows: PriceRow[] = [], materials: Material[] = [], detailedRows: DetailedPriceRow[] = []
  const detail = (label:string, quantity:number, unit:string, unitPrice:number,payrollKey?:string) => {if(quantity>0 && unitPrice>0)detailedRows.push({label,quantity,unit,unitPrice,amount:quantity*unitPrice,...(payrollKey?{payrollKey}:{})})}
  const push = (label:string, amount:number) => {if(amount>0)rows.push({label,amount})}
  const mat = (label:string, quantity:number,unit:string) => {if(quantity>0)materials.push({label,quantity,unit})}
  const fmt=(x:number)=>x.toLocaleString('uk-UA',{maximumFractionDigits:3})
  const used=p.items.filter(s=>categoryOf(s.item)==='Профілі'&&s.item.unit==='м').reduce((sum,s)=>sum+num(s.quantity),0)
  const standardLength=Math.max(0,perimeter-used)
  const insertLength=p.insertOverride===''?standardLength:Math.min(standardLength,num(p.insertOverride))
  if(p.fabric){push(`${p.fabric.name} (${fmt(area)} м²)`,area*num(p.fabric.price));mat(p.fabric.name,area,'м²');detail(p.fabric.name,area,'м²',num(p.fabric.price),'catalog:'+p.fabric.id)}
  if(standardLength>0){const plan=stockPlan(standardLength,p.standard.stockLength);push(`${p.standard.name} (${fmt(standardLength)} м)`,(p.standard.billStock?plan.length:standardLength)*num(p.standard.price)); detail(p.standard.name+(p.standard.billStock&&plan.length>standardLength?` (монтаж ${fmt(standardLength)} м)`:''),p.standard.billStock?plan.length:standardLength,'м',num(p.standard.price),'catalog:'+p.standard.id); if(plan.bars.length)plan.bars.forEach(b=>mat(`${p.standard.name} — планка ${fmt(b.length)} м`,b.count,'шт.'));else mat(p.standard.id==='standard-profile'?'Профіль пластиковий':p.standard.name,standardLength,'м');push(`Додаткові кути ${p.standard.name}`,Math.max(0,num(p.standardCorners)-num(p.standard.freeCorners))*num(p.standard.cornerPrice));detail(`Додаткові кути ${p.standard.name}`,Math.max(0,num(p.standardCorners)-num(p.standard.freeCorners)),'шт.',num(p.standard.cornerPrice),'extra:corner')}
  push(`${p.insert.name} (${fmt(insertLength)} м)`,insertLength*num(p.insert.price));mat(`${p.insert.name} (${p.insertColor==='white'?'біла':'чорна'})`,insertLength,'м');detail(`${p.insert.name} (${p.insertColor==='white'?'біла':'чорна'})`,insertLength,'м',num(p.insert.price),'catalog:'+p.insert.id)
  for(const s of p.items){const v=s.item,q=num(s.quantity);if(!q)continue;const plan=v.unit==='м'?stockPlan(q,v.stockLength):{length:q,bars:[]};const color=categoryOf(v)==='Карнизи'?` (${s.color==='white'?'білий':'чорний'})`:'';const name=v.name+color;let amount=(v.billStock?plan.length:q)*num(v.price);const corners=num(s.corners);amount+=Math.max(0,corners-num(v.freeCorners))*num(v.cornerPrice); const led=s.ledEnabled?num(s.ledLength):0;amount+=led*num(v.ledPrice)+num(s.power)*num(v.powerPrice)+num(s.grilles)*num(v.grillePrice);push(`${name} (${fmt(q)} ${v.unit})${led>0?` · ${s.ledColor}`:''}`,amount);const detailName=clientLabels?clientComponentName(v.id,v.name):name;detail(clientLabels?clientSelectionLabel(s):name+(v.billStock&&plan.length>q?` (монтаж ${fmt(q)} ${v.unit})`:''),v.billStock?plan.length:q,v.unit,num(v.price),'catalog:'+v.id);detail(`Кути — ${detailName}`,Math.max(0,corners-num(v.freeCorners)),'шт.',num(v.cornerPrice),'extra:corner');detail(`LED ${s.ledColor} — ${detailName}`,led,'м',num(v.ledPrice),'extra:led');detail(`Блоки живлення — ${detailName}`,num(s.power),'шт.',num(v.powerPrice),'extra:power');detail(`Магнітні решітки — ${detailName}`,num(s.grilles),'шт.',num(v.grillePrice),'extra:grille');mat(plan.bars.length?`${name} — монтажна довжина`:name,q,v.unit);if(plan.bars.length)plan.bars.forEach(b=>mat(`${name} — планка ${fmt(b.length)} м`,b.count,'шт.'));mat(`LED ${s.ledColor} — ${name}`,ledMaterialLength(s),'м');mat(`Блоки живлення — ${name}`,num(s.power),'шт.');mat(`Магнітні решітки — ${name}`,num(s.grilles),'шт.')}
  return {rows,detailedRows,materials,used,standardLength,insertLength,total:rows.reduce((sum,r)=>sum+r.amount,0),overrun:used>perimeter+1e-6,insertClamped:p.insertOverride!==''&&num(p.insertOverride)>standardLength+1e-6}
}
