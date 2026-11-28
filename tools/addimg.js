const fs=require('fs');const [,,html,map]=process.argv;
const m=JSON.parse(fs.readFileSync(map,'utf8'));let L=fs.readFileSync(html,'utf8').split('\n');let n=0,bad=[];
const q=s=>JSON.stringify(s);
for(const [id,h] of Object.entries(m)){
  const hits=L.map((l,i)=>[l,i]).filter(([l])=>l.trim().startsWith('{c:')&&(l.includes('id:'+q(id))||(l.includes('t:'+q(id))&&!l.includes('id:"'))));
  if(hits.length!==1){bad.push(id+' x'+hits.length);continue}
  const i=hits[0][1];if(L[i].includes('img:'))continue;
  L[i]=L[i].replace(/\}(,?\s*)$/,`,img:"${h}"}$1`);n++;
}
fs.writeFileSync(html,L.join('\n'));console.log('added',n,'bad',bad);
