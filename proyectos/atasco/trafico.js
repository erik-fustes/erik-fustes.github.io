// Modelo de tráfico en anillo — núcleo de simulación (sin gráficos)
// Montaje de Sugiyama et al. (2008): 22 coches en un circuito de 230 m.
// Conductores: Intelligent Driver Model (Treiber, Hennecke & Helbing, 2000) + ruido humano.

export const L = 230;        // longitud del anillo (m)
export const N = 22;         // número de coches
export const LEN = 4.5;      // longitud de un coche (m)

// Parámetros IDM calibrados para que el flujo libre (~24 km/h) sea inestable, como en el experimento
export const P = {
  v0: 11,      // velocidad deseada (m/s) ≈ 40 km/h
  T: 0.6,      // tiempo de reacción/seguridad deseado (s)
  s0: 1.5,     // distancia mínima parado (m)
  a: 0.5,      // aceleración máxima cómoda (m/s²)
  b: 1.5,      // deceleración cómoda (m/s²)
  sigma: 0.35, // imperfección humana: ruido en la aceleración (m/s²)
};

export function idm(v, s, dv, p = P) {
  const ss = p.s0 + Math.max(0, v * p.T + v * dv / (2 * Math.sqrt(p.a * p.b)));
  return p.a * (1 - Math.pow(v / p.v0, 4) - Math.pow(ss / Math.max(s, 0.1), 2));
}

export function crear(v = 8) {
  const st = {
    x: new Float64Array(N), v: new Float64Array(N), acc: new Float64Array(N),
    t: 0, player: 0, mode: "auto", input: { gas: false, brake: false },
    ema: v, forceBrake: 0, choques: 0, frenazos: 0,
  };
  for (let i = 0; i < N; i++) { st.x[i] = i * L / N; st.v[i] = v; }
  return st;
}

export const gap = (st, i) => ((st.x[(i + 1) % N] - st.x[i] + L) % L) - LEN;

function gauss(rnd) {
  return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
}

export function paso(st, dt, rnd = Math.random) {
  const { x, v, acc } = st;
  let mean = 0; for (let i = 0; i < N; i++) mean += v[i]; mean /= N;
  st.ema += (mean - st.ema) * Math.min(1, dt / 30);   // media móvil de ~30 s

  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, s = gap(st, i), dv = v[i] - v[j];
    let a;
    if (i === st.player && st.forceBrake > 0) {
      a = -5; st.forceBrake -= dt;
    } else if (i === st.player && st.mode === "manual") {
      a = st.input.brake ? -4.5 : st.input.gas ? 1.6 : -0.35;   // freno motor al soltar
      if (v[i] > 16 && a > 0) a = 0;
    } else if (i === st.player && st.mode === "absorbente") {
      // Estrategia tipo Stern et al. (2018): ir a la velocidad media del tráfico,
      // dejando un hueco amplio que absorbe los frenazos del de delante.
      const u = Math.max(1.5, st.ema);
      a = Math.min(0.5 * (u - v[i]), idm(v[i], s, dv, { ...P, T: 1.6, v0: 20 }));
    } else {
      a = idm(v[i], s, dv) + P.sigma * gauss(rnd);
    }
    acc[i] = a;
  }
  for (let i = 0; i < N; i++) {
    v[i] = Math.max(0, v[i] + acc[i] * dt);
    x[i] = (x[i] + v[i] * dt) % L;
  }
  // Seguridad: nadie atraviesa al de delante (si pasa, cuenta como choque)
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    if (gap(st, i) < 0.2) {
      if (i === st.player && v[i] > v[j] + 0.5) st.choques++;
      x[i] = (x[j] - LEN - 0.2 + L) % L;
      v[i] = Math.min(v[i], v[j]);
    }
  }
  st.t += dt;
}

export function stats(st) {
  let m = 0, mn = 1e9, parados = 0;
  for (let i = 0; i < N; i++) { m += st.v[i]; mn = Math.min(mn, st.v[i]); if (st.v[i] < 1) parados++; }
  m /= N;
  let sd = 0; for (let i = 0; i < N; i++) sd += (st.v[i] - m) ** 2;
  return { media: m, min: mn, sd: Math.sqrt(sd / N), parados };
}
