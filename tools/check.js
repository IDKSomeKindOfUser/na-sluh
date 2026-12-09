// Проверка данных index.html. Запуск: node check.js <путь к index.html>
const fs=require('fs'),path=require('path');const html=process.argv[2];const h=fs.readFileSync(html,'utf8');
const a=h.indexOf('const I=[');const b=h.indexOf('\n];',a);
const p0=h.lastIndexOf('const yt=',a),p1=h.indexOf('\n',h.indexOf('const lr=',p0));
const I=Function(h.slice(p0,p1)+';return '+h.slice(a+8,b+2))();
const P=[];const ids=new Set();
for(const x of I){const id=x.id||x.t;
  for(const f of['c','k','t','u','l','a'])if(!x[f])P.push(id+': нет '+f);
  if(ids.has(id))P.push(id+': повтор id');ids.add(id);
  for(const f of['u','y','f'])if(x[f]&&!x[f].startsWith('https://'))P.push(id+': не https '+f);
  if(x.img&&!fs.existsSync(path.join(path.dirname(html),'covers',x.img+'.webp')))P.push(id+': нет файла covers/'+x.img+'.webp');
}
const noImg=I.filter(x=>!x.img).map(x=>(x.s?'[поиск] ':'')+(x.id||x.t));
console.log('items',I.length,'с обложкой',I.length-noImg.length);
console.log('без обложки (запасная):',noImg.join('; '));
const used=new Set(I.map(x=>x.img+'.webp'));const extra=fs.readdirSync(path.join(path.dirname(html),'covers')).filter(f=>f.endsWith('.webp')&&!used.has(f));
if(extra.length)P.push('лишние файлы в covers: '+extra.join(', '));
P.forEach(p=>console.log('  ',p));console.log('problems',P.length);
