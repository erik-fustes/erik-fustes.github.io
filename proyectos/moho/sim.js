// El moho que diseña redes — simulación de Physarum polycephalum
// Modelo de agentes de Jones (2010), "Characteristics of pattern formation and evolution
// in approximations of Physarum transport networks", Artificial Life 16(2).
// Cada agente: 3 sensores (izq, centro, der) a distancia SO y ángulo SA; gira RA hacia
// el sensor con más quimioatrayente; avanza SS; deposita en el mapa de rastro.
// El mapa se difunde (media 3x3) y decae. Las "fuentes de comida" emiten atrayente.

(() => {
  // ---------- Geografía: península ibérica ----------
  const LON0 = -9.9, LON1 = 3.7, LAT0 = 35.6, LAT1 = 44.1, KX = Math.cos(40 * Math.PI / 180);
  const GW = 420;
  const S = GW / ((LON1 - LON0) * KX);            // celdas por grado de latitud
  const GH = Math.round((LAT1 - LAT0) * S);
  const KM_CELDA = 111 / S;
  const N = GW * GH;
  const proj = (lat, lon) => [(lon - LON0) * KX * S, (LAT1 - lat) * S];

  // Contorno aproximado (lon, lat). Suficiente para separar tierra y mar a esta escala.
  const COSTA = [[-9.3,42.9],[-9.2,43.2],[-8.4,43.5],[-7.7,43.75],[-7.0,43.55],[-5.8,43.65],[-4.5,43.45],
    [-3.8,43.5],[-3.0,43.4],[-2.0,43.35],[-1.78,43.37],[-1.4,43.25],[-0.7,42.9],[0.7,42.85],[1.7,42.5],
    [2.5,42.45],[3.2,42.45],[3.3,42.3],[3.2,42.0],[2.8,41.6],[2.2,41.3],[1.0,41.05],[0.9,40.75],[0.2,40.2],
    [-0.3,39.5],[0.2,38.75],[-0.5,38.3],[-0.7,37.85],[-1.0,37.55],[-1.7,37.3],[-1.9,36.95],[-2.2,36.72],
    [-3.0,36.73],[-4.4,36.7],[-5.0,36.45],[-5.6,36.0],[-6.0,36.2],[-6.3,36.5],[-6.4,36.8],[-7.0,37.2],
    [-7.4,37.18],[-8.0,37.0],[-8.9,37.0],[-8.8,37.9],[-8.9,38.5],[-9.5,38.75],[-9.3,39.3],[-8.9,40.2],
    [-8.7,41.0],[-8.85,41.9]];

  const CIUDADES = [
    ["Madrid",40.42,-3.70],["Barcelona",41.39,2.17],["Valencia",39.47,-0.38],["Sevilla",37.39,-5.98],
    ["Zaragoza",41.65,-0.88],["Málaga",36.72,-4.42],["Murcia",37.98,-1.13],["Bilbao",43.26,-2.93],
    ["Valladolid",41.65,-4.72],["Vigo",42.24,-8.72],["A Coruña",43.36,-8.41],["Granada",37.18,-3.60],
    ["Alicante",38.35,-0.48],["Córdoba",37.89,-4.78],["Oviedo",43.36,-5.85],["Santander",43.46,-3.80],
    ["Pamplona",42.81,-1.64],["Donostia",43.32,-1.98],["Salamanca",40.97,-5.66],["Badajoz",38.88,-6.97],
    ["Lisboa",38.72,-9.14],["Porto",41.15,-8.61],["Almería",36.84,-2.46],["Cádiz",36.53,-6.29],
    ["León",42.60,-5.57],["Burgos",42.34,-3.70],["Toledo",39.86,-4.03],["Albacete",38.99,-1.86],
    ["Logroño",42.47,-2.45],["Lleida",41.62,0.62],["Tarragona",41.12,1.25],["Castellón",39.99,-0.05],
    ["Cáceres",39.47,-6.37],["Huelva",37.26,-6.95],["Jaén",37.77,-3.79],["Girona",41.98,2.82],
  ];

  // ---------- Parámetros (valores de referencia de Jones 2010) ----------
  const P = {
    SA: 45, RA: 45, SO: 9, SS: 1, dep: 5, decay: 0.1, food: 6,
    agents: 30000, speed: 2, labels: true, showAgents: false,
  };

  // ---------- Estado ----------
  const wall = new Uint8Array(N);
  const occ = new Uint8Array(N);        // ocupación: un agente por celda (regla de exclusión de Jones)
  let trail = new Float32Array(N), tmp = new Float32Array(N);
  let nodes = [];       // {x, y, name}
  let ax = new Float32Array(0), ay = new Float32Array(0), ah = new Float32Array(0);
  let nA = 0, ticks = 0, paused = false, scenario = "iberia", seed = null;

  const inside = (x, y) => x >= 0 && y >= 0 && x < GW && y < GH;
  const idx = (x, y) => (y | 0) * GW + (x | 0);
  const free = (x, y) => inside(x, y) && !wall[idx(x, y)];

  function pointInPoly(x, y, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }

  // ---------- Agentes ----------
  function resize(n) {
    for (let i = n; i < nA; i++) occ[idx(ax[i], ay[i])] = 0;   // libera las celdas de los que sobran
    const nx = new Float32Array(n), ny = new Float32Array(n), nh = new Float32Array(n);
    nx.set(ax.subarray(0, Math.min(n, nA))); ny.set(ay.subarray(0, Math.min(n, nA))); nh.set(ah.subarray(0, Math.min(n, nA)));
    ax = nx; ay = ny; ah = nh;
    const old = nA; nA = Math.min(n, nA);
    for (let i = old; i < n; i++) { if (place(i)) nA = i + 1; else break; }
  }
  // Coloca un agente en una celda libre y desocupada: alrededor del punto de inoculación o en cualquier sitio
  function place(i) {
    for (let t = 0; t < 400; t++) {
      let x, y;
      if (seed) { const r = Math.sqrt(Math.random()) * (8 + t * 0.2), a = Math.random() * 6.283; x = seed.x + Math.cos(a) * r; y = seed.y + Math.sin(a) * r; }
      else { x = Math.random() * GW; y = Math.random() * GH; }
      if (free(x, y) && !occ[idx(x, y)]) {
        ax[i] = x; ay[i] = y; ah[i] = Math.random() * 6.283; occ[idx(x, y)] = 1; return true;
      }
    }
    return false;
  }
  function move(i) {               // recoloca un agente existente
    occ[idx(ax[i], ay[i])] = 0;
    if (!place(i)) occ[idx(ax[i], ay[i])] = 1;
  }

  function stepAgents() {
    const SA = P.SA * Math.PI / 180, RA = P.RA * Math.PI / 180, SO = P.SO, SS = P.SS, dep = P.dep;
    const smp = (x, y) => { const xi = x | 0, yi = y | 0; if (xi < 0 || yi < 0 || xi >= GW || yi >= GH) return -1; const i = yi * GW + xi; return wall[i] ? -1 : trail[i]; };
    for (let i = 0; i < nA; i++) {
      const x = ax[i], y = ay[i]; let h = ah[i];
      const F = smp(x + Math.cos(h) * SO, y + Math.sin(h) * SO);
      const FL = smp(x + Math.cos(h - SA) * SO, y + Math.sin(h - SA) * SO);
      const FR = smp(x + Math.cos(h + SA) * SO, y + Math.sin(h + SA) * SO);
      if (F > FL && F > FR) { /* recto */ }
      else if (F < FL && F < FR) h += Math.random() < 0.5 ? -RA : RA;
      else if (FL < FR) h += RA;
      else if (FR < FL) h -= RA;
      const nx = x + Math.cos(h) * SS, ny = y + Math.sin(h) * SS;
      const from = idx(x, y), k = idx(nx, ny);
      if (k === from) { ax[i] = nx; ay[i] = ny; }
      else if (free(nx, ny) && !occ[k]) {
        occ[from] = 0; occ[k] = 1;
        ax[i] = nx; ay[i] = ny;
        trail[k] += dep;               // solo deposita si consigue moverse (Jones 2010)
      } else h = Math.random() * 6.283;   // bloqueado (pared u otro agente): dirección aleatoria
      ah[i] = h;
    }
  }

  function diffuse() {
    const keep = 1 - P.decay;
    for (let y = 0; y < GH; y++) {
      const y0 = y > 0 ? y - 1 : y, y1 = y < GH - 1 ? y + 1 : y;
      for (let x = 0; x < GW; x++) {
        const i = y * GW + x;
        if (wall[i]) { tmp[i] = 0; continue; }
        const x0 = x > 0 ? x - 1 : x, x1 = x < GW - 1 ? x + 1 : x;
        let s = 0;
        s += trail[y0 * GW + x0] + trail[y0 * GW + x] + trail[y0 * GW + x1];
        s += trail[y * GW + x0] + trail[i] + trail[y * GW + x1];
        s += trail[y1 * GW + x0] + trail[y1 * GW + x] + trail[y1 * GW + x1];
        tmp[i] = (s / 9) * keep;
      }
    }
    const t = trail; trail = tmp; tmp = t;
  }

  function feed() {
    for (const n of nodes)
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = n.x + dx, y = n.y + dy;
        if (dx * dx + dy * dy <= 4 && free(x, y)) trail[idx(x, y)] += P.food;
      }
  }

  function tick() {
    if (scenario === "laberinto") teroStep();
    else { feed(); stepAgents(); diffuse(); }
    ticks++;
  }

  // ---------- Métricas de red ----------
  // Red = celdas con rastro por encima de un umbral relativo. Medimos longitud (km)
  // y qué fracción de nodos queda en la mayor componente conexa (como en Tero et al. 2010).
  const comp = new Int32Array(N);
  function metrics() {
    let mx = 0; for (let i = 0; i < N; i++) if (trail[i] > mx) mx = trail[i];
    const th = Math.max(0.5, mx * 0.04);
    let cells = 0;
    comp.fill(0);
    for (let i = 0; i < N; i++) if (trail[i] > th) cells++;
    // componentes que tocan nodos
    let label = 0; const sizes = [];
    const q = new Int32Array(N);
    for (const n of nodes) {
      const s = idx(n.x, n.y);
      if (comp[s] || trail[s] <= th) continue;
      label++; let h = 0, t = 0; q[t++] = s; comp[s] = label;
      while (h < t) {
        const c = q[h++], cx = c % GW, cy = (c / GW) | 0;
        if (cx > 0 && !comp[c - 1] && trail[c - 1] > th) { comp[c - 1] = label; q[t++] = c - 1; }
        if (cx < GW - 1 && !comp[c + 1] && trail[c + 1] > th) { comp[c + 1] = label; q[t++] = c + 1; }
        if (cy > 0 && !comp[c - GW] && trail[c - GW] > th) { comp[c - GW] = label; q[t++] = c - GW; }
        if (cy < GH - 1 && !comp[c + GW] && trail[c + GW] > th) { comp[c + GW] = label; q[t++] = c + GW; }
      }
    }
    const count = new Map();
    for (const n of nodes) { const c = comp[idx(n.x, n.y)]; if (c) count.set(c, (count.get(c) || 0) + 1); }
    const best = Math.max(0, ...count.values());
    return { km: Math.round(cells * KM_CELDA / 2.5), conn: nodes.length ? best / nodes.length : 0 };
    // (/2.5: el rastro tiene ~2-3 celdas de ancho; aproximamos la longitud de la línea central)
  }

  // ---------- Render ----------
  const canvas = document.getElementById("mundo");
  const ctx = canvas.getContext("2d");
  const ESC = 2.5;
  canvas.width = Math.round(GW * ESC); canvas.height = Math.round(GH * ESC);
  const off = document.createElement("canvas"); off.width = GW; off.height = GH;
  const octx = off.getContext("2d"); const img = octx.createImageData(GW, GH);

  function render() {
    let mx = 1e-6; for (let i = 0; i < N; i += 7) if (trail[i] > mx) mx = trail[i];
    const d = img.data, norm = 1 / Math.log1p(mx * 0.6);
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      if (wall[i]) { d[o] = 14; d[o + 1] = 30; d[o + 2] = 52; d[o + 3] = 255; continue; }
      const v = Math.min(1, Math.log1p(trail[i]) * norm);
      // paleta "Physarum": tierra oscura -> amarillo intenso
      d[o] = 28 + 227 * v; d[o + 1] = 24 + 196 * Math.pow(v, 1.2); d[o + 2] = 18 + 40 * Math.pow(v, 3); d[o + 3] = 255;
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

    if (scenario === "laberinto") renderMaze();
    else if (P.showAgents) {
      ctx.fillStyle = "rgba(255,255,255,.35)";
      const step = Math.max(1, Math.floor(nA / 6000));
      for (let i = 0; i < nA; i += step) ctx.fillRect(ax[i] * ESC, ay[i] * ESC, 1.2, 1.2);
    }
    for (const n of nodes) {
      ctx.beginPath(); ctx.arc(n.x * ESC, n.y * ESC, 4, 0, 6.283);
      ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = "#000"; ctx.stroke();
      if (P.labels && n.name) {
        ctx.font = "600 11px system-ui, sans-serif"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.8)";
        ctx.strokeText(n.name, n.x * ESC + 6, n.y * ESC - 5); ctx.fillStyle = "#fff"; ctx.fillText(n.name, n.x * ESC + 6, n.y * ESC - 5);
      }
    }
    if (seed && ticks < 400) {
      ctx.beginPath(); ctx.arc(seed.x * ESC, seed.y * ESC, 14, 0, 6.283);
      ctx.strokeStyle = "rgba(120,255,140,.8)"; ctx.lineWidth = 2; ctx.stroke();
    }
  }

  const $ = id => document.getElementById(id);
  let frame = 0;
  function loop() {
    if (!paused) for (let k = 0; k < P.speed; k++) tick();
    render();
    if (frame++ % 20 === 0) {
      if (scenario === "laberinto") {
        const act = maze.edges.filter(e => e.D > 0.1).length;
        $("l-km").textContent = "tramos de tubo activos";
        $("l-conn").textContent = "flujo entrada → salida";
        $("s-km").textContent = act + " / " + maze.edges.length;
        const f = maze.edges.filter(e => e.a === maze.snk || e.b === maze.snk).reduce((s, e) => s + Math.abs(e.Q || 0), 0);
        $("s-conn").textContent = Math.round(Math.min(1, f / I0) * 100) + "%";
      } else {
        const m = metrics();
        $("l-km").textContent = "km de red";
        $("l-conn").textContent = "nodos conectados";
        $("s-km").textContent = m.km.toLocaleString("es-ES");
        $("s-conn").textContent = Math.round(m.conn * 100) + "%";
      }
      $("s-nodos").textContent = nodes.length;
      $("s-ag").textContent = nA.toLocaleString("es-ES");
      $("s-tick").textContent = ticks.toLocaleString("es-ES");
    }
    requestAnimationFrame(loop);
  }

  // ---------- Escenarios ----------
  function iberia() {
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const lon = x / (KX * S) + LON0, lat = LAT1 - y / S;
      wall[y * GW + x] = pointInPoly(lon, lat, COSTA) ? 0 : 1;
    }
    nodes = CIUDADES.map(([name, lat, lon]) => { const [x, y] = proj(lat, lon); return { name, x: Math.round(x), y: Math.round(y) }; });
    seed = null;   // el plasmodio cubre el territorio como una lámina y luego se retrae hacia una red
  }

  function laberinto() {
    // Laberinto perfecto por DFS sobre celdas gruesas (Nakagaki et al. 2000)
    wall.fill(1);
    const C = 22, cw = Math.floor(GW / C), ch = Math.floor(GH / C);
    const ox = Math.floor((GW - cw * C) / 2), oy = Math.floor((GH - ch * C) / 2), pas = 12;
    const seen = new Uint8Array(cw * ch), st = [0]; seen[0] = 1;
    const open = (cx, cy) => { for (let y = 0; y < pas; y++) for (let x = 0; x < pas; x++) wall[idx(ox + cx * C + 5 + x, oy + cy * C + 5 + y)] = 0; };
    const link = (a, b) => {
      const [x0, y0] = [a % cw, (a / cw) | 0], [x1, y1] = [b % cw, (b / cw) | 0];
      const xa = Math.min(x0, x1) * C + 5, ya = Math.min(y0, y1) * C + 5;
      const w = x0 !== x1 ? C + pas : pas, h = y0 !== y1 ? C + pas : pas;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) wall[idx(ox + xa + x, oy + ya + y)] = 0;
    };
    const edges = [], linked = new Set();
    const addEdge = (a, b) => { const k = Math.min(a, b) + "-" + Math.max(a, b); if (linked.has(k)) return; linked.add(k); link(a, b); edges.push({ a, b, D: 0.8 + Math.random() * 0.4 }); };
    open(0, 0);
    while (st.length) {
      const c = st[st.length - 1], cx = c % cw, cy = (c / cw) | 0;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [cx + dx, cy + dy])
        .filter(([x, y]) => x >= 0 && y >= 0 && x < cw && y < ch && !seen[y * cw + x]);
      if (!nb.length) { st.pop(); continue; }
      const [nx, ny] = nb[Math.floor(Math.random() * nb.length)], n = ny * cw + nx;
      seen[n] = 1; open(nx, ny); addEdge(c, n); st.push(n);
    }
    // Atajos: abrimos ~10% de paredes extra para que existan rutas alternativas (como en Nakagaki 2000)
    for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
      const c = cy * cw + cx;
      if (cx < cw - 1 && Math.random() < 0.1) addEdge(c, c + 1);
      if (cy < ch - 1 && Math.random() < 0.1) addEdge(c, c + cw);
    }
    const p = (cx, cy) => ({ x: ox + cx * C + 5 + pas / 2 | 0, y: oy + cy * C + 5 + pas / 2 | 0 });
    nodes = [{ ...p(0, 0), name: "Entrada" }, { ...p(cw - 1, ch - 1), name: "Salida" }];
    maze = { cw, ch, edges, center: c => p(c % cw, (c / cw) | 0), src: 0, snk: cw * ch - 1, pr: new Float64Array(cw * ch) };
    seed = null;
  }

  // ---------- Modelo de flujo de Tero, Kobayashi y Nakagaki (2007) ----------
  // Cada tramo del laberinto es un tubo con conductancia D y longitud L = 1.
  // Se inyecta un caudal I₀ en la entrada y se extrae en la salida (comida en ambos).
  // 1) Presiones: Σⱼ Dᵢⱼ (pᵢ − pⱼ) = I₀ en la fuente, −I₀ en el sumidero, 0 en el resto (Kirchhoff).
  // 2) Caudal: Qᵢⱼ = Dᵢⱼ (pᵢ − pⱼ).
  // 3) Adaptación: dD/dt = |Q| − D  → los tubos usados engordan, los demás se atrofian.
  let maze = null;
  const I0 = 1, DT = 0.04;
  function teroStep() {
    const { cw, ch, edges, src, snk, pr } = maze, n = cw * ch;
    // Gradiente conjugado sobre el laplaciano ponderado (sumidero fijado a presión 0)
    const diag = new Float64Array(n);
    for (const e of edges) { diag[e.a] += e.D; diag[e.b] += e.D; }
    const Ax = (x, out) => {
      for (let i = 0; i < n; i++) out[i] = diag[i] * x[i];
      for (const e of edges) { out[e.a] -= e.D * x[e.b]; out[e.b] -= e.D * x[e.a]; }
      out[snk] = x[snk];
    };
    const b = new Float64Array(n); b[src] = I0;
    const r = new Float64Array(n), d = new Float64Array(n), q = new Float64Array(n);
    pr[snk] = 0; Ax(pr, q);
    for (let i = 0; i < n; i++) r[i] = b[i] - q[i];
    r[snk] = 0; d.set(r);
    let rr = 0; for (let i = 0; i < n; i++) rr += r[i] * r[i];
    for (let it = 0; it < 400 && rr > 1e-12; it++) {
      Ax(d, q); let dq = 0; for (let i = 0; i < n; i++) dq += d[i] * q[i];
      if (dq <= 0) break;
      const al = rr / dq; let rr2 = 0;
      for (let i = 0; i < n; i++) { pr[i] += al * d[i]; r[i] -= al * q[i]; rr2 += r[i] * r[i]; }
      const be = rr2 / rr; rr = rr2;
      for (let i = 0; i < n; i++) d[i] = r[i] + be * d[i];
    }
    for (const e of edges) {
      e.Q = e.D * (pr[e.a] - pr[e.b]);
      e.D = Math.max(1e-6, e.D + DT * (Math.abs(e.Q) - e.D));
    }
  }

  function renderMaze() {
    for (const e of maze.edges) {
      if (e.D < 0.01) continue;
      const A = maze.center(e.a), B = maze.center(e.b);
      ctx.beginPath(); ctx.moveTo(A.x * ESC, A.y * ESC); ctx.lineTo(B.x * ESC, B.y * ESC);
      ctx.lineCap = "round"; ctx.lineWidth = ESC * (1 + 9 * Math.sqrt(Math.min(1.5, e.D)));
      ctx.strokeStyle = `rgba(255, 214, 60, ${Math.min(1, 0.12 + e.D)})`; ctx.stroke();
    }
  }

  function libre() {
    wall.fill(0);
    for (let x = 0; x < GW; x++) { wall[x] = 1; wall[(GH - 1) * GW + x] = 1; }
    for (let y = 0; y < GH; y++) { wall[y * GW] = 1; wall[y * GW + GW - 1] = 1; }
    nodes = [];
    for (let k = 0; k < 14; k++) nodes.push({ x: 30 + Math.random() * (GW - 60) | 0, y: 25 + Math.random() * (GH - 50) | 0, name: "" });
    seed = null;
  }

  const ESCENARIOS = { iberia, laberinto, libre };
  const POBLACION = { iberia: 5000, laberinto: 5000, libre: 4000 };   // densidades que dan redes finas
  function reset(name = scenario, keepAgents = false) {
    if (name !== scenario && !keepAgents) {
      P.agents = POBLACION[name];
      const el = document.getElementById("r-agents"); el.value = P.agents; el.oninput && el.oninput();
    }
    scenario = name;
    trail.fill(0); occ.fill(0); ticks = 0;
    ESCENARIOS[name]();
    nA = 0; ax = new Float32Array(0); ay = new Float32Array(0); ah = new Float32Array(0);
    resize(P.agents);
    document.querySelectorAll("[data-esc]").forEach(b => b.classList.toggle("activo", b.dataset.esc === name));
  }

  // ---------- Interacción ----------
  let tool = "comida", drawing = false;
  function toGrid(e) {
    const r = canvas.getBoundingClientRect();
    return [Math.floor((e.clientX - r.left) / r.width * GW), Math.floor((e.clientY - r.top) / r.height * GH)];
  }
  function apply(gx, gy, first) {
    if (scenario === "laberinto") {
      // en el laberinto, la pared corta el tubo más cercano
      if (tool !== "pared") return;
      let best = null, bd = 1e9;
      for (const e of maze.edges) {
        const A = maze.center(e.a), B = maze.center(e.b), d = Math.hypot((A.x + B.x) / 2 - gx, (A.y + B.y) / 2 - gy);
        if (d < bd) { bd = d; best = e; }
      }
      if (best && bd < 10) {
        const A = maze.center(best.a), B = maze.center(best.b), mx = (A.x + B.x) / 2 | 0, my = (A.y + B.y) / 2 | 0;
        maze.edges.splice(maze.edges.indexOf(best), 1);
        for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) if (inside(mx + dx, my + dy)) wall[idx(mx + dx, my + dy)] = 1;
        // los tubos atrofiados pueden regenerarse un poco para que el moho pueda buscar otra ruta
        for (const e of maze.edges) e.D = Math.max(e.D, 0.05);
      }
      return;
    }
    if (tool === "comida" && first) { if (free(gx, gy)) nodes.push({ x: gx, y: gy, name: "" }); return; }
    if (tool === "inocular" && first) {
      seed = { x: gx, y: gy };
      const k = Math.floor(nA * 0.3);
      for (let i = 0; i < k; i++) move(Math.floor(Math.random() * nA));
      return;
    }
    const r = 3;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = gx + dx, y = gy + dy; if (!inside(x, y)) continue;
      const i = idx(x, y);
      if (tool === "pared") { wall[i] = 1; trail[i] = 0; }
      else if (tool === "borrar") { wall[i] = 0; }
    }
    if (tool === "borrar") nodes = nodes.filter(n => Math.hypot(n.x - gx, n.y - gy) > 4);
  }
  let last = null;
  canvas.addEventListener("pointerdown", e => { drawing = true; canvas.setPointerCapture(e.pointerId); const g = toGrid(e); apply(...g, true); last = g; });
  canvas.addEventListener("pointermove", e => {
    if (!drawing || tool === "comida" || tool === "inocular") return;
    const g = toGrid(e), steps = Math.max(Math.abs(g[0] - last[0]), Math.abs(g[1] - last[1]), 1);
    for (let s = 1; s <= steps; s++) apply(Math.round(last[0] + (g[0] - last[0]) * s / steps), Math.round(last[1] + (g[1] - last[1]) * s / steps), false);
    last = g;
  });
  canvas.addEventListener("pointerup", () => drawing = false);

  // ---------- Controles ----------
  document.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => {
    tool = b.dataset.tool;
    document.querySelectorAll("[data-tool]").forEach(x => x.classList.toggle("activo", x === b));
  });
  document.querySelectorAll("[data-esc]").forEach(b => b.onclick = () => reset(b.dataset.esc));
  const sl = { SA: v => P.SA = v, RA: v => P.RA = v, SO: v => P.SO = v, dep: v => P.dep = v,
    decay: v => P.decay = v, food: v => P.food = v, speed: v => P.speed = v, agents: v => { P.agents = v; resize(v); } };
  for (const [k, fn] of Object.entries(sl)) {
    const el = $("r-" + k), out = $("v-" + k);
    const upd = () => { const v = +el.value; fn(v); out.textContent = el.dataset.u ? v + el.dataset.u : (el.dataset.pct ? (v * 100).toFixed(0) + "%" : v.toLocaleString("es-ES")); };
    el.oninput = upd; upd();
  }
  $("pausa").onclick = () => { paused = !paused; $("pausa").textContent = paused ? "▶ Seguir" : "⏸ Pausa"; };
  $("reini").onclick = () => reset();
  $("disperso").onclick = () => { seed = null; for (let i = 0; i < nA; i++) move(i); };
  $("etq").onchange = e => P.labels = e.target.checked;
  $("verag").onchange = e => P.showAgents = e.target.checked;

  // ---------- Arranque ----------
  const qs = new URLSearchParams(location.search);
  const esc0 = ESCENARIOS[qs.get("esc")] ? qs.get("esc") : "iberia";
  scenario = "";                    // fuerza a aplicar la población por defecto del escenario
  reset(esc0);
  if (+qs.get("agents")) { P.agents = +qs.get("agents"); $("r-agents").value = P.agents; $("r-agents").oninput(); reset(esc0, true); }
  for (let k = 0, w = Math.min(+qs.get("warmup") || 0, 20000); k < w; k++) tick();
  requestAnimationFrame(loop);
})();
