// Run in the page: adds up everything a book holds. The same code ran in 1.9.2 to make book-1.9.2.json.
(()=>{const c={},st={},sm=stockMap(),bm=bulkMap();
db.sales.forEach(s=>{const k=custKey(s.cust)||"-";c[k]=c[k]||{rev:0,prof:0,owed:0};c[k].rev=cents(c[k].rev+s.rev);c[k].prof=cents(c[k].prof+s.prof);c[k].owed=cents(c[k].owed+owedOf(s))});
db.items.forEach(i=>{if(i.st)st[i.name]=stockLeft(i,sm)});
const T=sumFlows(inflowList(),0,Date.UTC(2100,0,1));
return JSON.stringify({balance:balDisplay(),epay:epayWalletCurrent(),breakdown:catKeys().map((k,i)=>balBreakdown(i)),people:c,stock:st,bulk:db.bulk.map(b=>bulkLeft(b,bm)),
 cashIn:cents(T.cash.rev),cashProfit:cents(T.cash.prof),epayIn:cents(T.epay.rev),epayProfit:cents(T.epay.prof),sales:countSales(db.sales),lines:db.sales.length,expenses:cents(db.exp.reduce((a,x)=>a+x.amt,0))})})()
