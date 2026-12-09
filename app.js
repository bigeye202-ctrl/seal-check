// 봉인스티커(붉은 XXXX) 검출 + 빠진 자리 추정
function detectSeals(rgba, w, h, opt) {
  opt = Object.assign({ hLo: 12, hHi: 345, sMin: 0.3, vMin: 0.35, gapRatio: 1.6 }, opt || {});
  const N = w * h;
  const mask = new Uint8Array(N);
  const white = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    const s = mx === 0 ? 0 : d / mx;
    if (mx > 0.72 && s < 0.2) white[i] = 1;
    if (d === 0 || s < opt.sMin || mx < opt.vMin) continue;
    let hh;
    if (mx === r) hh = 60 * (((g - b) / d + 6) % 6);
    else if (mx === g) hh = 60 * ((b - r) / d + 2);
    else hh = 60 * ((r - g) / d + 4);
    if (hh < opt.hLo || hh > opt.hHi) mask[i] = 1;
  }
  const rad = Math.max(1, Math.round(w / 280));
  const tmp = new Uint8Array(N), dil = new Uint8Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0; for (let k = -rad; k <= rad && !v; k++) { const xx = x + k; if (xx >= 0 && xx < w && mask[y * w + xx]) v = 1; }
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0; for (let k = -rad; k <= rad && !v; k++) { const yy = y + k; if (yy >= 0 && yy < h && tmp[yy * w + x]) v = 1; }
    dil[y * w + x] = v;
  }
  const lab = new Int32Array(N); const comps = []; const stack = [];
  for (let i = 0; i < N; i++) {
    if (!dil[i] || lab[i]) continue;
    const id = comps.length + 1; lab[i] = id; stack.length = 0; stack.push(i);
    let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0, red = 0, sx = 0, sy = 0;
    while (stack.length) {
      const p = stack.pop(); const x = p % w, y = (p / w) | 0;
      area++; if (mask[p]) red++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && dil[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack.push(p - 1); }
      if (x < w - 1 && dil[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && dil[p - w] && !lab[p - w]) { lab[p - w] = id; stack.push(p - w); }
      if (y < h - 1 && dil[p + w] && !lab[p + w]) { lab[p + w] = id; stack.push(p + w); }
    }
    comps.push({ x0, y0, x1, y1, area, red, cx: sx / area, cy: sy / area });
  }
  const minDim = w / 60, maxDim = w / 6;
  const cand = [];
  for (const c of comps) {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    const long = Math.max(bw, bh), short = Math.min(bw, bh);
    if (long < minDim * 1.4 || long > maxDim) continue;
    if (long / short < 1.8) continue;
    if (c.red / (bw * bh) > 0.75) continue;
    const m = Math.round(short * 0.8) + 2; let tot = 0, wh = 0;
    for (let y = Math.max(0, c.y0 - m); y <= Math.min(h - 1, c.y1 + m); y++)
      for (let x = Math.max(0, c.x0 - m); x <= Math.min(w - 1, c.x1 + m); x++) {
        if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) continue;
        tot++; if (white[y * w + x]) wh++;
      }
    if (tot && wh / tot < 0.45) continue;
    cand.push(c);
  }
  const out = { seals: cand, missing: [], pitch: 0, rows: [] };
  if (cand.length < 4) return out;
  const nn = [];
  for (const a of cand) {
    let best = 1e9, bv = null;
    for (const b of cand) { if (a === b) continue; const dx = b.cx - a.cx, dy = b.cy - a.cy, d = Math.hypot(dx, dy); if (d < best) { best = d; bv = [dx, dy]; } }
    if (bv) nn.push({ d: best, v: bv });
  }
  nn.sort((p, q) => p.d - q.d);
  const med = nn[nn.length >> 1].d;
  let ux = 0, uy = 0;
  for (const e of nn) if (e.d > med * 0.7 && e.d < med * 1.4) {
    let [dx, dy] = e.v; if (dx < 0 || (dx === 0 && dy < 0)) { dx = -dx; dy = -dy; }
    ux += dx; uy += dy;
  }
  const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L; const vx = -uy, vy = ux;
  out.pitch = med;
  const pts = cand.map(c => ({ c, p: c.cx * ux + c.cy * uy, q: c.cx * vx + c.cy * vy }));
  pts.sort((a, b) => a.q - b.q);
  const rows = []; let cur = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].q - pts[i - 1].q > med * 0.7) { rows.push(cur); cur = []; }
    cur.push(pts[i]);
  }
  rows.push(cur);
  for (const r of rows) {
    r.sort((a, b) => a.p - b.p);
    out.rows.push(r.length);
    if (r.length < 3) continue;
    const ds = []; for (let i = 1; i < r.length; i++) ds.push(r[i].p - r[i - 1].p);
    const sd = ds.slice().sort((a, b) => a - b); const m = sd[sd.length >> 1];
    for (let i = 1; i < r.length; i++) {
      const d = r[i].p - r[i - 1].p;
      if (d > m * opt.gapRatio) {
        const n = Math.round(d / m);
        for (let k = 1; k < n; k++) {
          const t = k / n;
          out.missing.push({ cx: r[i - 1].c.cx + (r[i].c.cx - r[i - 1].c.cx) * t, cy: r[i - 1].c.cy + (r[i].c.cy - r[i - 1].c.cy) * t, size: m });
        }
      }
    }
  }
  return out;
}

const $=id=>document.getElementById(id);
const vid=$('vid'),base=$('base'),ov=$('ov'),work=document.createElement('canvas');
let live=false,stream=null,busy=false,lastT=0,sndOn=true,actx=null,badStreak=0,lastBeep=0;
function beep(){
  try{
    if(!actx)actx=new (window.AudioContext||window.webkitAudioContext)();
    const o=actx.createOscillator(),g=actx.createGain();
    o.type='square';o.frequency.value=880;g.gain.value=0.25;o.connect(g);g.connect(actx.destination);
    o.start();o.stop(actx.currentTime+0.35);
  }catch(e){}
  try{if(navigator.vibrate)navigator.vibrate([200,100,200])}catch(e){}
}
function alarmCheck(n){
  if(n>0)badStreak++;else badStreak=0;
  const now=Date.now();
  if(sndOn&&badStreak>=3&&now-lastBeep>1500){lastBeep=now;beep()}
}
function sensOpt(){return {sMin:parseFloat($('sens').value)}}
function analyze(src,sw,sh){
  const W=Math.min(sw,900),H=Math.round(sh*W/sw);
  work.width=W;work.height=H;
  const c=work.getContext('2d',{willReadFrequently:true});
  c.drawImage(src,0,0,W,H);
  const d=c.getImageData(0,0,W,H);
  return {r:detectSeals(d.data,W,H,sensOpt()),W,H};
}
function draw(res,W,H){
  const r=res.r;
  ov.width=W;ov.height=H;
  const g=ov.getContext('2d');g.clearRect(0,0,W,H);
  g.lineWidth=Math.max(2,W/300);
  g.strokeStyle='#2fd27a';
  for(const s of r.seals){const p=3;g.strokeRect(s.x0-p,s.y0-p,s.x1-s.x0+2*p,s.y1-s.y0+2*p)}
  g.strokeStyle='#ff4d4d';g.fillStyle='rgba(255,77,77,.25)';g.font='bold '+Math.round(W/22)+'px sans-serif';
  for(const m of r.missing){const rad=m.size*0.4;g.beginPath();g.arc(m.cx,m.cy,rad,0,7);g.fill();g.stroke();g.fillStyle='#fff';g.fillText('?',m.cx-W/70,m.cy+W/60);g.fillStyle='rgba(255,77,77,.25)'}
  $('nOk').textContent=r.seals.length;$('nBad').textContent=r.missing.length;
  const v=$('verdict');
  if(r.seals.length<4){v.textContent='스티커가 거의 안 보입니다. 가까이서 정면으로 찍어 주세요';v.className='verdict'}
  else if(r.missing.length){v.textContent='확인 필요: 스티커 빠진 의심 '+r.missing.length+'곳';v.className='verdict alert'}
  else{v.textContent='이상 없음 (보이는 범위 기준)';v.className='verdict good'}
}
function loop(t){
  if(!live)return;
  requestAnimationFrame(loop);
  if(t-lastT<250||busy||vid.videoWidth===0)return;
  lastT=t;busy=true;
  try{const res=analyze(vid,vid.videoWidth,vid.videoHeight);draw(res,res.W,res.H);alarmCheck(res.r.missing.length)}finally{busy=false}
}
async function startLive(){
  $('msg').className='msg';
  try{
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error('no');
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
    vid.srcObject=stream;await vid.play();
    $('empty').style.display='none';base.style.display='none';vid.style.display='block';
    badStreak=0;live=true;$('bLive').textContent='카메라 끄기';requestAnimationFrame(loop);
  }catch(e){
    $('msg').className='msg warn';
    $('msg').textContent='카메라를 켤 수 없습니다. 브라우저의 카메라 권한을 허용했는지 확인해 주세요. 대신 "사진 촬영·불러오기"로 검사할 수 있습니다.';
  }
}
function stopLive(){live=false;if(stream)stream.getTracks().forEach(t=>t.stop());vid.style.display='none';$('bLive').textContent='실시간 카메라 켜기'}
$('bSnd').onclick=()=>{sndOn=!sndOn;$('bSnd').textContent='경고음: '+(sndOn?'켜짐':'꺼짐');if(sndOn)beep()};
$('bLive').onclick=()=>live?stopLive():startLive();
$('shot').onchange=e=>{
  const f=e.target.files[0];if(!f)return;
  stopLive();
  const img=new Image();
  img.onload=()=>{
    $('empty').style.display='none';
    const W=Math.min(img.naturalWidth,1100),H=Math.round(img.naturalHeight*W/img.naturalWidth);
    base.width=W;base.height=H;base.getContext('2d').drawImage(img,0,0,W,H);base.style.display='block';
    const res=analyze(base,W,H);draw(res,res.W,res.H);
    ov.style.aspectRatio=W+'/'+H;
    URL.revokeObjectURL(img.src);
  };
  img.src=URL.createObjectURL(f);
};
$('sens').oninput=()=>{if(!live&&base.style.display==='block'){const res=analyze(base,base.width,base.height);draw(res,res.W,res.H)}};
