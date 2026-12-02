// Діагностика: які поля віддає стрічка тендерів з opt_fields
const F = 'tenderID,title,description,status,value,procuringEntity,tenderPeriod,enquiryPeriod,auctionPeriod,mainProcurementCategory,procurementMethodType';
const r = await (await fetch(`https://public-api.prozorro.gov.ua/api/2.5/tenders?limit=1000&descending=1&opt_fields=${F}`)).json();
const open = r.data.filter((x) => !['reporting', 'negotiation', 'negotiation.quick'].includes(x.procurementMethodType));
const keys = {}, cats = {}, st = {}, reg = {};
for (const x of open) {
  for (const k of Object.keys(x)) keys[k] = (keys[k] || 0) + 1;
  cats[x.mainProcurementCategory ?? '∅'] = (cats[x.mainProcurementCategory ?? '∅'] || 0) + 1;
  st[x.status] = (st[x.status] || 0) + 1;
  const g = x.procuringEntity?.address?.region ?? '∅'; reg[g] = (reg[g] || 0) + 1;
}
console.log('total', r.data.length, 'open-method', open.length);
console.log('keys', JSON.stringify(keys));
console.log('cats', JSON.stringify(cats));
console.log('status', JSON.stringify(st));
console.log('regions', JSON.stringify(reg).slice(0, 600));
console.log('sample', JSON.stringify(open[0]).slice(0, 1500));
