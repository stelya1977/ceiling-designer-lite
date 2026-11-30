import {validIban,type CompanyDocuments} from './companyDocuments'
// NBU format 002, appendix 3, resolution 97 (2025), as amended.
// Draft: bank compatibility and current graphical requirements must be validated before release.
export function paymentLink(p:CompanyDocuments,amount:number):string {
 const recipient=p.recipient.trim(), tax=p.taxId.trim(), iban=p.iban.replace(/\s/g,'').toUpperCase(), purpose=p.purpose.trim();
 if(!recipient||[...recipient].length>140||!/^\d{8}(?:\d{2})?$/.test(tax)||!validIban(iban)||!purpose||[...purpose].length>420||/[\x00-\x1f\x7f]/.test(recipient+purpose))throw new Error('Перевір реквізити та призначення платежу (без переносів рядків).');
 const cents=Math.round(amount*100);if(!Number.isSafeInteger(cents)||cents<=0||cents>99999999999)throw new Error('Вкажи коректну суму оплати.');
 const value='UAH'+(cents%100?(cents/100).toFixed(2):String(cents/100));
 const bytes=new TextEncoder().encode(['BCD','002','1','UCT','',recipient,iban,value,tax,'','',purpose,''].join('\n'));
 const encoded=btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 if(encoded.length>475)throw new Error('Реквізити задовгі для QR. Скороти призначення платежу.');
 return 'https://qr.bank.gov.ua/'+encoded;
}
export function qrAmount(mode:'balance'|'total'|'custom',total:number,balance:number,custom:string){const v=mode==='balance'?balance:mode==='total'?total:Number(custom.trim().replace(',','.'));if(!Number.isFinite(v)||v<=0||v>balance+0.001)throw new Error('Сума QR має бути більшою за нуль і не перевищувати залишок до оплати.');return Math.round(v*100)/100}
