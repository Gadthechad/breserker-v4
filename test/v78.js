'use strict';
// v7.8 Great playtest: debt bankruptcy easy, banner Bankrupt only.
const fs=require('fs');const C=require('../lib/core');const A=require('../lib/actions');const P=require('../lib/play');
let pass=0,fail=0;const check=(n,c,d)=>{c?(pass++,console.log('  PASS '+n)):(fail++,console.log('  FAIL '+n+(d?' -> '+d:'')))};
function fresh(n){const ids=['a','b','c','d'].slice(0,n||3);const g=C.createGame(ids.map(id=>({id,name:id.toUpperCase(),color:'#8ef0b6'})),{startingCash:1500,auction:true,mortgage:true},'world');g.turn=g.order.indexOf('a');g.phase='roll';return g;}
const vol=(g,id)=>A.applyAction(g,id,'bankrupt',{voluntary:true});
{const g=fresh();const a=C.getPlayer(g,'a'),b=C.getPlayer(g,'b');a.money=0;P.charge(g,a,1340,'b','rent');
 check('debt 1340 open',g.debt&&g.debt.amount===1340&&a.money===-1340);
 check('cannot roll in debt',!A.applyAction(g,'a','roll',{}).ok);
 check('cannot end turn in debt',!A.applyAction(g,'a','endTurn',{}).ok);
 const r=vol(g,'a');check('bankrupt in debt ok',r.ok&&a.bankrupt&&!g.debt,r.error);
 check('creditor not paid twice',b.money===1500+1340);check('turn advanced',C.currentPlayer(g).id==='b');}
{const g=fresh();const a=C.getPlayer(g,'a');const t=g.tiles.find(x=>x.type==='property');t.owner='a';
 A.applyAction(g,'a','tradeOffer',{toId:'b',giveProps:[t.i],wantProps:[],giveCash:0,wantCash:10});
 a.money=0;P.charge(g,a,300,'b','rent');
 const r=vol(g,'a');check('bankrupt in debt despite open trade',r.ok&&a.bankrupt,r.error);
 check('trade cleaned up',g.trades.every(x=>x.status!=='pending'));
 check('property back to board',t.owner===null);}
{const g=fresh();const a=C.getPlayer(g,'a');const t=g.tiles.filter(x=>x.type==='property').sort((x,y)=>y.price-x.price)[0];t.owner='a';a.money=0;P.charge(g,a,50,'b','rent');
 const r=A.applyAction(g,'a','mortgage',{tile:t.i});check('mortgage raises in debt',r.ok,r.error);
 check('debt auto-settles at >=0',a.money>=0&&!g.debt,a.money+'/'+!!g.debt);}
{const app=fs.readFileSync(__dirname+'/../public/app.js','utf8');
 check('banner Bankrupt only',app.includes('<button class="btn bad grow" data-act="bankrupt">Bankrupt</button>'));
 check('no Raise button/text',!app.includes('Raise $')&&!app.includes('short. Sell buildings')&&!app.includes("can't go bankrupt while a debt"));}
// Jeremy v7.8 review low defect: debtor bankrupting mid-auction stayed in
// the participant list, so the auction ran its full clock before awarding.
{const g=fresh();const a=C.getPlayer(g,'a'),b=C.getPlayer(g,'b');
 const t=g.tiles.find(x=>x.type==='property');P.startAuction(g,t.i);
 A.applyAction(g,'b','bid',{amount:100});
 A.applyAction(g,'c','pass',{});
 a.money=0;P.charge(g,a,300,'b','rent');
 const r=vol(g,'a');check('debtor bankrupt mid-auction ok',r.ok&&a.bankrupt,r.error);
 check('auction settles at once, no full clock',!g.auction&&t.owner==='b');
 check('winner paid bid once',b.money===1500+300-100,b.money);}
{const g=fresh();const a=C.getPlayer(g,'a'),b=C.getPlayer(g,'b');
 const t=g.tiles.find(x=>x.type==='property');P.startAuction(g,t.i);
 A.applyAction(g,'b','bid',{amount:100});
 A.applyAction(g,'a','bid',{amount:200});
 A.applyAction(g,'c','pass',{});
 a.money=0;P.charge(g,a,300,'b','rent');
 vol(g,'a');
 check('bankrupt high bid withdrawn, next bid wins',!g.auction&&t.owner==='b'&&b.money===1500+300-100,b.money);}
{const g=fresh(4);const a=C.getPlayer(g,'a');
 const t=g.tiles.find(x=>x.type==='property');P.startAuction(g,t.i);
 A.applyAction(g,'b','bid',{amount:100});
 g.auction.endsAt=Date.now()+1000;const endsBefore=g.auction.endsAt;
 a.money=0;P.charge(g,a,300,'b','rent');
 vol(g,'a');
 check('auction continues without bankrupt debtor',!!g.auction&&g.auction.active.indexOf('a')===-1&&g.auction.active.length===3);
 check('fresh window after withdrawal',g.auction.endsAt>endsBefore);}
console.log(`v78: ${pass} passed, ${fail} failed`);process.exit(fail?1:0);
