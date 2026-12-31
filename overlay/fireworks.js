/* New Year fireworks for the overlays: at every full hour (UTC) from Jan 1, 2027 00:00 until the end of Jan 1.
   Midnight gets 3 minutes, the other hours 1 minute. Add ?fw=1 to the overlay address to see it right away. */
(function(){
  const FROM = Date.UTC(2027, 0, 1), TO = Date.UTC(2027, 0, 2), MIN = 6e4, HOUR = 36e5;
  const TEST = new URLSearchParams(location.search).get('fw') === '1', T0 = Date.now();
  const on = now => {
    if(TEST) return now - T0 < MIN;
    if(now < FROM || now >= TO) return false;
    return (now - FROM) % HOUR < (now - FROM < HOUR ? 3 * MIN : MIN);
  };
  const COLORS = ['139,92,246', '196,181,253', '255,211,77', '255,99,132', '96,208,255', '74,222,128', '255,255,255'];
  const S = 0.5, W = 1920 * S, H = 1080 * S, G = 95 * S;       // drawn at half size: light on the streaming machine
  const pick = a => a[Math.random() * a.length | 0], rnd = (a, b) => a + Math.random() * (b - a);
  let cv = null, cx, last, next, rockets, sparks;

  function burst(x, y){
    const c = pick(COLORS), c2 = Math.random() < 0.4 ? pick(COLORS) : c, n = 60 + (Math.random() * 30 | 0), v = rnd(150, 270) * S, ring = Math.random() < 0.25;
    for(let i = 0; i < n; i++){
      const a = i / n * Math.PI * 2 + rnd(-0.05, 0.05), s = ring ? v : v * Math.sqrt(Math.random());
      sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, life: rnd(1.1, 1.9), c: i % 2 ? c : c2 });
    }
  }
  function start(){
    cv = document.createElement('canvas'); cv.id = 'fireworks'; cv.width = W; cv.height = H;
    cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:45;opacity:.85';
    document.body.appendChild(cv); cx = cv.getContext('2d'); cx.lineCap = 'round';
    last = performance.now(); next = 0; rockets = []; sparks = [];
    requestAnimationFrame(frame);
  }
  function frame(t){
    const dt = Math.min((t - last) / 1000, 0.05), live = on(Date.now()); last = t;
    if(live && (next -= dt) <= 0){
      next = rnd(0.35, 0.95);
      const top = rnd(0.12, 0.48) * H;
      rockets.push({ x: rnd(0.06, 0.94) * W, y: H, vx: rnd(-22, 22) * S, vy: -Math.sqrt(2 * 420 * S * (H - top)), top });
    }
    cx.clearRect(0, 0, W, H); cx.globalCompositeOperation = 'lighter';
    rockets = rockets.filter(r => {
      r.vy += 420 * S * dt; r.x += r.vx * dt; r.y += r.vy * dt;
      if(r.vy >= -40 * S || r.y <= r.top){ burst(r.x, r.y); return false; }
      cx.strokeStyle = 'rgba(255,226,170,.85)'; cx.lineWidth = 1.3;
      cx.beginPath(); cx.moveTo(r.x, r.y); cx.lineTo(r.x - r.vx * 0.05, r.y - r.vy * 0.05); cx.stroke();
      return true;
    });
    const drag = Math.pow(0.32, dt);
    sparks = sparks.filter(p => {
      p.t += dt; if(p.t >= p.life) return false;
      p.vx *= drag; p.vy = p.vy * drag + G * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const k = 1 - p.t / p.life;
      cx.strokeStyle = `rgba(${p.c},${(k > 0.5 ? 1 : k * 2).toFixed(2)})`; cx.lineWidth = 0.8 + k * 1.1;
      cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(p.x - p.vx * 0.09, p.y - p.vy * 0.09); cx.stroke();
      return true;
    });
    if(live || rockets.length || sparks.length) requestAnimationFrame(frame);
    else { cv.remove(); cv = null; }                             // the last sparks are out: nothing is left running
  }
  setInterval(() => { if(!cv && on(Date.now())) start(); }, 500);
})();
