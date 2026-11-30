const a=require('node:assert/strict'),path=require('node:path'),root=process.argv[2]||'/tmp/ceiling-tests';
const d=require(path.join(root,'companyDocuments.js')),q=require(path.join(root,'paymentQr.js'));
const p={...d.defaultDocuments,recipient:'ФОП Тестовий',taxId:'1234567890',iban:'UA213223130000026007233566001',purpose:'Оплата за натяжні стелі'};
const url=q.paymentLink(p,24200),decoded=Buffer.from(url.split('/').pop(),'base64url').toString('utf8').split('\n');
a.deepEqual(decoded,['BCD','002','1','UCT','','ФОП Тестовий',p.iban,'UAH24200',p.taxId,'','',p.purpose,'']);
a.equal(Buffer.from(q.paymentLink(p,12.3).split('/').pop(),'base64url').toString().split('\n')[7],'UAH12.30');
a.equal(q.qrAmount('balance',24400,24200,''),24200);a.equal(q.qrAmount('custom',24400,24200,'200,50'),200.5);a.throws(()=>q.qrAmount('total',24400,24200,''));a.throws(()=>q.qrAmount('balance',100,0,''));a.throws(()=>q.paymentLink({...p,iban:'UA0'},100));a.throws(()=>q.paymentLink({...p,purpose:'A\nB'},100));a.throws(()=>q.paymentLink({...p,purpose:'ї'.repeat(420)},100));a.throws(()=>q.paymentLink(p,0));a.ok(d.customerFooter(p,true,false,'<b>QR placeholder</b>').includes('QR placeholder'));a.ok(!d.customerFooter(p,false,false,'<b>QR placeholder</b>').includes('QR placeholder'));
console.log('Payment QR data assertions passed (not a bank or graphical scan test)');
