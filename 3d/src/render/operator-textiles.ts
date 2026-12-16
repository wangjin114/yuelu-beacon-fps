// The sleeve wraps once around the forearm. Its pattern and seam allowances
// share UVs, so the stitching follows compressed fabric when the arm bends.
export function ripstop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const pixels = ctx.createImageData(w, h);
  const palette = [[24,36,47],[47,62,75],[64,79,92],[79,95,105],[106,117,118]];
  let seed = 608;
  const noise = () => ((seed = Math.imul(seed,1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  const field = Float32Array.from({ length: 65536 }, noise);
  function tile(x: number, y: number, size: number) {
    const a = Math.floor(x), b = Math.floor(y);
    const at = (i: number, j: number) => field[(i % size) + (j % (size * 2)) * 128];
    const u = x - a, v = y - b;
    return (at(a,b) * (1-u) + at(a+1,b) * u) * (1-v)
      + (at(a,b+1) * (1-u) + at(a+1,b+1) * u) * v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = 2 * y / h;
    const camo = 0.55 * tile(u*5,v*5,5) + 0.27 * tile(u*14,v*14,14)
      + 0.13 * tile(u*41,v*41,41) + 0.05 * tile(u*86,v*86,86);
    const color = palette[camo < 0.34 ? 0 : camo < 0.48 ? 1 : camo < 0.57 ? 2 : camo < 0.68 ? 3 : 4];
    const weave = ((x+y) % 3 === 0 ? 7 : -2) + (x%14 < 2 || y%14 < 2 ? -5 : 2);
    const fiber = weave + 20 * (noise() - 0.5);
    const i = 4 * (x + y * w);
    for (let k = 0; k < 3; k++) pixels.data[i+k] = color[k] + fiber;
    pixels.data[i+3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  for (const fraction of [0.175, 0.36, 0.77]) {
    const x = w * fraction;
    ctx.fillStyle = "#0b152169"; ctx.fillRect(x-5,0,7,h);
    ctx.fillStyle = "#c8d0c04f"; ctx.fillRect(x+2,0,2,h);
    for (let y = 0; y < h; y += 8) {
      ctx.fillStyle = "#111a23"; ctx.fillRect(x+5,y,2.5,6);
      ctx.fillStyle = "#a2a6a1"; ctx.fillRect(x+5,y,1.4,5);
      ctx.fillStyle = "#212934"; ctx.fillRect(x-5,y+2,1.5,5);
    }
  }
  // Double-stitched hem and bartacks just above the gathered cuff.
  for (const z of [36,44]) {
    const y = h * (1-z/510);
    ctx.fillStyle = "#0c111d80"; ctx.fillRect(0,y-1,w,4);
    for (let x=0; x<w; x+=8) {
      ctx.fillStyle = "#98a0a7ac"; ctx.fillRect(x,y,5,1.5);
    }
  }
  for (const x of [w*0.175,w*0.36,w*0.77]) {
    ctx.fillStyle = "#111a23"; ctx.fillRect(x-6,h-91,16,22);
    for (let y=h-89;y<h-71;y+=3) {
      ctx.fillStyle = "#c78942"; ctx.fillRect(x-4,y,12,1.8);
    }
  }
}

export function hide(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#aaaaaa"; ctx.fillRect(0,0,w,h);
  for (let i = 0; i < 5500; i++) {
    const x = (i * 73.71 + 2 * Math.cos(i * 0.53)) % w;
    const y = (i * 29.82 + 5 * Math.sin(i * 3.7)) % h;
    ctx.fillStyle = i%3 ? "#5d5d5dc0" : "#dededeb0";
    ctx.fillRect(x,y,1+i%3,1.5);
  }
}

export function instrument(ctx: CanvasRenderingContext2D, w: number) {
  ctx.translate(w/2,w/2);
  const glass = ctx.createLinearGradient(-86,-112,64,100);
  glass.addColorStop(0,"#4c6c7e"); glass.addColorStop(0.42,"#173141");
  glass.addColorStop(0.43,"#0a202e"); glass.addColorStop(1,"#071116");
  ctx.fillStyle = glass; ctx.fillRect(-w/2,-w/2,w,w);
  ctx.strokeStyle = "#8c9ea4"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0,0,117,0,Math.PI*2); ctx.stroke();
  for (let k=0;k<60;k++) {
    ctx.fillStyle = k%5 ? "#7e999d" : "#f0fff5";
    ctx.fillRect(k%5 ? -1 : -4,-112,k%5 ? 2 : 8,k%5 ? 6 : 17);
    ctx.rotate(Math.PI/30);
  }
  ctx.font = "bold 24px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("12",0,-77); ctx.fillText("6",0,78);
  ctx.fillText("3",78,0); ctx.fillText("9",-78,0);
  ctx.font = "bold 14px sans-serif"; ctx.fillStyle = "#82abb5"; ctx.fillText("Y L   /   0 1",0,37);
  for (const [angle, length, width] of [[-1.08,54,10],[0.94,80,6],[2.68,96,3]]) {
    ctx.save(); ctx.rotate(angle);
    ctx.fillStyle = width === 3 ? "#ff932d" : "#ebffff";
    ctx.fillRect(-width/2,-length,width,length+14); ctx.restore();
  }
  ctx.fillStyle = "#ffa045"; ctx.beginPath(); ctx.arc(0,0,7,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = "#ffa045"; ctx.fillRect(-11,-114,22,6);
}

// Finger UVs run from the tip to the wrist. Keep the two flexing zones
// free of rigid panels and continue the piping down either side.
export function fingerPanel(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const base = ctx.createLinearGradient(0,0,w,0);
  for (const [offset, color] of [[0,"#10151c"],[0.15,"#333d49"],[0.5,"#505860"],[0.85,"#333d49"],[1,"#151c24"]] as const)
    base.addColorStop(offset,color);
  ctx.fillStyle = base; ctx.fillRect(0,0,w,h);
  for (const y of [83, 164]) {
    for (let j = -1; j <= 1; j++) {
      ctx.fillStyle = "#121821";ctx.fillRect(12,y+j*6-2,w-24,4);
      ctx.fillStyle = "#64717c";ctx.fillRect(15,y+j*6+2,w-30,1.5);
    }
  }
  for (const [y, length] of [[6,63],[97,53],[179,73]]) {
    ctx.beginPath(); ctx.moveTo(18,y+9); ctx.lineTo(w*0.5,y);ctx.lineTo(w-18,y+9);
    ctx.lineTo(w-15,y+length-7);ctx.lineTo(w*0.5,y+length);ctx.lineTo(15,y+length-7);ctx.closePath();
    ctx.fillStyle = y === 6 ? "#272e36" : "#485663"; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = "#141b25"; ctx.stroke();
    ctx.lineWidth = 1.6;ctx.strokeStyle = "#878e91";ctx.setLineDash([4,4]);ctx.stroke();ctx.setLineDash([]);
    if (y > 10) {
      for (let i=0; i<3; i++) {
        ctx.fillStyle = "#25313d"; ctx.fillRect(27,y+15+i*10,w-54,6);
        ctx.fillStyle = "#74818a"; ctx.fillRect(28,y+21+i*10,w-56,1.5);
      }
    }
  }
  for (let y=0;y<h;y+=3) for (let x=y%2;x<w;x+=4) {
    ctx.fillStyle = "#0c111730";ctx.fillRect(x,y,1,2);
  }
}

export function backPanel(ctx: CanvasRenderingContext2D, w: number, h: number) {
  // Work in pattern coordinates so thread width scales with the canvas.
  ctx.scale(w / 256,h / 256);
  const leather = ctx.createLinearGradient(0,0,16,256);
  leather.addColorStop(0,"#223342");
  leather.addColorStop(0.42,"#485d70");
  leather.addColorStop(1,"#202c37");
  ctx.fillStyle = "#182532";
  ctx.fillRect(0,0,256,256);
  for (let y=0; y<256; y+=4) for (let x=0; x<256; x+=5) {
    ctx.fillStyle = "#495763"; ctx.fillRect(x+(y%8)/2,y,3,1.6);
    ctx.fillStyle = "#0b151e"; ctx.fillRect(x+(y%8)/2,y+1.6,2.5,1.4);
  }
  function patch(points: number[][], fill: string | CanvasGradient) {
    ctx.beginPath();
    for (const [x,y] of points) ctx.lineTo(x,y);
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0c1219"; ctx.lineWidth = 10; ctx.stroke();
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = 2.6; ctx.strokeStyle = "#202a31"; ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = "#a6a29a"; ctx.setLineDash([4,4]); ctx.stroke();
    ctx.setLineDash([]);
  }
  patch([[10,0],[245,0],[232,66],[172,94],[80,94],[24,65]],"#283743");
  patch([[19,53],[68,92],[84,154],[53,236],[5,212]],leather);
  patch([[237,53],[188,92],[172,154],[203,236],[251,212]],leather);
  patch([[62,214],[95,176],[161,176],[194,214],[184,254],[72,254]],"#303e4b");
  for (const side of [-1,1]) {
    ctx.save();
    ctx.translate(128,0); ctx.scale(side,1);
    // Shaped perforations down each suede side panel.
    for (let row=0;row<9;row++) for (let col=0;col<3;col++) {
      const x = 68 + col*10 - 11*Math.sin(row*0.4), y = 104 + row*10 + col*3;
      ctx.fillStyle="#8191a0"; ctx.beginPath(); ctx.arc(x,y+1.3,2.2,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#16202b"; ctx.beginPath(); ctx.arc(x,y,2.2,0,Math.PI*2);ctx.fill();
    }
    ctx.strokeStyle = "#d88f3e"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(59,96);ctx.lineTo(48,136);ctx.stroke();
    ctx.restore();
  }
  patch([[93,96],[163,96],[166,144],[128,169],[90,144]],"#16232d");
  ctx.lineJoin = "miter";
  ctx.lineWidth = 8;
  for (const [y,color] of [[109,"#edece4"],[127,"#f5aa44"]] as const) {
    ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(105,y+13);
    ctx.lineTo(128,y); ctx.lineTo(151,y+13); ctx.stroke();
  }
  ctx.fillStyle = "#ccd4d5"; ctx.font = "bold 14px monospace"; ctx.textAlign = "center";
  ctx.fillText("YL  /  01",128,214);
  for (let i=0;i<14000;i++) {
    ctx.fillStyle = i%2 ? "#e8eced21" : "#11131835";
    ctx.fillRect((i*79.3+Math.sin(i)*47)%256,(i*14.8+Math.cos(4*i)*51)%256,1.5,0.8);
  }
}
