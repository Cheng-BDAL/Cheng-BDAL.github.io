// Run with Node and Playwright Chromium from the English site when the reference changes.
// Cache both endpoints of the existing RGB transport; the browser only blends them.
const fs = require('node:fs');
const {chromium} = require('playwright');

function makeAtlas(img) {
  const array = (n, fn) => Array.from({length:n}, (_,i) => fn(i));
  const random = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
  // Entropic optimal transport on two uniformly sampled RGB palettes.
  // The barycentric displacement is extended to nearby colors, not coordinates.
  function colorMap(source, target) {
    const n = 160, rand = random(37);
    function palette(data) {
      return array(n, () => {
        const k = Math.floor(rand()*data.length/4)*4;
        return [data[k],data[k+1],data[k+2]];
      });
    }
    const a = palette(source), b = palette(target);
    const squared = (x,y) => (x[0]-y[0])**2+(x[1]-y[1])**2+(x[2]-y[2])**2;
    const kernel = a.map(x => b.map(y => Math.exp(-squared(x,y)/1050)));
    const scale = new Float64Array(n).fill(1), norm = new Float64Array(n);
    for (let k=0;k<80;k++) {
      norm.fill(0);
      for (const row of kernel) {
        let sum = 0;
        for (let j=0;j<n;j++) sum += row[j]*scale[j];
        for (let j=0;j<n;j++) norm[j] += row[j]/sum;
      }
      for (let j=0;j<n;j++) scale[j] = 1/norm[j];
    }
    const shift = kernel.map((row,i) => {
      const v = [0,0,0];
      let mass = 0;
      for (let j=0;j<n;j++) {
        const w = row[j]*scale[j];
        mass += w;
        for (let c=0;c<3;c++) v[c] += w*b[j][c];
      }
      return v.map((v,c) => v/mass-a[i][c]);
    });
    const cache = new Map(), output = source.slice();
    for (let k=0;k<source.length;k+=4) {
      const key = (source[k]>>3)*1024 + (source[k+1]>>3)*32 + (source[k+2]>>3);
      if (!cache.has(key)) {
        const x = [source[k],source[k+1],source[k+2]].map(v => (v>>3)*8+4);
        const v = [0,0,0];
        let mass = 0;
        for (let j=0;j<n;j++) {
          const w = 1/(256+squared(a[j],x))**2;
          mass += w;
          for (let c=0;c<3;c++) v[c] += w*shift[j][c];
        }
        cache.set(key,v.map(s => s/mass));
      }
      const delta = cache.get(key);
      for (let c=0;c<3;c++) output[k+c] += delta[c];
    }
    return output;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 836;
  canvas.height = 320;
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  // Top row: autumn and its transported version. Bottom row: reference and palettes.
  ctx.drawImage(img,28,61,438,244,0,0,418,244);
  const spring = ctx.getImageData(0,0,418,244).data;
  ctx.drawImage(img,481,61,418,244,0,0,418,244);
  const frame = ctx.getImageData(0,0,418,244);
  const source = frame.data.slice();
  frame.data.set(colorMap(source,spring));
  ctx.putImageData(frame,418,0);
  ctx.drawImage(img,28,61,438,244,0,246,134,74);
  const samples = array(1536,i=>4*Math.floor(i*source.length/(4*1536)));
  const light = k => source[k]*.3+source[k+1]*.6+source[k+2]*.1;
  samples.sort((a,b)=>light(a)-light(b));
  for (let j=0;j<12;j++) {
    const group = samples.slice(128*j,128*(j+1));
    [source, frame.data].forEach((data,i)=>{
      const rgb=array(3,c=>Math.round(group.reduce((sum,k)=>sum+data[k+c],0)/group.length));
      ctx.fillStyle='rgb('+rgb.join(',')+')';
      ctx.fillRect(144+24*j,252+i*32,24,24);
    });
  }
  return canvas.toDataURL('image/webp',.91).split(',')[1];
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {});
  try {
    const page = await browser.newPage();
    const file = fs.readFileSync('images/forest-color-example.webp');
    await page.setContent('<img src="data:image/webp;base64,'+file.toString('base64')+'">');
    const data = await page.locator('img').evaluate(makeAtlas);
    fs.writeFileSync('images/forest-ot-v1.webp',Buffer.from(data,'base64'));
  } finally {
    await browser.close();
  }
})();
