import qrcode from 'qrcode-generator'
import {paymentLink} from './paymentQr'
import {htmlEscape,type CompanyDocuments} from './companyDocuments'
export function qrMarkup(p:CompanyDocuments,amount:number){
 const url=paymentLink(p,amount), code=qrcode(0,'M');code.addData(url,'Byte');code.make();
 // Generate the image locally, without a third-party QR HTTP service.
 const svg=code.createSvgTag({cellSize:4,margin:16,scalable:true});
 return `<section style="margin-top:12px;text-align:center;break-inside:avoid"><div style="width:55mm;margin:auto">${svg}</div><b>До переказу: ${htmlEscape(amount.toLocaleString('uk-UA',{minimumFractionDigits:2,maximumFractionDigits:2}))} грн</b><div><a href="${htmlEscape(url)}">Відкрити реквізити для переказу</a></div><small>Перед підтвердженням перевірте отримувача та суму. QR не підтверджує отримання оплати.</small></section>`;
}
