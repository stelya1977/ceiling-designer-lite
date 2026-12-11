import type {TransportRecord} from './transport'
import {type Consumable,type ConsumableNeed,type Quantities} from './consumables'
import {categoryOf,num,stockPlan,type CatalogItem,type PurchasePrices,type RoomPricing} from './pricing'
export type CostNeed={roomId:string;room:string;itemId:string;label:string;quantity:number;unit:string;priceUnit:string;field:keyof PurchasePrices;consumable?:boolean;fabric?:boolean}
export type CostLine=CostNeed&{unitPrice:number|null;amount:number|null}
export type CostSnapshot={at:string;signature:string;lines:CostLine[];source?:'completion'|'backfill';updatedAt?:string}
export type ObjectCosts={financialClose?:{at:string;signature:string};snapshot?:CostSnapshot;fabricCost?:string;wages?:string;extra?:string;consumableQuantities?:Quantities;transport?:TransportRecord}
export function priceValue(v:unknown):number|null {
 if(v==null||String(v).trim()==='')return null
 const n=Number(String(v).replace(',','.'));return Number.isFinite(n)&&n>=0?n:null
}
export function roomNeeds(roomId:string,room:string,p:RoomPricing,area:number,perimeter:number){
 const needs:CostNeed[]=[]
 const add=(v:CatalogItem,label:string,q:number,unit:string,field:keyof PurchasePrices='purchasePrice',fabric=false)=>{if(Number.isFinite(q)&&q>0)needs.push({roomId,room,itemId:v.id,label,quantity:Math.round(q*1e6)/1e6,unit,priceUnit:v.unit,field,...(fabric?{fabric:true}:{})})}
 const stock=(v:CatalogItem,q:number)=>v.unit==='м'?stockPlan(q,v.stockLength||'').length:q
 const used=p.items.filter(s=>categoryOf(s.item)==='Профілі'&&s.item.unit==='м').reduce((n,s)=>n+num(s.quantity),0)
 const standard=Math.max(0,perimeter-used)
 if(p.fabric)add(p.fabric,p.fabric.name,area,'м²','purchasePrice',true)
 add(p.standard,p.standard.name,stock(p.standard,standard),'м')
 add(p.insert,`${p.insert.name} (${p.insertColor==='black'?'чорна':'біла'})`,p.insertOverride===''?standard:Math.min(standard,num(p.insertOverride)),'м')
 for(const s of p.items){const v=s.item,q=num(s.quantity);if(!q)continue;const name=v.name+(categoryOf(v)==='Карнизи'?` (${s.color==='black'?'чорний':'білий'})`:'')
  add(v,name,stock(v,q),v.unit)
  add(v,`Блоки живлення — ${name}`,num(s.power),'шт.','powerPurchasePrice')
  add(v,`Магнітні решітки — ${name}`,num(s.grilles),'шт.','grillePurchasePrice')
 }
 return {needs,overrun:used>perimeter+1e-6}
}
export function consumableCostNeeds(roomId:string,room:string,items:ConsumableNeed[]):CostNeed[]{return items.filter(n=>n.quantity>0).map(n=>({roomId,room,itemId:n.rule.id,label:n.rule.name,quantity:n.quantity,unit:n.rule.unit,priceUnit:n.rule.unit,field:'purchasePrice',consumable:true}))}
export function costLines(needs:CostNeed[],catalog:CatalogItem[],rules:Consumable[]=[]):CostLine[]{
 return needs.map(n=>{const item=catalog.find(v=>v.id===n.itemId);const rule=n.consumable?rules.find(r=>r.id===n.itemId&&r.unit===n.unit):undefined;const unitPrice=n.consumable?priceValue(rule?.price):item&&item.unit===n.priceUnit&&(n.field!=='purchasePrice'||item.unit===n.unit)?priceValue(item[n.field]):null;return {...n,unitPrice,amount:unitPrice===null?null:Math.round(unitPrice*n.quantity*100)/100}})
}
export function costSignature(needs:CostNeed[]):string{
 return JSON.stringify(needs.map(n=>[n.roomId,n.room,n.itemId,n.field,n.label,n.quantity,n.unit,n.priceUnit]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))
}
// Recognize the two default-name migrations without invalidating historical costs.
export function normalizeCostSignature(signature:string):string{
 try {
  const rows=JSON.parse(signature) as unknown[][]
  if(!Array.isArray(rows)||!rows.every(r=>Array.isArray(r)&&r.length===8))return signature
  return JSON.stringify(rows.filter(r=>r[3]!=='cornerPurchasePrice').map(r=>{const x=[...r];if(x[2]==='cornice-bracket'&&x[4]==='Кутик для карниза / FN-27')x[4]='Кут металічний';if(x[2]==='light-support'&&x[4]==='Підвіс / кутик для світильника')x[4]='Підвіс';return x}).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))
 }catch{return signature}
}
export function summarizeCosts(lines:CostLine[],revenue:number,wages:unknown,extra:unknown,valid:boolean){
 const missing=lines.filter(l=>l.amount===null).length,known=Math.round(lines.reduce((n,l)=>n+(l.amount??0),0)*100)/100
 const labor=priceValue(wages),expenses=priceValue(extra),complete=valid&&lines.length>0&&missing===0
 const margin=complete?Math.round((revenue-known)*100)/100:null
 const profit=margin!==null&&labor!==null&&expenses!==null?Math.round((margin-labor-expenses)*100)/100:null
 return {missing,known,complete,margin,profit}
}

const FABRIC_INVOICE_ID='object:fabric-invoice'
export function isFabricNeed(n:CostNeed,catalog:CatalogItem[]):boolean {
 return !n.consumable&&n.field==='purchasePrice'&&(n.fabric===true||n.itemId==='fabric-msd'||n.itemId===FABRIC_INVOICE_ID||catalog.some(v=>v.id===n.itemId&&categoryOf(v)==='Полотна'))
}
// The manufacturer's invoice is per object, not per square metre. Replace the
// original fabric lines in the calculation only; keep stored snapshots intact.
export function invoiceMaterialLines(needs:CostNeed[],lines:CostLine[],catalog:CatalogItem[],value:ObjectCosts):CostLine[]{
 const hasFabric=needs.some(n=>isFabricNeed(n,catalog))||lines.some(n=>isFabricNeed(n,catalog))||priceValue(value.fabricCost)!==null
 const other=lines.filter(n=>!isFabricNeed(n,catalog)&&n.field!=='cornerPurchasePrice')
 if(!hasFabric)return other
 const raw=priceValue(value.fabricCost),amount=raw===null?null:Math.round(raw*100)/100
 return [...other,{roomId:'',room:'Весь об’єкт',itemId:FABRIC_INVOICE_ID,label:'Виготовлення полотен (рахунок виробника)',quantity:1,unit:'об’єкт',priceUnit:'об’єкт',field:'purchasePrice',fabric:true,unitPrice:amount,amount}]
}
export function projectMaterialLines(needs:CostNeed[],catalog:CatalogItem[],rules:Consumable[],value:ObjectCosts){
 const current=invoiceMaterialLines(needs,costLines(needs,catalog,rules),catalog,value)
 const lines=value.snapshot?invoiceMaterialLines(needs,value.snapshot.lines,catalog,value):current
 const hasFabric=current.some(n=>n.itemId===FABRIC_INVOICE_ID)||lines.some(n=>n.itemId===FABRIC_INVOICE_ID)
 const awaitingFabric=hasFabric&&priceValue(value.fabricCost)===null
 return {current,lines,hasFabric,awaitingFabric}
}

export function financialCloseSignature(revenue:number,received:number,lines:CostLine[],wages:number,extra:number,fuel:number){return JSON.stringify([Math.round(revenue*100),Math.round(received*100),lines.map(l=>[l.roomId,l.itemId,l.field,l.quantity,l.unitPrice,l.amount]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),Math.round(wages*100),Math.round(extra*100),Math.round(fuel*100)])}

// Keep the original capture date and all known historical unit prices. Missing
// prices are intentionally null until the administrator explicitly fills them.
export function captureCompletedCosts(needs:CostNeed[],catalog:CatalogItem[],rules:Consumable[],value:ObjectCosts,at:string,source:'completion'|'backfill'):CostSnapshot|null{
 if(value.snapshot||!needs.length)return null
 const {current}=projectMaterialLines(needs,catalog,rules,value)
 return {at,signature:costSignature(needs),lines:current,source}
}
const costPriceKey=(l:CostNeed)=>JSON.stringify([l.roomId,l.itemId,l.field,l.unit,l.priceUnit,!!l.consumable])
export function updateCapturedCosts(old:CostSnapshot,current:CostLine[],signature:string,at:string):CostSnapshot{
 const prices=new Map<string,Set<number>>()
 for(const l of old.lines){if(l.unitPrice===null||l.fabric)continue;const k=costPriceKey(l),set=prices.get(k)||new Set<number>();set.add(l.unitPrice);prices.set(k,set)}
 const lines=current.map(l=>{const set=prices.get(costPriceKey(l));if(!set||set.size!==1||l.fabric)return l;const unitPrice=[...set][0];return {...l,unitPrice,amount:Math.round(unitPrice*l.quantity*100)/100}})
 return {...old,signature,lines,updatedAt:at}
}
