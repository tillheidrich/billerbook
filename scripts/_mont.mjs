import sharp from 'sharp';
const ids=[2,3,4,14,15,16,17,18,19];  const W=900,H=318,cols=3;
const comp=[]; let k=0;
for (const i of ids){ const b=await sharp(`bb-r${i}.jpg`).resize(W,H,{fit:'contain',background:'#888'}).toBuffer();
 comp.push({input:b,left:(k%cols)*(W+10),top:Math.floor(k/cols)*(H+10)});
 comp.push({input:Buffer.from(`<svg width="60" height="24"><rect width="60" height="24" fill="#c00"/><text x="6" y="18" font-size="16" fill="white">S${i}</text></svg>`),left:(k%cols)*(W+10),top:Math.floor(k/cols)*(H+10)}); k++; }
await sharp({create:{width:cols*(W+10),height:Math.ceil(ids.length/cols)*(H+10),channels:3,background:'#555'}}).composite(comp).jpeg({quality:80}).toFile('bb-rhythm.jpg');
