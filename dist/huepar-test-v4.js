(()=>{
'use strict';
function decodeHuepar(b) {
  if(b.length!==14 || b[0]!==0xf1 || b[1]!==4 || b[2]!==1 || b[3]!==0 || b[4]!==7 || b[5]!==1 || b[6]!==1 || b[7]!==0x31 || b[8]!==0x50 || b[12]!==1) return null;
  let sum=0; for(let i=1;i<12;i++)sum=(sum+b[i])&255;
  if(sum!==b[13])return null;
  const n=b[9]*65536+b[10]*256+b[11];
  return n>0&&n<=12000000?n/1000:null;
}
const service='0000ae30-0000-1000-8000-00805f9b34fb', notify='0000ae02-0000-1000-8000-00805f9b34fb';
const el=id=>document.getElementById(id);
let device=null, characteristic=null, busy=false;
const fmt=(n,d)=>n.toLocaleString('uk-UA',{minimumFractionDigits:d,maximumFractionDigits:d,useGrouping:false});
function setConnectionStatus(t){el('status').textContent=t;}
function record(event){
 const d=event.target.value; if(!d)return;
 const b=new Uint8Array(d.buffer,d.byteOffset,d.byteLength);
 const cm=decodeHuepar(b);
 const hex=Array.from(b,x=>x.toString(16).padStart(2,'0').toUpperCase()).join('-');
 const li=document.createElement('li');
 li.textContent=new Date().toLocaleTimeString('uk-UA')+' · '+(cm===null?'Невідомий пакет':fmt(cm,1)+' см')+' · '+hex;
 el('log').prepend(li);while(el('log').children.length>30)el('log').lastChild.remove();
 if(cm!==null){el('value').textContent=fmt(cm,1)+' см';el('meters').textContent=fmt(cm/100,3)+' м';el('note').textContent='Замір отримано через Bluetooth.';el('note').className='good';}
 else{el('note').textContent='Невідомий пакет. Попередній замір не змінено.';el('note').className='';}
}
function disconnected(){if(characteristic)characteristic.removeEventListener('characteristicvaluechanged',record);characteristic=null;setConnectionStatus('Відключено. Можна підключити знову.');el('disconnect').disabled=true;el('connect').disabled=busy;}
el('connect').onclick=async()=>{
 if(busy)return;
 if(!window.isSecureContext||!navigator.bluetooth){setConnectionStatus('Web Bluetooth недоступний. Відкрий HTTPS-сторінку у Chrome на Android або Windows.');return;}
 busy=true;el('connect').disabled=true;setConnectionStatus('Пошук рулетки…');
 try{
 if(device){device.removeEventListener('gattserverdisconnected',disconnected);if(device.gatt?.connected)device.gatt.disconnect();}
 device=await navigator.bluetooth.requestDevice({filters:[{namePrefix:'LDM-S120G'}],optionalServices:[service]});
 device.addEventListener('gattserverdisconnected',disconnected);
 setConnectionStatus('Підключення до '+(device.name||'HUEPAR')+'…');
 const server=await device.gatt.connect();
 const s=await server.getPrimaryService(service);
 characteristic=await s.getCharacteristic(notify);
 characteristic.addEventListener('characteristicvaluechanged',record);
 await characteristic.startNotifications();
 if(!device.gatt.connected)throw new Error("Bluetooth з'єднання розірвано");
 setConnectionStatus('Підключено: '+(device.name||'HUEPAR')+' · зроби замір');el('disconnect').disabled=false;el('note').textContent='Очікую замір.';
 }catch(e){if(device?.gatt?.connected)device.gatt.disconnect();setConnectionStatus('Не вдалося: '+(e?.message||String(e)));}
 finally{busy=false;el('connect').disabled=!!device?.gatt?.connected;}
};
el('disconnect').onclick=()=>{if(device?.gatt?.connected)device.gatt.disconnect();else disconnected();};
el('clear').onclick=()=>{el('log').replaceChildren();el('value').textContent='— см';el('meters').textContent='Зроби замір кнопкою ON';el('note').textContent='Очікування даних Bluetooth.';el('note').className='';};
el('jscheck').textContent='JavaScript працює · тест 4'; el('jscheck').className='good'; el('connect').disabled=!(window.isSecureContext && navigator.bluetooth); setConnectionStatus(window.isSecureContext && navigator.bluetooth ? 'Готово до підключення' : 'Web Bluetooth недоступний · відкрий у Chrome');
})();
