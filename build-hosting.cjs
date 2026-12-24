const fs = require('node:fs');
const path = require('node:path');
const output = path.join(__dirname, 'build-bila-cuti');
const assets = ['icon.svg', 'zon1-192.png', 'zon1-512.png', 'manifest.webmanifest', 'share.png', 'sw.js'];
let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
  .replaceAll('https://haluelaw-oss.github.io/Bila-cuti/', 'https://bila-cuti.web.app/');
if (!html.includes('property="og:url" content="https://bila-cuti.web.app/"') ||
    !html.includes('property="og:image" content="https://bila-cuti.web.app/share.png"')) {
  throw new Error('Check the Firebase preview URLs before deploying.');
}
fs.mkdirSync(output, {recursive: true});
for (const entry of fs.readdirSync(output, {withFileTypes: true})) {
  if (!entry.isFile() || ![...assets, 'index.html'].includes(entry.name)) {
    throw new Error('Unexpected file in hosting output: ' + entry.name);
  }
}
for (const file of assets) fs.copyFileSync(path.join(__dirname, file), path.join(output, file));
// Use a genuinely small PNG for compact messaging previews, without changing the app icon.
const zlib = require('node:zlib');
const png = fs.readFileSync(path.join(__dirname, 'share.png'));
const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
if (png[24] !== 8 || png[25] !== 2 || png[28] !== 0 || w !== 512 || h !== 512) throw new Error('Unexpected share PNG format');
const chunks = [];
for (let p = 8; p < png.length;) {
  const n = png.readUInt32BE(p);
  if (png.toString('ascii', p+4, p+8) === 'IDAT') chunks.push(png.subarray(p+8,p+8+n));
  p += n+12;
}
const raw = zlib.inflateSync(Buffer.concat(chunks)), stride = w*3;
const pixels = Buffer.alloc(h*stride);
function paeth(a,b,c){const p=a+b-c, x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c}
for(let y=0;y<h;y++){
 const f=raw[y*(stride+1)];
 for(let x=0;x<stride;x++){
  const i=y*stride+x,a=x>=3?pixels[i-3]:0,b=y?pixels[i-stride]:0,c=y&&x>=3?pixels[i-stride-3]:0;
  pixels[i]=(raw[y*(stride+1)+1+x]+[0,a,b,(a+b)>>1,paeth(a,b,c)][f])&255;
 }
}
const size=128, small=Buffer.alloc(size*(size*3+1));
for(let y=0;y<size;y++)for(let x=0;x<size;x++)for(let c=0;c<3;c++){
 let sum=0; for(let dy=0;dy<4;dy++)for(let dx=0;dx<4;dx++)sum+=pixels[((y*4+dy)*w+x*4+dx)*3+c];
 small[y*(size*3+1)+1+x*3+c]=Math.round(sum/16);
}
function chunk(type,data){
 const t=Buffer.from(type), body=Buffer.concat([t,data]);let crc=0xffffffff;
 for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 const head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);
 return Buffer.concat([head,body,tail]);
}
const ihdr=Buffer.from(png.subarray(16,29));ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);
fs.writeFileSync(path.join(output,'share.png'),Buffer.concat([png.subarray(0,8),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(small)),chunk('IEND',Buffer.alloc(0))]));
html=html.replace(/(property="og:image:(?:width|height)" content=")512/g,(_,prefix)=>prefix+'128').replaceAll('https://bila-cuti.web.app/share.png','https://bila-cuti.web.app/share.png?v=4');
fs.writeFileSync(path.join(output, 'index.html'), html);

