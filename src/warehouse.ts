import type {TransportSettings} from './transport'
import type {OverheadData} from './overhead'
import type {CostNeed} from './objectCost'
import {priceValue,isFabricNeed} from './objectCost'
import {CUSTOM_FABRIC_ID,type CatalogItem} from './pricing'
import type {Consumable} from './consumables'
import {incomingQuantity,supplyOrders,type SupplyOrder} from './incoming'
import type {Supplier,Offer} from './procurement'
import {reserved,netIssued,type Reservation,type Movement} from './stockMovement'

export type StockEntry={key:string;label:string;unit:string;quantity:string;itemId?:string;field?:CostNeed['field'];consumable?:boolean;priceUnit?:string;manual?:boolean;excluded?:boolean}
export type WarehouseData={entries:StockEntry[];suppliers?:Supplier[];offers?:Offer[];reservations?:Reservation[];movements?:Movement[];orders?:SupplyOrder[];minimums?:Record<string,string>;packSizes?:Record<string,string>;minimumUnits?:Record<string,'pack'|'base'>;overhead?:OverheadData;transport?:TransportSettings}
export type DemandProject={id:string;label:string;status:string;date?:string;needs:CostNeed[];warnings:string[]}
export type StockRow=StockEntry&{needed:number;totalNeeded:number;onHand:number|null;shortage:number|null;totalShortage:number|null;unitPrice:number|null;reserved:number;ownReserved:number;free:number|null;planned:number;issued:number;incoming:number;physicalShortage:number|null;totalPhysicalShortage:number|null;packSize?:number|null;minimum?:number;projectedFree?:number|null;replenish?:number|null}
const round=(n:number)=>Math.round(n*1e6)/1e6
const variant=(n:CostNeed)=>n.consumable?'':(n.itemId==='decorative-insert'||n.itemId==='alutat-sk30'||/\((?:білий|чорний|біла|чорна)\)$/u.test(n.label))?(n.label.match(/\((білий|чорний|біла|чорна)\)$/u)?.[1]?.startsWith('біл')?'white':n.label.match(/\((чорний|чорна)\)$/u)?'black':'') : ''

const serviceIds=new Set(['79c71d16-d50f-4f99-a7f9-cb4272d5b437','4c25bf71-4142-4103-8063-557749caee8d','c1d1353c-947a-4c04-9351-cf8e82954e8e'])
const lathId='48663def-3616-4ebf-8c62-2acc70833831'
const sharedPower='shared:power',sharedGrille='shared:grille'
function parseKey(key:string):unknown[]{try{const a=JSON.parse(key);return Array.isArray(a)?a:[]}catch{return []}}
export function profileCornerKey(key:string){const p=parseKey(key);return p[0]==='catalog'&&p[2]==='cornerPurchasePrice'}
export function nonStockKey(key:string,catalog:CatalogItem[]=[]){const p=parseKey(key);return profileCornerKey(key)||p[0]==='catalog'&&(serviceIds.has(String(p[1]))||(p[2]==='purchasePrice'&&(p[1]==='fabric-msd'||p[1]===CUSTOM_FABRIC_ID||catalog.some(v=>v.id===p[1]&&v.category==='Полотна'))))}
export function canonicalStockKey(key:string){
 const p=parseKey(key)
 if(p[0]!=='catalog')return key
 if(p[2]==='powerPurchasePrice'&&p[3]==='шт.')return sharedPower
 if(p[2]==='grillePurchasePrice'&&p[3]==='шт.')return sharedGrille
 if(p[1]===lathId&&p[2]==='purchasePrice'&&p[3]==='м')return JSON.stringify(['catalog',lathId,'purchasePrice','м',''])
 return key
}
const commonLabel=(key:string,label:string)=>key===sharedPower?'Блоки живлення':key===sharedGrille?'Магнітні решітки':parseKey(key)[1]===lathId&&parseKey(key)[2]==='purchasePrice'?'Кріплення під карниз (лата)':label
const mergeRound=(n:number)=>Math.round(n*1e6)/1e6
// Canonicalize old keys on read and persist on the next stock edit.
// Never replay old movements or add their amounts to the physical stock twice.
export function normalizeWarehouse(data:WarehouseData,catalog:CatalogItem[]=[]):WarehouseData{
 const entries=new Map<string,StockEntry>()
 for(const entry of data.entries||[]){
  const key=canonicalStockKey(entry.key),old=entries.get(key),quantity=priceValue(entry.quantity),prior=priceValue(old?.quantity)
  const mergedQuantity=quantity===null&&prior===null?'':String(mergeRound((quantity??0)+(prior??0)))
  const shared=key===sharedPower||key===sharedGrille
  entries.set(key,{...entry,key,label:commonLabel(key,entry.label),quantity:mergedQuantity,...(shared?{itemId:undefined,field:undefined,priceUnit:'шт.'}:{}),excluded:nonStockKey(key,catalog)||!!(old?old.excluded&&entry.excluded:entry.excluded)})
 }
 const reserves=new Map<string,Reservation>()
 for(const r of data.reservations||[]){const key=canonicalStockKey(r.key),id=JSON.stringify([key,r.projectId]),old=reserves.get(id);reserves.set(id,{...r,key,quantity:mergeRound((old?.quantity||0)+r.quantity)})}
 const minimums:Record<string,string>={}
 for(const [k,v] of Object.entries(data.minimums||{})){const key=canonicalStockKey(k),n=priceValue(v);if(n!==null)minimums[key]=String(mergeRound((priceValue(minimums[key])||0)+n))}
 const packSizes:Record<string,string>={},packConflicts=new Set<string>();for(const [k,v] of Object.entries(data.packSizes||{})){const key=canonicalStockKey(k),n=priceValue(v);if(n===null||n<=0||packConflicts.has(key))continue;if(packSizes[key]&&Number(packSizes[key])!==n){delete packSizes[key];packConflicts.add(key)}else packSizes[key]=String(n)}
 const minimumUnits:Record<string,'pack'|'base'>={};for(const [k,v] of Object.entries(data.minimumUnits||{})){if(v!=='pack'&&v!=='base')continue;const key=canonicalStockKey(k);minimumUnits[key]=minimumUnits[key]&&minimumUnits[key]!==v?'base':v}
 const offers=(data.offers||[]).map(o=>({...o,key:canonicalStockKey(o.key)}))
 // If formerly separate positions both had preferred suppliers, require a new choice.
 const preferredCounts=new Map<string,number>();for(const o of offers)if(o.preferred)preferredCounts.set(o.key,(preferredCounts.get(o.key)||0)+1)
 return {...data,entries:[...entries.values()],reservations:[...reserves.values()],movements:(data.movements||[]).map(m=>({...m,key:canonicalStockKey(m.key)})),orders:(data.orders||[]).map(o=>({...o,key:canonicalStockKey(o.key)})),offers:offers.map(o=>o.preferred&&(preferredCounts.get(o.key)||0)>1?{...o,preferred:false}:o),minimums,packSizes,minimumUnits}
}

export function stockKey(n:CostNeed){return canonicalStockKey(JSON.stringify([n.consumable?'consumable':'catalog',n.itemId,n.field,n.unit,variant(n)]))}
export function includesDemand(p:{status:string;archivedAt?:string;completedAt?:string;rooms:unknown[]}){return !p.archivedAt&&!p.completedAt&&!['Виконано','Відмовлено'].includes(p.status)&&p.rooms.length>0}
export function warehouseFromCatalog(catalog:CatalogItem[]):WarehouseData{
 const data=catalog.find(v=>v.id==='standard-profile')?.warehouse
 return normalizeWarehouse({...data,entries:Array.isArray(data?.entries)?data.entries:[]},catalog)
}
function catalogNeeds(catalog:CatalogItem[],rules:Consumable[]):CostNeed[]{
 const result:CostNeed[]=[]
 const add=(v:CatalogItem,label:string,unit:string,field:CostNeed['field']='purchasePrice')=>result.push({roomId:'',room:'',itemId:v.id,label,quantity:0,unit,priceUnit:v.unit,field})
 for(const v of catalog){
  const colors=v.category==='Карнизи'?[' (білий)',' (чорний)']:v.id==='decorative-insert'?[' (біла)',' (чорна)']:['']
  for(const c of colors){const name=v.name+c;add(v,name,v.unit);if(v.powerPurchasePrice?.trim()||Number(v.powerPrice)>0)add(v,'Блоки живлення — '+name,'шт.','powerPurchasePrice');if(v.grillePurchasePrice?.trim()||Number(v.grillePrice)>0)add(v,'Магнітні решітки — '+name,'шт.','grillePurchasePrice')}
 }
 for(const r of rules)if(r.active)result.push({roomId:'',room:'',itemId:r.id,label:r.name,quantity:0,unit:r.unit,priceUnit:r.unit,field:'purchasePrice',consumable:true})
 return result
}
export function stockRows(catalog:CatalogItem[],rules:Consumable[],data:WarehouseData,projects:DemandProject[],selected:string):StockRow[]{
 data=normalizeWarehouse(data,catalog)
 const rows=new Map<string,StockEntry>();const total=new Map<string,number>(),need=new Map<string,number>(),planned=new Map<string,number>(),issued=new Map<string,number>(),covered=new Map<string,number>(),ownCovered=new Map<string,number>(),perProject=new Map<string,Map<string,number>>()
 for(const s of data.entries)if(!profileCornerKey(s.key)&&s.field!=='cornerPurchasePrice')rows.set(s.key,s)
 function register(n:CostNeed){const key=stockKey(n),old=rows.get(key),shared=key===sharedPower||key===sharedGrille;rows.set(key,{key,label:commonLabel(key,n.label),unit:n.unit,quantity:old?.quantity??'',excluded:nonStockKey(key,catalog)||isFabricNeed(n,catalog)||old?.excluded,itemId:shared?undefined:n.itemId,field:shared?undefined:n.field,priceUnit:shared?'шт.':n.priceUnit,consumable:n.consumable});return key}
 for(const n of catalogNeeds(catalog,rules))register(n)
 for(const p of projects){const pNeeds=new Map<string,number>();for(const n of p.needs){if(!Number.isFinite(n.quantity)||n.quantity<=0||n.field==='cornerPurchasePrice')continue;const key=register(n);pNeeds.set(key,(pNeeds.get(key)||0)+n.quantity)}perProject.set(p.id,pNeeds)}
 for(const o of supplyOrders(data))if(!profileCornerKey(o.key)&&!rows.has(o.key)&&incomingQuantity(data,o.key)>0)rows.set(o.key,{key:o.key,label:o.label,unit:o.unit,quantity:"",excluded:nonStockKey(o.key,catalog)})
 for(const p of projects)for(const [key,q] of perProject.get(p.id)||[]){const out=netIssued(data,key,p.id),remaining=round(Math.max(0,q-out)),cover=Math.min(remaining,reserved(data,key,p.id));total.set(key,(total.get(key)||0)+remaining);covered.set(key,(covered.get(key)||0)+cover);if(selected==='all'||selected===p.id){need.set(key,(need.get(key)||0)+remaining);planned.set(key,(planned.get(key)||0)+q);issued.set(key,(issued.get(key)||0)+out);ownCovered.set(key,(ownCovered.get(key)||0)+cover)}}
 return [...rows.values()].map(s=>{
  const needed=round(need.get(s.key)||0),totalNeeded=round(total.get(s.key)||0),onHand=priceValue(s.quantity)
  const item=catalog.find(v=>v.id===s.itemId),rule=rules.find(v=>v.id===s.itemId&&v.unit===s.unit)
  const sharedField=s.key===sharedPower?'powerPurchasePrice':s.key===sharedGrille?'grillePurchasePrice':null
  const sharedPrices=sharedField?[...new Set(catalog.map(v=>priceValue(v[sharedField])).filter((v):v is number=>v!==null))]:[]
  const unitPrice=sharedField?(sharedPrices.length===1?sharedPrices[0]:null):s.consumable?priceValue(rule?.price):item&&s.field&&item.unit===s.priceUnit?priceValue(item[s.field]):null
  const held=reserved(data,s.key),own=selected==='all'?held:reserved(data,s.key,selected),free=onHand===null?null:round(Math.max(0,onHand-held))
  const incoming=incomingQuantity(data,s.key),physicalShortage=needed===0?0:free===null?null:round(Math.max(0,needed-(ownCovered.get(s.key)||0)-free)),totalPhysicalShortage=totalNeeded===0?0:free===null?null:round(Math.max(0,totalNeeded-(covered.get(s.key)||0)-free))
  const packSize=priceValue(data.packSizes?.[s.key]),minimum=priceValue(data.minimums?.[s.key])??0,projectedFree=free===null?null:round(free-Math.max(0,totalNeeded-(covered.get(s.key)||0))),replenish=projectedFree===null?null:round(Math.max(0,minimum-projectedFree-incoming));
  return {...s,packSize:packSize&&packSize>0?packSize:null,minimum,projectedFree,replenish,incoming,physicalShortage,totalPhysicalShortage,needed,totalNeeded,onHand,reserved:held,ownReserved:own,free,planned:round(planned.get(s.key)||0),issued:round(issued.get(s.key)||0),shortage:physicalShortage===null?null:round(Math.max(0,physicalShortage-incoming)),totalShortage:totalPhysicalShortage===null?null:round(Math.max(0,totalPhysicalShortage-incoming)),unitPrice}
 }).sort((a,b)=>a.label.localeCompare(b.label,'uk')||a.unit.localeCompare(b.unit))
}
export function setStock(data:WarehouseData,entry:StockEntry,quantity:string):WarehouseData{
 const value=priceValue(quantity);if(quantity!==''&&(value===null||(entry.unit==='шт.'&&!Number.isInteger(value))))return data
 const {key,label,unit,itemId,field,consumable,priceUnit,manual,excluded}=entry
 const clean:StockEntry={key,label,unit,quantity:quantity===''?'':String(value),itemId,field,consumable,priceUnit,manual,excluded}
 return {...data,entries:[...data.entries.filter(e=>e.key!==key),clean]}
}
