const C=require('../src/bol-core.js');const fs=require('fs');
// usage : node test/fuzz-core.cjs <graine> fichier1.bol [fichier2.bol …]
let seed=+process.argv[2]||1;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff};
const pick=a=>a[Math.floor(rnd()*a.length)];
const NAMES=['SON','LUMIÈRE','Régie','PLATEAU 2','ÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉÉ','A','x'.repeat(24),'Ça va ?','CAM/VIDEO','日本語','TEST-1'];
const sem=(c)=>JSON.stringify({
 pl:c.partylines&&c.partylines.list.map(p=>[p.id,p.name,p.enabled,p.showOnReply]),
 pr:c.profiles&&c.profiles.list.map(p=>[p.id,p.name,p.bpName,p.ok&&p.keys,p.ok&&p.audio.map(a=>[a.type,a.id,a.flags])]),
 bp:c.beltpacks&&c.beltpacks.list.map(b=>[b.slot,b.name,b.uid,b.profile,b.ok&&b.keys]),
 io:c.io&&c.io.list.map(e=>[e.id,e.name,C.ipToStr(e.stream1),e.pairs.map(p=>p.mode)]),
 au:c.audio&&c.audio.list.map(a=>[a.type,a.dev,a.ch,a.name]),
 tr:c.triggers&&c.triggers.list.map(t=>[t.type,t.dev,t.idx,t.name,t.enabled,t.force])});
// invariants : chaque touche pointe vers quelque chose qui existe
const dangling=(c)=>{const bad=[];const ex=(d)=>{if(!d.type)return true;if(d.type===2)return c.partylines.list.some(p=>p.id===d.id);if(d.type===1)return c.beltpacks.list.some(b=>b.slot===d.id);if(d.type===7||d.type===8)return c.triggers.list.some(t=>t.type===d.type&&((t.dev<<8)|t.idx)===d.id);if([3,5,6].includes(d.type))return c.audio.list.some(a=>a.type===d.type&&((a.dev<<8)|a.ch)===d.id);return true;};
 for(const e of [...c.profiles.list,...c.beltpacks.list])if(e.ok)for(const k of e.keys)for(const d of k.dests)if(!ex(d))bad.push(e.name+' '+JSON.stringify(d));return bad;};
(async()=>{let fails=0;
for(const f of process.argv.slice(3)){
 let c=await C.load(new Uint8Array(fs.readFileSync(f)));
 const ops={
  addPL:()=>{if(c.partylines.list.length<12)C.addPartyline(c,pick(NAMES))},
  rmPL:()=>{if(c.partylines.list.length)C.removePartyline(c,pick(c.partylines.list).id)},
  renPL:()=>{if(c.partylines.list.length)pick(c.partylines.list).name=pick(NAMES)},
  addPr:()=>{if(c.profiles.list.length<40)C.addProfile(c,pick(NAMES),pick(c.profiles.list).id)},
  rmPr:()=>{const l=c.profiles.list.filter(p=>p.id);if(l.length)C.removeProfile(c,pick(l).id)},
  keys:()=>{const e=pick([...c.profiles.list,...c.beltpacks.list].filter(x=>x.ok));if(!e)return;const keys=JSON.parse(JSON.stringify(e.keys));
   const i=Math.floor(rnd()*6);const fid=pick(['tal','talk','tl','listen','monitor','none','monsel','montrig','settrig']);
   const dests=[...c.partylines.list.map(p=>({type:2,id:p.id})),...c.audio.list.map(a=>({type:a.type,id:(a.dev<<8)|a.ch})),...c.beltpacks.list.map(b=>({type:1,id:b.slot}))];
   const tg=c.triggers.list.filter(t=>t.type===(fid==='montrig'?7:8)).map(t=>({type:t.type,id:(t.dev<<8)|t.idx}));
   if(fid==='monsel'){keys[i]={func:C.funcCode(c,fid),mode:0,prio:0,group:0,action:1,dests:[{type:0,id:0}]};}
   else if((fid==='montrig'||fid==='settrig')){if(tg.length)keys[i]={func:C.funcCode(c,fid),mode:Math.floor(rnd()*3),prio:0,group:0,action:1,dests:[pick(tg)]};}
   else if(fid==='none'||!dests.length)keys[i]={func:0,mode:0,prio:0,group:0,action:1,dests:[{type:0,id:0}]};
   else keys[i]={func:C.funcCode(c,fid),mode:Math.floor(rnd()*3),prio:Math.floor(rnd()*3),group:Math.floor(rnd()*6),action:Math.floor(rnd()*3),dests:[pick(dests)]};
   C.setKeys(c,e,keys);if(c.profiles.list.includes(e))C.propagateProfile(c,e);},
  apply:()=>{const b=pick(c.beltpacks.list);if(b)C.applyProfileToBeltpack(c,b,pick(c.profiles.list).id)},
  rmBP:()=>{if(c.beltpacks.list.length>2)C.removeBeltpack(c,Math.floor(rnd()*c.beltpacks.list.length))},
  renBP:()=>{const b=pick(c.beltpacks.list);if(b){b.name=pick(NAMES);b.uid=Math.floor(rnd()*1000)}},
  addIO:()=>{if(c.io.list.length<6)C.addIoDevice(c,pick(NAMES))},
  rmIO:()=>{if(c.io.list.length)C.removeIoDevice(c,pick(c.io.list).id)},
  pair:()=>{const e=pick(c.io.list);if(e)C.setPairMode(c,e.id,Math.floor(rnd()*e.pairs.length),Math.floor(rnd()*5))},
  ip:()=>{const e=pick(c.io.list);if(e)C.setIoMulticast(c,e.id,'239.1.'+Math.floor(rnd()*256)+'.'+Math.floor(rnd()*256))},
  net:()=>{c.network.name=pick(NAMES)},
 };
 const names=Object.keys(ops);
 for(let it=0;it<400;it++){
  const op=pick(names);
  try{ops[op]()}catch(e){if(!/Maximum|Plus d'identifiant|Default Profile/.test(e.message)){console.log(f,it,op,'THROW',e.message);fails++;}}
  if(it%25===24){
   const d=dangling(c);if(d.length){console.log(f,it,'DANGLING',d.slice(0,3));fails++;}
   let out;try{out=await C.save(c)}catch(e){console.log(f,it,'SAVE',e.message);fails++;break;}
   const r=await C.load(out);
   if(r.warnings.length){console.log(f,it,'WARN',r.warnings);fails++;}
   if(sem(r)!==sem(c)){console.log(f,it,'MISMATCH after',op);fails++;
     const a=JSON.parse(sem(c)),b=JSON.parse(sem(r));for(const k in a)if(JSON.stringify(a[k])!==JSON.stringify(b[k]))console.log('  part',k,JSON.stringify(a[k]).slice(0,300),'\n  vs  ',JSON.stringify(b[k]).slice(0,300));break;}
   const again=C.serializeRaw(r);if(Buffer.compare(Buffer.from(again),Buffer.from(C.serializeRaw(C.clone(r))))!==0){console.log('clone not stable');fails++;}
   c=r; if(it===399)console.log(require('path').basename(f).slice(0,10),'PL',c.partylines.list.length,'PR',c.profiles.list.length,'BP',c.beltpacks.list.length,'IO',c.io.list.length,'AU',c.audio.list.length,'keys',c.profiles.list.reduce((a,p)=>a+(p.ok?p.keys.filter(k=>k.func).length:0),0));
  }
 }
}
console.log('seed',process.argv[2],'fails',fails);})();
