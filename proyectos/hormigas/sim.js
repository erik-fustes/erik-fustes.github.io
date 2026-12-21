// Simulador de feromonas de hormigas
// Modelo: agentes (hormigas) + dos campos escalares de feromona sobre una rejilla.
//   - phHome: la depositan las hormigas que BUSCAN comida  -> marca el camino de vuelta al nido
//   - phFood: la depositan las hormigas que VUELVEN con comida -> marca el camino a la comida
// Cada tick: depósito, evaporación, difusión, sensado y movimiento.

(() => {
  // ---------- Parámetros del mundo ----------
  const GW = 200, GH = 125;           // tamaño de la rejilla
  const N = GW * GH;
  const CELL = 5;                     // px por celda en el canvas
  const MAX_PH = 50;                  // tope de feromona por celda
  const SENSOR_DIST = 4.5;            // distancia de los sensores (celdas)
  const SENSOR_ANG = 0.6;             // ángulo de los sensores laterales (rad)
  const SPEED = 0.75;                 // celdas por tick
  const NEST_R = 6;                   // radio del nido
  const FOOD_PER_CELL = 25;

  // Parámetros ajustables desde la interfaz
  const P = {
    evap: 0.012,        // ρ: fracción que se evapora por tick
    diff: 0.10,         // D: fracción que se reparte a las vecinas por tick
    q0: 1.0,            // depósito inicial
    tau: 260,           // decaimiento del depósito con el tiempo desde la última fuente
    explore: 0.25,      // ruido angular (exploración)
    lost: 1100,         // ticks sin tocar nido/comida para considerarse perdida
    ants: 500,
    speed: 3,           // ticks por frame
    heat: "ambas",
    showAnts: true,
  };

  // ---------- Estado ----------
  const wall = new Uint8Array(N);
  const food = new Uint16Array(N);
  let phHome = new Float32Array(N), phFood = new Float32Array(N);
  let tmp = new Float32Array(N);
  const nest = { x: 30, y: 62 };
  let ants = [];
  let delivered = 0, ticks = 0, paused = false;

  const idx = (x, y) => (y | 0) * GW + (x | 0);
  const inside = (x, y) => x >= 0 && y >= 0 && x < GW && y < GH;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function newAnt() {
    const a = Math.random() * Math.PI * 2;
    return { x: nest.x + Math.cos(a) * 2, y: nest.y + Math.sin(a) * 2, ang: a, carry: false, t: 0 };
  }

  function setAntCount(n) {
    while (ants.length < n) ants.push(newAnt());
    if (ants.length > n) ants.length = n;
  }

  // ---------- Paso de simulación ----------
  function sense(field, ant, offset) {
    const a = ant.ang + offset;
    const sx = ant.x + Math.cos(a) * SENSOR_DIST, sy = ant.y + Math.sin(a) * SENSOR_DIST;
    if (!inside(sx, sy)) return -1;
    const i = idx(sx, sy);
    if (wall[i]) return -1;
    if (!ant.carry && food[i]) return 1e6;   // ve la comida directamente
    return field[i];
  }

  function stepAnt(ant) {
    ant.t++;
    const lost = ant.t > P.lost;

    // 1) Depósito: más fuerte cuanto más cerca (en tiempo) de la última fuente.
    if (!lost) {
      const i = idx(ant.x, ant.y);
      const q = P.q0 * Math.exp(-ant.t / P.tau);
      const f = ant.carry ? phFood : phHome;
      f[i] = Math.min(MAX_PH, f[i] + q);
    }

    // 2) Sensado: la hormiga sigue el campo "contrario" a lo que deposita.
    const field = ant.carry ? phHome : phFood;
    const dxN = nest.x - ant.x, dyN = nest.y - ant.y;
    const dNest = Math.hypot(dxN, dyN);

    if (ant.carry && dNest < NEST_R * 2.2) {
      // cerca del nido: lo reconoce y va directa
      ant.ang = Math.atan2(dyN, dxN);
    } else {
      const L = sense(field, ant, -SENSOR_ANG), C = sense(field, ant, 0), R = sense(field, ant, SENSOR_ANG);
      if (C >= L && C >= R) { /* sigue recto */ }
      else if (L > R) ant.ang -= 0.35;
      else if (R > L) ant.ang += 0.35;
      else ant.ang += (Math.random() < 0.5 ? -1 : 1) * 0.35;
    }
    // ruido de exploración (las perdidas exploran más)
    ant.ang += rnd(-1, 1) * P.explore * (lost ? 1.8 : 1);

    // 3) Movimiento con colisión
    const nx = ant.x + Math.cos(ant.ang) * SPEED, ny = ant.y + Math.sin(ant.ang) * SPEED;
    if (!inside(nx, ny) || wall[idx(nx, ny)]) {
      ant.ang += Math.PI + rnd(-0.6, 0.6);
      return;
    }
    ant.x = nx; ant.y = ny;

    // 4) Interacción con comida y nido
    const j = idx(ant.x, ant.y);
    if (!ant.carry && food[j]) {
      food[j]--; ant.carry = true; ant.t = 0; ant.ang += Math.PI;
    } else if (Math.hypot(nest.x - ant.x, nest.y - ant.y) < NEST_R) {
      if (ant.carry) { ant.carry = false; delivered++; ant.ang += Math.PI; }
      ant.t = 0;
    }
  }

  // Evaporación + difusión (kernel de 4 vecinos) en un solo pase
  function updateField(f) {
    const D = P.diff, keep = 1 - P.evap;
    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const i = y * GW + x;
        if (wall[i]) { tmp[i] = 0; continue; }
        const v = f[i];
        const l = x > 0 ? f[i - 1] : v, r = x < GW - 1 ? f[i + 1] : v;
        const u = y > 0 ? f[i - GW] : v, d = y < GH - 1 ? f[i + GW] : v;
        const nv = (1 - D) * v + D * 0.25 * (l + r + u + d);
        tmp[i] = nv * keep < 1e-4 ? 0 : nv * keep;
      }
    }
    const s = tmp; tmp = f; return s;
  }

  function tick() {
    for (const a of ants) stepAnt(a);
    phHome = updateField(phHome);
    phFood = updateField(phFood);
    ticks++;
  }

  // ---------- Render ----------
  const canvas = document.getElementById("mundo");
  const ctx = canvas.getContext("2d");
  canvas.width = GW * CELL; canvas.height = GH * CELL;
  const off = document.createElement("canvas");
  off.width = GW; off.height = GH;
  const octx = off.getContext("2d");
  const img = octx.createImageData(GW, GH);
  // escala logarítmica: rastros débiles visibles, saturación hacia ~12 unidades
  const K = 20, LOGK = Math.log1p(K * 12);

  function render() {
    const d = img.data;
    const showF = P.heat === "ambas" || P.heat === "comida";
    const showH = P.heat === "ambas" || P.heat === "casa";
    for (let i = 0; i < N; i++) {
      let r = 16, g = 18, b = 24;
      if (wall[i]) { r = 92; g = 96; b = 110; }
      else {
        if (showH) { const h = Math.min(1, Math.log1p(phHome[i] * K) / LOGK); r += 10 * h; g += 70 * h; b += 190 * h; }
        if (showF) { const f = Math.min(1, Math.log1p(phFood[i] * K) / LOGK); r += 255 * f; g += 130 * f; b += 10 * f; }
        if (food[i]) { const k = 0.5 + 0.5 * food[i] / FOOD_PER_CELL; r = 70 * k; g = 230 * k; b = 90 * k; }
      }
      const o = i * 4;
      d[o] = r > 255 ? 255 : r; d[o + 1] = g > 255 ? 255 : g; d[o + 2] = b > 255 ? 255 : b; d[o + 3] = 255;
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = P.heat !== "ninguna";
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

    // muros nítidos encima (sin suavizado)
    ctx.fillStyle = "#5c606e";
    for (let i = 0; i < N; i++) if (wall[i]) ctx.fillRect((i % GW) * CELL, ((i / GW) | 0) * CELL, CELL, CELL);

    // nido
    ctx.beginPath();
    ctx.arc(nest.x * CELL, nest.y * CELL, NEST_R * CELL, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(140, 90, 50, .85)"; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = "#e0b080"; ctx.stroke();

    // hormigas
    let nCarry = 0, nLost = 0;
    for (const a of ants) {
      const lost = a.t > P.lost;
      if (lost) nLost++; else if (a.carry) nCarry++;
      if (!P.showAnts) continue;
      ctx.fillStyle = lost ? "#ff3df2" : a.carry ? "#ffd23d" : "#f4f4f4";
      const px = a.x * CELL, py = a.y * CELL;
      ctx.fillRect(px - 2, py - 2, 4, 4);
      ctx.fillRect(px + Math.cos(a.ang) * 3 - 1, py + Math.sin(a.ang) * 3 - 1, 2, 2); // "cabeza"
    }

    const $ = id => document.getElementById(id);
    $("s-comida").textContent = delivered;
    $("s-busca").textContent = ants.length - nCarry - nLost;
    $("s-lleva").textContent = nCarry;
    $("s-perd").textContent = nLost;
    $("s-tick").textContent = ticks.toLocaleString("es-ES");
    let quedan = 0; for (let i = 0; i < N; i++) quedan += food[i];
    $("s-queda").textContent = quedan;
  }

  function loop() {
    if (!paused) for (let k = 0; k < P.speed; k++) tick();
    render();
    requestAnimationFrame(loop);
  }

  // ---------- Edición del entorno ----------
  let tool = "comida", brush = 3, drawing = false;

  function paint(gx, gy) {
    if (tool === "nido") {
      if (inside(gx, gy) && !wall[idx(gx, gy)]) { nest.x = gx; nest.y = gy; }
      return;
    }
    for (let dy = -brush; dy <= brush; dy++)
      for (let dx = -brush; dx <= brush; dx++) {
        if (dx * dx + dy * dy > brush * brush) continue;
        const x = gx + dx, y = gy + dy;
        if (!inside(x, y)) continue;
        if (Math.hypot(x - nest.x, y - nest.y) < NEST_R + 1 && tool !== "borrar") continue;
        const i = idx(x, y);
        if (tool === "pared") { wall[i] = 1; food[i] = 0; phHome[i] = phFood[i] = 0; }
        else if (tool === "comida") { if (!wall[i]) food[i] = FOOD_PER_CELL; }
        else if (tool === "borrar") { wall[i] = 0; food[i] = 0; }
      }
    // saca a las hormigas atrapadas en paredes nuevas
    if (tool === "pared") for (const a of ants) if (wall[idx(a.x, a.y)]) Object.assign(a, newAnt());
  }

  function toGrid(e) {
    const r = canvas.getBoundingClientRect();
    return [Math.floor((e.clientX - r.left) / r.width * GW), Math.floor((e.clientY - r.top) / r.height * GH)];
  }
  let last = null;
  function strokeTo(g) {
    if (!last || tool === "nido") { paint(...g); last = g; return; }
    const steps = Math.max(Math.abs(g[0] - last[0]), Math.abs(g[1] - last[1]), 1);
    for (let s = 1; s <= steps; s++)
      paint(Math.round(last[0] + (g[0] - last[0]) * s / steps), Math.round(last[1] + (g[1] - last[1]) * s / steps));
    last = g;
  }
  canvas.addEventListener("pointerdown", e => { drawing = true; last = null; canvas.setPointerCapture(e.pointerId); strokeTo(toGrid(e)); });
  canvas.addEventListener("pointermove", e => { if (drawing) strokeTo(toGrid(e)); });
  canvas.addEventListener("pointerup", () => { drawing = false; last = null; });

  // ---------- Escenarios ----------
  function clearAll() {
    wall.fill(0); food.fill(0); phHome.fill(0); phFood.fill(0);
    delivered = 0; ticks = 0;
  }
  function rect(x0, y0, x1, y1, v, arr = wall) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inside(x, y)) arr[idx(x, y)] = v;
  }
  function blob(cx, cy, r) {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && inside(x, y)) food[idx(x, y)] = FOOD_PER_CELL;
  }
  const ESCENARIOS = {
    campo() {
      clearAll(); nest.x = 30; nest.y = 62;
      blob(165, 30, 6); blob(150, 100, 5);
      rect(95, 35, 99, 90, 1);
    },
    puente() {
      // Experimento del doble puente (Deneubourg et al., 1990; Goss et al., 1989):
      // dos caminos entre nido y comida, uno corto y otro largo.
      clearAll(); nest.x = 18; nest.y = 62;
      rect(40, 0, 160, GH - 1, 1);
      rect(40, 57, 160, 67, 0);                  // rama corta (recta)
      rect(40, 12, 50, 67, 0);                   // rama larga: sube...
      rect(40, 12, 160, 22, 0);                  // ...cruza...
      rect(150, 12, 160, 67, 0);                 // ...y baja
      blob(182, 62, 7);
    },
    laberinto() {
      clearAll(); nest.x = 15; nest.y = 15;
      for (let k = 0; k < 7; k++) {
        const x = 35 + k * 22;
        if (k % 2 === 0) rect(x, 0, x + 3, GH - 28, 1); else rect(x, 27, x + 3, GH - 1, 1);
      }
      blob(188, 110, 6);
    },
    vacio() { clearAll(); nest.x = GW / 2; nest.y = GH / 2; },
  };

  function reset(name) {
    ESCENARIOS[name]();
    ants = []; setAntCount(P.ants);
  }

  // ---------- Controles ----------
  const $ = id => document.getElementById(id);
  document.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => {
    tool = b.dataset.tool;
    document.querySelectorAll("[data-tool]").forEach(x => x.classList.toggle("activo", x === b));
  });
  document.querySelectorAll("[data-esc]").forEach(b => b.onclick = () => reset(b.dataset.esc));
  document.querySelectorAll("[data-heat]").forEach(b => b.onclick = () => {
    P.heat = b.dataset.heat;
    document.querySelectorAll("[data-heat]").forEach(x => x.classList.toggle("activo", x === b));
  });

  const sliders = {
    evap: v => P.evap = v, diff: v => P.diff = v, explore: v => P.explore = v,
    tau: v => P.tau = v, lost: v => P.lost = v, speed: v => P.speed = v,
    ants: v => { P.ants = v; setAntCount(v); }, brush: v => brush = v,
  };
  for (const [k, fn] of Object.entries(sliders)) {
    const el = $("r-" + k), out = $("v-" + k);
    const upd = () => { const v = +el.value; fn(v); out.textContent = el.dataset.pct ? (v * 100).toFixed(1) + "%" : v; };
    el.oninput = upd; upd();
  }
  $("pausa").onclick = () => { paused = !paused; $("pausa").textContent = paused ? "▶ Seguir" : "⏸ Pausa"; };
  $("limpiar").onclick = () => { phHome.fill(0); phFood.fill(0); };
  $("verh").onchange = e => P.showAnts = e.target.checked;

  reset("campo");
  // ?esc=puente&warmup=3000 → abre un escenario y simula N ticks antes de empezar
  const qs = new URLSearchParams(location.search);
  if (ESCENARIOS[qs.get("esc")]) reset(qs.get("esc"));
  for (let k = 0, w = Math.min(+qs.get("warmup") || 0, 20000); k < w; k++) tick();
  requestAnimationFrame(loop);
})();
