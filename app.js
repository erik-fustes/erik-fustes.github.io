import { W, H, crear, paso, resumen, radio, alcance, coste } from "./evol.js?v=1";

const $ = id => document.getElementById(id);
const mundo = $("mundo"), ctx = mundo.getContext("2d");
mundo.width = W; mundo.height = H;

// ---------- Escenarios ----------
const ESC = {
  velocidad: {
    titulo: "Velocidad contra energía",
    texto: "Solo muta la velocidad. Ir rápido ayuda a llegar antes a la comida, pero gasta energía cinética (½·m·v²). ¿Dónde se equilibra?",
    cfg: { genes: { v: true, s: false, r: false, c: false } }, variedad: 0.35, pintar: "v",
  },
  tamano: {
    titulo: "Tamaño y depredación",
    texto: "Solo muta el tamaño. Crecer cuesta mucho (la masa va con el cubo del tamaño), pero quien es un 25 % más grande puede comerse a los pequeños. Activa y desactiva la depredación y compara.",
    cfg: { depredacion: true, genes: { v: false, s: true, r: false, c: false } }, variedad: 0.3, pintar: "s",
  },
  polilla: {
    titulo: "La polilla moteada",
    texto: "Solo muta el color. Las aves cazan mejor lo que contrasta con el fondo. Pulsa «Revolución industrial» para oscurecer los troncos con hollín y luego «Aire limpio».",
    cfg: { aves: 1, fondo: 0.15, mutacion: 0.06, genes: { v: false, s: false, r: false, c: true } }, genes: { c: 0.2 }, pintar: "c",
  },
  libre: {
    titulo: "Evolución libre",
    texto: "Mutan todos los genes a la vez. Juega con la comida, la depredación y las aves y mira qué estrategias aparecen.",
    cfg: {}, variedad: 0.3, pintar: "v",
  },
};

let st, esc = "velocidad", pausa = false, velSim = 4, pintar = "v", verSentidos = false, sel = null, fondoObjetivo = null;

function iniciar(nombre) {
  esc = nombre;
  const E = ESC[nombre];
  st = crear(E.cfg, 40, E.genes || {}, Math.random, E.variedad || 0);
  pintar = E.pintar; sel = null; fondoObjetivo = null;
  $("esc-titulo").textContent = E.titulo; $("esc-texto").textContent = E.texto;
  document.querySelectorAll("[data-esc]").forEach(b => b.classList.toggle("activo", b.dataset.esc === nombre));
  $("pintar").value = pintar;
  $("polilla-ctl").style.display = nombre === "polilla" ? "" : "none";
  sincronizarControles();
  textura = null;
}

function sincronizarControles() {
  $("r-comida").value = st.cfg.comida; $("r-mut").value = st.cfg.mutacion; $("r-aves").value = st.cfg.aves; $("r-fondo").value = st.cfg.fondo;
  $("c-dep").checked = st.cfg.depredacion;
  for (const k of ["v", "s", "r", "c"]) $("g-" + k).checked = st.cfg.genes[k];
  actualizarEtiquetas();
}
function actualizarEtiquetas() {
  $("v-comida").textContent = (+st.cfg.comida).toFixed(2);
  $("v-mut").textContent = Math.round(st.cfg.mutacion * 100) + "%";
  $("v-aves").textContent = (+st.cfg.aves).toFixed(1);
  $("v-fondo").textContent = st.cfg.fondo < 0.35 ? "claro" : st.cfg.fondo > 0.65 ? "oscuro" : "medio";
}

// ---------- Dibujo del mundo ----------
const gris = c => { const l = Math.round(92 - 80 * c); return `hsl(30, 8%, ${l}%)`; };
const COLOR = {
  v: cr => `hsl(${Math.round(220 - 220 * Math.min(1, (cr.v - 0.3) / 2.7))}, 75%, 52%)`,
  s: cr => `hsl(${Math.round(215 + 115 * Math.min(1, (cr.s - 0.4) / 1.6))}, 65%, 52%)`,   // azul (pequeño) → magenta (grande)
  r: cr => `hsl(${Math.round(280 - 120 * Math.min(1, (cr.r - 0.3) / 2.2))}, 60%, 55%)`,
  c: cr => gris(cr.c),
};

// Fondo tipo corteza: textura de ruido teñida con el tono del entorno
let textura = null, texturaTono = -1;
function fondoMundo() {
  const conAves = st.cfg.aves > 0;
  if (!conAves) { ctx.fillStyle = "#efe7d6"; ctx.fillRect(0, 0, W, H); return; }
  const tono = Math.round(st.cfg.fondo * 20) / 20;
  if (!textura || tono !== texturaTono) {
    textura = document.createElement("canvas"); textura.width = W; textura.height = H;
    const g = textura.getContext("2d"), img = g.createImageData(W, H);
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const base = 92 - 80 * tono;
    for (let y = 0; y < H; y++) { let veta = 0; for (let x = 0; x < W; x++) {
      if (x % 7 === 0) veta = (r() - 0.5) * 10;
      const l = Math.max(4, Math.min(96, base + veta + (r() - 0.5) * 8 + 4 * Math.sin(x / 23 + y / 140)));
      const v = Math.round(l * 2.55), o = (y * W + x) * 4;
      img.data[o] = v + 6; img.data[o + 1] = v + 3; img.data[o + 2] = v; img.data[o + 3] = 255;
    } }
    g.putImageData(img, 0, 0); texturaTono = tono;
  }
  ctx.drawImage(textura, 0, 0);
}

function dibujar() {
  fondoMundo();
  ctx.fillStyle = st.cfg.aves > 0 ? "#5fa83f" : "#6cab4a";
  for (const f of st.food) { ctx.beginPath(); ctx.arc(f.x, f.y, 2.2, 0, 6.283); ctx.fill(); }
  const col = COLOR[pintar];
  for (const cr of st.cr) {
    const R = radio(cr.s);
    if (verSentidos || cr === sel) {
      ctx.beginPath(); ctx.arc(cr.x, cr.y, alcance(cr.r), 0, 6.283);
      ctx.strokeStyle = cr === sel ? "rgba(255,90,54,.8)" : "rgba(0,0,0,.08)"; ctx.lineWidth = cr === sel ? 2 : 1; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cr.x, cr.y, R, 0, 6.283);
    ctx.fillStyle = col(cr); ctx.fill();
    ctx.lineWidth = pintar === "c" ? 0.6 : 1; ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.stroke();
    // "ojo" que indica la dirección
    ctx.beginPath(); ctx.arc(cr.x + Math.cos(cr.dir) * R * 0.55, cr.y + Math.sin(cr.dir) * R * 0.55, Math.max(1, R * 0.22), 0, 6.283);
    ctx.fillStyle = "rgba(0,0,0,.7)"; ctx.fill();
  }
}

// ---------- Gráficos ----------
function linea(c, serie, color, mn, mx) {
  const g = c.getContext("2d"), w = c.width, h = c.height, n = serie.length;
  if (n < 2) return;
  g.beginPath();
  serie.forEach((v, i) => { const x = i / (n - 1) * w, y = h - 6 - (v - mn) / (mx - mn || 1) * (h - 12); i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.strokeStyle = color; g.lineWidth = 2; g.stroke();
}
function limpiar(c) { const g = c.getContext("2d"); g.clearRect(0, 0, c.width, c.height); return g; }

function graficos() {
  const h = st.hist.slice(-600);
  // Población
  const cp = $("g-pob"); limpiar(cp);
  const nmax = Math.max(20, ...h.map(p => p.n));
  linea(cp, h.map(p => p.n), "#1d1b18", 0, nmax);
  linea(cp, h.map(p => p.comida), "#6cab4a", 0, Math.max(nmax, ...h.map(p => p.comida)));
  // Genes medios
  const cg = $("g-genes"); limpiar(cg);
  const act = st.cfg.genes;
  if (act.v) linea(cg, h.map(p => p.v), "#3a86ff", 0, 4);
  if (act.s) linea(cg, h.map(p => p.s), "#2a9d8f", 0, 3);
  if (act.r) linea(cg, h.map(p => p.r), "#8d5bd6", 0, 4);
  if (act.c) linea(cg, h.map(p => p.c), "#6b655c", 0, 1);
  // Nube velocidad–tamaño o histograma de color
  const cs = $("g-nube"), g = limpiar(cs), w = cs.width, hh = cs.height;
  if (esc === "polilla") {
    const bins = new Array(20).fill(0); for (const cr of st.cr) bins[Math.min(19, (cr.c * 20) | 0)]++;
    const mx = Math.max(1, ...bins);
    bins.forEach((b, i) => { g.fillStyle = gris((i + 0.5) / 20); g.fillRect(i * w / 20 + 1, hh - 14 - b / mx * (hh - 22), w / 20 - 2, b / mx * (hh - 22)); });
    const fx = st.cfg.fondo * w; g.strokeStyle = "#ff5a36"; g.lineWidth = 2; g.beginPath(); g.moveTo(fx, 0); g.lineTo(fx, hh - 14); g.stroke();
    g.fillStyle = "#6b655c"; g.font = "11px ui-monospace, monospace"; g.fillText("claro", 2, hh - 2); g.fillText("oscuro", w - 40, hh - 2);
    $("nube-tit").textContent = "Distribución del color (línea roja = fondo)";
  } else {
    g.strokeStyle = "rgba(0,0,0,.12)"; g.beginPath(); g.moveTo(24, 4); g.lineTo(24, hh - 16); g.lineTo(w - 4, hh - 16); g.stroke();
    for (const cr of st.cr) {
      const x = 24 + (cr.v / 4) * (w - 28), y = hh - 16 - (cr.s / 3) * (hh - 20);
      g.beginPath(); g.arc(x, y, 2.5, 0, 6.283); g.fillStyle = COLOR[pintar](cr); g.fill();
    }
    g.fillStyle = "#6b655c"; g.font = "11px ui-monospace, monospace"; g.fillText("velocidad →", w - 84, hh - 3); g.save(); g.translate(11, hh / 2 + 20); g.rotate(-Math.PI / 2); g.fillText("tamaño →", 0, 0); g.restore();
    $("nube-tit").textContent = "Cada punto es una criatura: velocidad y tamaño";
  }
  // Cifras
  const r = resumen(st);
  $("s-pob").textContent = r.n; $("s-gen").textContent = r.gen; $("s-nac").textContent = st.nacidos.toLocaleString("es-ES");
  $("s-ham").textContent = st.muertes.hambre.toLocaleString("es-ES"); $("s-dep").textContent = st.muertes.depredador.toLocaleString("es-ES");
  $("s-aves").textContent = st.muertes.aves.toLocaleString("es-ES"); $("s-t").textContent = st.t.toLocaleString("es-ES");
  $("m-v").textContent = r.v.toFixed(2); $("m-s").textContent = r.s.toFixed(2); $("m-r").textContent = r.r.toFixed(2); $("m-c").textContent = r.c.toFixed(2);
  // Ficha de la criatura seleccionada
  if (sel && !st.cr.includes(sel)) { $("ficha").innerHTML = "<i>Ha muerto. Selecciona otra.</i>"; sel = null; }
  else if (sel) $("ficha").innerHTML = `Generación <b>${sel.gen}</b> · edad ${sel.edad} · energía ${sel.e.toFixed(2)}<br>
    velocidad <b>${sel.v.toFixed(2)}</b> · tamaño <b>${sel.s.toFixed(2)}</b> · sentidos <b>${sel.r.toFixed(2)}</b> · color <b>${sel.c.toFixed(2)}</b><br>
    gasto por tick: ${(coste(sel) * 1000).toFixed(1)} milésimas de energía`;
}

// ---------- Bucle ----------
let frame = 0;
function bucle() {
  if (!pausa) for (let k = 0; k < velSim; k++) {
    if (fondoObjetivo !== null) {                       // el hollín cambia el fondo poco a poco
      const d = fondoObjetivo - st.cfg.fondo;
      st.cfg.fondo += Math.sign(d) * Math.min(Math.abs(d), 0.0007);
      if (Math.abs(d) < 1e-4) fondoObjetivo = null;
    }
    paso(st);
    if (!st.cr.length) { pausa = true; $("pausa").textContent = "▶ Seguir"; $("extincion").style.display = ""; break; }
  }
  dibujar();
  if (frame++ % 8 === 0) { graficos(); $("r-fondo").value = st.cfg.fondo; actualizarEtiquetas(); }
  requestAnimationFrame(bucle);
}

// ---------- Controles ----------
document.querySelectorAll("[data-esc]").forEach(b => b.onclick = () => { $("extincion").style.display = "none"; pausa = false; $("pausa").textContent = "⏸ Pausa"; iniciar(b.dataset.esc); });
$("pausa").onclick = () => { pausa = !pausa; $("pausa").textContent = pausa ? "▶ Seguir" : "⏸ Pausa"; };
$("reiniciar").onclick = () => { $("extincion").style.display = "none"; pausa = false; $("pausa").textContent = "⏸ Pausa"; iniciar(esc); };
$("r-comida").oninput = e => { st.cfg.comida = +e.target.value; actualizarEtiquetas(); };
$("r-mut").oninput = e => { st.cfg.mutacion = +e.target.value; actualizarEtiquetas(); };
$("r-aves").oninput = e => { st.cfg.aves = +e.target.value; actualizarEtiquetas(); };
$("r-fondo").oninput = e => { st.cfg.fondo = +e.target.value; fondoObjetivo = null; actualizarEtiquetas(); };
$("c-dep").onchange = e => st.cfg.depredacion = e.target.checked;
for (const k of ["v", "s", "r", "c"]) $("g-" + k).onchange = e => st.cfg.genes[k] = e.target.checked;
$("pintar").onchange = e => pintar = e.target.value;
$("c-sent").onchange = e => verSentidos = e.target.checked;
document.querySelectorAll("[data-vel]").forEach(b => b.onclick = () => {
  velSim = +b.dataset.vel; document.querySelectorAll("[data-vel]").forEach(x => x.classList.toggle("activo", x === b));
});
$("hollin").onclick = () => fondoObjetivo = 0.85;
$("limpio").onclick = () => fondoObjetivo = 0.15;
mundo.addEventListener("click", e => {
  const r = mundo.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
  let best = null, bd = 25;
  for (const cr of st.cr) { const d = Math.hypot(cr.x - x, cr.y - y); if (d < bd) { bd = d; best = cr; } }
  if (best) sel = best;
  else for (let i = 0; i < 25; i++) st.food.push({ x: x + (Math.random() - .5) * 60, y: y + (Math.random() - .5) * 60 });   // clic en vacío: echar comida
});

const qs = new URLSearchParams(location.search);
iniciar(ESC[qs.get("esc")] ? qs.get("esc") : "velocidad");
for (let k = 0, w = Math.min(+qs.get("warmup") || 0, 30000); k < w; k++) {
  if (qs.get("hollin") && k === +qs.get("hollin")) st.cfg.fondo = 0.85;
  paso(st);
}
requestAnimationFrame(bucle);
