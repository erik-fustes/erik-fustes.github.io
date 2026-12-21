// Núcleo del simulador de selección natural (sin gráficos)
// Cada criatura tiene 4 genes: velocidad v, tamaño s, sentidos r y color c (0 = claro, 1 = oscuro).
// Coste energético por tick ≈ energía cinética (½·m·v², con m ∝ s³) + mantener los sentidos + metabolismo basal.

export const W = 900, H = 600;

export const CFG_BASE = {
  comida: 0.9,          // comida nueva por tick (media)
  valorComida: 1,       // energía que aporta cada comida
  mutacion: 0.08,       // desviación típica relativa de las mutaciones
  depredacion: false,   // los grandes pueden comerse a los pequeños
  aves: 0,              // intensidad de caza de las aves (0 = sin aves)
  fondo: 0.25,          // tono del entorno para el camuflaje (0 claro, 1 oscuro)
  genes: { v: true, s: true, r: true, c: true },   // qué genes pueden mutar
  maxComida: 500,
};

const K_MOV = 0.006, K_SEN = 0.0025, K_BASAL = 0.0015, E_REPRO = 2.2, E_INICIAL = 1;
export const radio = s => 5 * s;              // px
export const vel = v => 1.4 * v;              // px/tick
export const alcance = r => 40 * r;           // px

export function coste(cr) {
  return K_MOV * cr.s ** 3 * cr.v ** 2 + K_SEN * cr.r + K_BASAL;
}

export function crear(cfg, n = 40, genes = {}, rnd = Math.random, variedad = 0) {
  const st = { cfg: { ...CFG_BASE, ...cfg }, cr: [], food: [], t: 0, id: 0, nacidos: 0, muertes: { hambre: 0, depredador: 0, aves: 0 }, hist: [] };
  for (let i = 0; i < n; i++) {
    const g = { v: 1, s: 1, r: 1, c: 0.5, ...genes };
    if (variedad) for (const k of ["v", "s", "r"]) g[k] *= Math.exp((rnd() * 2 - 1) * variedad);   // población inicial diversa
    st.cr.push(nueva(st, rnd() * W, rnd() * H, g, E_INICIAL, 0, rnd));
  }
  for (let i = 0; i < 120; i++) st.food.push({ x: rnd() * W, y: rnd() * H });
  return st;
}

function nueva(st, x, y, g, e, gen, rnd) {
  return { id: st.id++, x, y, dir: rnd() * Math.PI * 2, e, v: g.v, s: g.s, r: g.r, c: g.c, gen, edad: 0 };
}

function gauss(rnd) { return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()); }

function mutar(p, cfg, rnd) {
  const m = cfg.mutacion, G = cfg.genes, cl = (v, a, b) => Math.max(a, Math.min(b, v));
  return {
    v: G.v ? cl(p.v * (1 + m * gauss(rnd)), 0.2, 4) : p.v,
    s: G.s ? cl(p.s * (1 + m * gauss(rnd)), 0.4, 3) : p.s,
    r: G.r ? cl(p.r * (1 + m * gauss(rnd)), 0.2, 4) : p.r,
    c: G.c ? cl(p.c + m * 1.2 * gauss(rnd), 0, 1) : p.c,
  };
}

// Rejilla espacial para búsquedas rápidas
function rejilla(items, celda) {
  const g = new Map();
  for (const it of items) { const k = ((it.x / celda) | 0) + "," + ((it.y / celda) | 0); (g.get(k) || g.set(k, []).get(k)).push(it); }
  return { g, celda, cerca(x, y, r, fn) {
    const c0 = ((x - r) / celda) | 0, c1 = ((x + r) / celda) | 0, f0 = ((y - r) / celda) | 0, f1 = ((y + r) / celda) | 0;
    for (let i = c0; i <= c1; i++) for (let j = f0; j <= f1; j++) { const l = g.get(i + "," + j); if (l) for (const it of l) fn(it); }
  } };
}

export function paso(st, rnd = Math.random) {
  const cfg = st.cfg;
  // Aparece comida (Poisson aproximado)
  let n = Math.floor(cfg.comida) + (rnd() < cfg.comida % 1 ? 1 : 0);
  while (n-- > 0 && st.food.length < cfg.maxComida) st.food.push({ x: rnd() * W, y: rnd() * H });

  const gF = rejilla(st.food, 40), gC = rejilla(st.cr, 60);
  const comidas = new Set(), muertas = new Set(), hijos = [];

  for (const cr of st.cr) {
    if (muertas.has(cr)) continue;
    cr.edad++;
    const A = alcance(cr.r), R = radio(cr.s);
    // ¿Peligro? (alguien bastante más grande cerca)  ·  ¿Objetivo? (comida o presa)
    let huir = null, dh = 1e9, obj = null, dobj = 1e9;
    if (cfg.depredacion) gC.cerca(cr.x, cr.y, A, o => {
      if (o === cr || muertas.has(o)) return;
      const d = Math.hypot(o.x - cr.x, o.y - cr.y); if (d > A) return;
      if (o.s >= cr.s * 1.25 && d < dh) { dh = d; huir = o; }
      else if (cr.s >= o.s * 1.25 && d < dobj) { dobj = d; obj = o; }
    });
    gF.cerca(cr.x, cr.y, A, f => {
      if (comidas.has(f)) return;
      const d = Math.hypot(f.x - cr.x, f.y - cr.y); if (d < A && d < dobj) { dobj = d; obj = f; }
    });
    if (huir) cr.dir = Math.atan2(cr.y - huir.y, cr.x - huir.x);
    else if (obj) cr.dir = Math.atan2(obj.y - cr.y, obj.x - cr.x);
    else cr.dir += gauss(rnd) * 0.35;

    // Movimiento con rebote en los bordes
    const sp = vel(cr.v);
    cr.x += Math.cos(cr.dir) * sp; cr.y += Math.sin(cr.dir) * sp;
    if (cr.x < R) { cr.x = R; cr.dir = Math.PI - cr.dir; } if (cr.x > W - R) { cr.x = W - R; cr.dir = Math.PI - cr.dir; }
    if (cr.y < R) { cr.y = R; cr.dir = -cr.dir; } if (cr.y > H - R) { cr.y = H - R; cr.dir = -cr.dir; }

    cr.e -= coste(cr);

    // Comer
    if (obj && Math.hypot(obj.x - cr.x, obj.y - cr.y) < R + (obj.s ? radio(obj.s) * 0.5 : 2)) {
      // Cazar: se aprovecha la energía almacenada de la presa más su masa (∝ s³)
      if (obj.s) { if (!muertas.has(obj)) { muertas.add(obj); st.muertes.depredador++; cr.e += Math.max(0, obj.e) + cfg.valorComida * 1.2 * obj.s ** 3; } }
      else if (!comidas.has(obj)) { comidas.add(obj); cr.e += cfg.valorComida; }
    }
    // Reproducción asexual con mutación
    if (cr.e >= E_REPRO) {
      cr.e /= 2;
      hijos.push(nueva(st, cr.x + rnd() * 6 - 3, cr.y + rnd() * 6 - 3, mutar(cr, cfg, rnd), cr.e, cr.gen + 1, rnd));
      st.nacidos++;
    }
    if (cr.e <= 0) { muertas.add(cr); st.muertes.hambre++; }
  }

  // Aves: atacan al azar y capturan con más probabilidad a las presas que contrastan con el fondo
  if (cfg.aves > 0 && st.cr.length) {
    let ataques = cfg.aves * st.cr.length * 0.004;
    ataques = Math.floor(ataques) + (rnd() < ataques % 1 ? 1 : 0);
    for (let k = 0; k < ataques; k++) {
      const p = st.cr[(rnd() * st.cr.length) | 0];
      if (muertas.has(p)) continue;
      const contraste = Math.abs(p.c - cfg.fondo);
      if (rnd() < 0.03 + 0.97 * contraste ** 1.5) { muertas.add(p); st.muertes.aves++; }
    }
  }

  st.food = st.food.filter(f => !comidas.has(f));
  st.cr = st.cr.filter(c => !muertas.has(c)).concat(hijos);
  st.t++;
  if (st.t % 10 === 0) st.hist.push(resumen(st));
  if (st.hist.length > 1200) st.hist.shift();
}

export function resumen(st) {
  const n = st.cr.length, m = k => n ? st.cr.reduce((a, c) => a + c[k], 0) / n : 0;
  return { t: st.t, n, v: m("v"), s: m("s"), r: m("r"), c: m("c"), comida: st.food.length, gen: n ? Math.max(...st.cr.map(c => c.gen)) : 0 };
}
