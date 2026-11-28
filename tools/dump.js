const fs=require('fs');
const h=fs.readFileSync(process.argv[2],'utf8');
const a=h.indexOf('const I=[');const b=h.indexOf('\n];',a);
const p0=h.lastIndexOf('const yt=',a), p1=h.indexOf('\n',h.indexOf('const lr=',p0));
const I=Function(h.slice(p0,p1)+';return '+h.slice(a+8,b+2))();
I.forEach(x=>x.id=x.id||x.t);
const out=I.map(x=>({id:x.id,k:x.k,u:x.u,y:x.y,f:x.f,s:x.s}));
fs.writeFileSync(process.argv[3],JSON.stringify(out,null,1));
console.log(out.length,'items');
