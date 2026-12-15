// Test aléatoire de la déduction « qui parle à qui » : confidentialité (personne n'entend qui il ne doit pas), couverture, application et enregistrement.
// usage : node test/fuzz-infer.cjs <graine>
const MI=require('../src/matrix-infer.js');const SX=require('../src/sheet-io.js');const C=require('../src/bol-core.js');const fs=require('fs');
let seed=+process.argv[2]||1;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff};
const TPL=fs.readFileSync(require('path').join(__dirname,'../src/template-blank.bol'));
(async()=>{let fails=0,cases=0,warned=0;
for(let t=0;t<150;t++){
 const n=3+Math.floor(rnd()*14);const names=Array.from({length:n},(_,i)=>'P'+String.fromCharCode(65+i)+(rnd()<0.2?' x'+(2+Math.floor(rnd()*3)):''));
 const base=names.map(x=>x.replace(/ x\d+$/,''));
 const pm=rnd()*0.6; const ow=rnd()*0.15; const full=rnd()<0.5;
 // vérité : talk[i][j]
 const T=base.map(()=>base.map(()=>false));
 for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){const r=rnd();if(r<pm){T[i][j]=T[j][i]=true}else if(r<pm+ow){if(rnd()<0.5)T[i][j]=true;else T[j][i]=true}}
 const rows=[['Qui',...base]];
 for(let i=0;i<n;i++){const row=[names[i]];for(let j=0;j<n;j++){let v='';
   if(i===j)v='';else if(full)v=T[i][j]?'X':'';else if(i<j)v=T[i][j]&&T[j][i]?'X':T[i][j]?'T':T[j][i]?'L':'';
   row.push(v)}rows.push(row)}
 // en mode moitié, un sens unique doit apparaître dans la moitié haute : OK (T/L). En mode complet il faut au moins une paire mutuelle pour être détecté « complet ».
 const r=MI.infer([{name:'M',rows}],{xMode:full?'dir':'mutual'});cases++;
 if(!r){ if(T.some(x=>x.some(Boolean))){console.log('case',t,'NO RESULT marks',rows.flat().filter(v=>/^[XTL]$/.test(v)).length, 'n',n);fails++;} continue;}
 const R=r.report; const W=R.warnings.join('\n'); if(R.warnings.length)warned++;
 const idx=(nm)=>base.indexOf(nm);
 // nœud -> indices des postes
 const members=new Map(R.persons.map(p=>[p.name,p.members.map(m=>m.name.replace(/ \d+$/,'')).map(x=>idx(x)).filter(i=>i>=0)]));
 const ofNode=(nm)=>members.get(nm)||[idx(nm)];
 const can=(a,b)=>a===b||T[a][b]; // a peut parler à b
 for(const pl of R.partylines){
   const talkers=[...pl.tal,...pl.talk].flatMap(ofNode), hearers=[...pl.tal,...pl.listen].flatMap(ofNode);
   for(const a of talkers)for(const b of hearers)if(a!==b&&!can(a,b)&&!(T[a][b]===false&&base[a]===base[b])){console.log('case',t,'PRIVACY',pl.name,base[a],'->',base[b]);fails++;}
 }
 for(let a=0;a<n;a++)for(let b=0;b<n;b++){if(a===b||!T[a][b])continue;
   const ok=R.partylines.some(pl=>[...pl.tal,...pl.talk].flatMap(ofNode).includes(a)&&[...pl.tal,...pl.listen].flatMap(ofNode).includes(b));
   const keyLost=R.profiles.some(p=>p.keys.length>6);
   if(!ok&&!/Plus de partyline/.test(W)){console.log('case',t,'MISSING',base[a],'->',base[b],full?'full':'half');fails++;}
 }
 const t0=await C.newFromTemplate(TPL,'F');const rep=SX.applyRequest(C,t0,r.req);
 if(rep.errors.length){console.log('case',t,'APPLY',rep.errors.slice(0,3));fails++;}
 try{const back=await C.load(await C.save(t0));if(back.warnings.length){console.log('case',t,'WARN');fails++;}}catch(e){console.log('case',t,'SAVE',e.message);fails++;}
}
console.log('seed',process.argv[2],'cases',cases,'with warnings',warned,'fails',fails);})();
