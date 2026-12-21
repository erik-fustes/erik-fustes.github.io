// Tu ciudad en 3D — maqueta imprimible a partir de OpenStreetMap
// Unidades del modelo: milímetros, eje Z hacia arriba (convención STL / impresoras 3D).
import * as THREE from "../atasco/three.module.min.js";
import { OrbitControls } from "./OrbitControls.js";

const $ = id => document.getElementById(id);
const OVERPASS = window.__OVERPASS__ || [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const LUGARES = {
  "Donostia · Parte Vieja": [43.3236, -1.9853], "Bilbao · Guggenheim": [43.2687, -2.9340],
  "Gasteiz · Casco": [42.8483, -2.6727], "Pamplona · Casco": [42.8181, -1.6440],
  "Barcelona · Eixample": [41.3917, 2.1649], "Madrid · Gran Vía": [40.4200, -3.7025],
  "Nueva York · Midtown": [40.7549, -73.9840], "Venecia · San Marco": [45.4343, 12.3388],
};
// Anchura real aproximada de cada tipo de vía (m)
const ANCHO_M = { motorway: 22, trunk: 18, primary: 14, secondary: 12, tertiary: 10, unclassified: 8,
  residential: 8, living_street: 7, pedestrian: 7, service: 5 };

const S = {
  centro: [43.3236, -1.9853], nombre: "Donostia", radio: 500, tam: 120, exag: 1.5, base: 3,
  forma: "circulo", calles: true, edificios: true, relieve: false, osm: null, elev: null,
};

// ---------- Descarga ----------
// ---------- Descarga robusta de Overpass ----------
// · Recorta la geometría al área pedida en el servidor: out geom(bbox)
// · Si un servidor tarda, lanza el siguiente en paralelo (gana el primero)
// · Detecta las páginas de error XML/HTML que Overpass devuelve con código 200
// · Muestra segundos y MB descargados, y guarda el resultado en caché
function bboxDe(lat, lon, r) {
  const dLat = r / 110540, dLon = r / (111320 * Math.cos(lat * Math.PI / 180));
  return `${(lat - dLat).toFixed(5)},${(lon - dLon).toFixed(5)},${(lat + dLat).toFixed(5)},${(lon + dLon).toFixed(5)}`;
}

async function overpassRapido(query, clave, onEstado, etiqueta = "datos") {
  try {
    const c = await caches.open("osm-cache-v1"), hit = await c.match("https://cache.local/" + encodeURIComponent(clave));
    if (hit) { onEstado("Cargado desde la caché ⚡"); return await hit.json(); }
  } catch (e) {}
  const body = "data=" + encodeURIComponent(query);
  const t0 = performance.now(); let bytes = 0, activos = 0, fin = false;
  const ctrls = [];
  const tick = setInterval(() => onEstado(`Descargando ${etiqueta} de OpenStreetMap… ${Math.round((performance.now() - t0) / 1000)} s` +
    (bytes ? ` · ${(bytes / 1048576).toFixed(1)} MB` : " · esperando al servidor") + (activos > 1 ? ` · ${activos} servidores` : "")), 300);

  const pedir = async (url) => {
    const ctrl = new AbortController(); ctrls.push(ctrl); activos++;
    const tm = setTimeout(() => ctrl.abort(), 120000);
    try {
      const res = await fetch(url, { method: "POST", body, signal: ctrl.signal, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
      if (res.status === 429) throw new Error("servidor saturado (429)");
      if (res.status === 504) throw new Error("servidor sin respuesta a tiempo (504)");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const reader = res.body.getReader(), dec = new TextDecoder(); let txt = "", n = 0;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        n += value.length; if (n > bytes) bytes = n; txt += dec.decode(value, { stream: true });
      }
      txt += dec.decode();
      if (/^\s*</.test(txt)) {                                    // página de error de Overpass
        const m = txt.match(/(runtime error|Error)[^<]*?:\s*([^<]+)/i);
        const msg = m ? m[2].trim() : "respuesta no válida";
        throw new Error(/timed out|timeout/i.test(msg) ? "consulta demasiado pesada (tiempo agotado en el servidor)" :
          /memory/i.test(msg) ? "consulta demasiado grande para el servidor" : msg.slice(0, 120));
      }
      const json = JSON.parse(txt);
      if (json.remark && /error/i.test(json.remark) && !(json.elements || []).length) throw new Error(json.remark.slice(0, 120));
      return { json, txt };
    } finally { clearTimeout(tm); activos--; }
  };

  try {
    // Arranque escalonado: servidor 1 ya; el 2 a los 8 s (o antes si el 1 falla); el 3 a los 16 s
    const res = await new Promise((resolve, reject) => {
      let pend = OVERPASS.length, errores = [], idx = 0;
      const lanzar = () => {
        if (fin || idx >= OVERPASS.length) return;
        const url = OVERPASS[idx++];
        pedir(url).then(r => { if (!fin) { fin = true; resolve(r); } })
          .catch(e => { errores.push(e); lanzar(); if (--pend === 0 && !fin) reject(errores.find(x => x.name !== "AbortError") || errores[0]); });
      };
      lanzar(); setTimeout(lanzar, 8000); setTimeout(lanzar, 16000);
    });
    try { const c = await caches.open("osm-cache-v1"); await c.put("https://cache.local/" + encodeURIComponent(clave), new Response(res.txt, { headers: { "Content-Type": "application/json" } })); } catch (e) {}
    return res.json;
  } finally { fin = true; clearInterval(tick); ctrls.forEach(c => c.abort()); }
}

async function overpass(lat, lon, r) {
  const a = `(around:${r},${lat},${lon})`;
  const q = `[out:json][timeout:60];(way["building"]${a};way["highway"~"^(${Object.keys(ANCHO_M).join("|")})$"]${a};);out geom(${bboxDe(lat, lon, r)});`;
  return overpassRapido(q, `maqueta|${lat.toFixed(4)}|${lon.toFixed(4)}|${r}`, estado, "edificios");
}

// Elevación del terreno (Copernicus DEM ~90 m) vía Open-Meteo, en lotes de 100 puntos
const G = 36;
async function elevaciones(lat, lon, r) {
  if (window.__MOCK_ELEV__) return window.__MOCK_ELEV__(G);
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
  const pts = [];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const x = -r + 2 * r * i / (G - 1), y = -r + 2 * r * j / (G - 1);
    pts.push([lat + y / ky, lon + x / kx]);      // j crece hacia el norte
  }
  const out = [];
  for (let k = 0; k < pts.length; k += 100) {
    estado(`Descargando relieve del terreno… ${Math.round(k / pts.length * 100)}%`);
    const lote = pts.slice(k, k + 100);
    const url = "https://api.open-meteo.com/v1/elevation?latitude=" + lote.map(p => p[0].toFixed(5)).join(",") +
      "&longitude=" + lote.map(p => p[1].toFixed(5)).join(",");
    const res = await fetch(url);
    if (!res.ok) throw new Error("relieve HTTP " + res.status);
    out.push(...(await res.json()).elevation);
  }
  return out;
}

// ---------- Construcción del modelo ----------
function alturaEdificio(t, id) {
  const h = parseFloat(t.height);
  if (h > 0) return h;
  const lv = parseFloat(t["building:levels"]);
  if (lv > 0) return lv * 3.1 + 1;
  const tipo = t.building, j = ((id * 2654435761) % 1000) / 1000;   // variación determinista
  if (["house", "detached", "garage", "shed", "hut", "garages", "roof"].includes(tipo)) return 4 + j * 3;
  if (["apartments", "residential", "office", "hotel", "commercial"].includes(tipo)) return 14 + j * 10;
  if (["church", "cathedral"].includes(tipo)) return 22;
  return 9 + j * 6;
}

function construir() {
  const { osm, radio: R, tam, exag, base } = S;
  const s = (tam / 2) / R;                          // mm por metro
  const half = tam / 2;
  const lat0 = S.centro[0], lon0 = S.centro[1];
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  const P = g => g.map(p => [(p.lon - lon0) * kx * s, (p.lat - lat0) * ky * s]);   // mm, y = norte
  const circ = S.forma === "circulo" && !S.relieve;
  const dentro = ([x, y]) => circ ? x * x + y * y <= (half - 1) ** 2 : Math.abs(x) <= half - 1 && Math.abs(y) <= half - 1;

  // Relieve: altura del terreno (mm sobre la cara superior de la base) en cualquier punto
  let terreno = () => 0;
  if (S.relieve && S.elev) {
    const e = S.elev, mn = Math.min(...e);
    const zt = e.map(v => (v - mn) * s * exag);
    terreno = (x, y) => {
      const fx = (x + half) / tam * (G - 1), fy = (y + half) / tam * (G - 1);
      const i = Math.max(0, Math.min(G - 2, Math.floor(fx))), j = Math.max(0, Math.min(G - 2, Math.floor(fy)));
      const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fy - j));
      const z = (a, b) => zt[b * G + a];
      return (z(i, j) * (1 - u) + z(i + 1, j) * u) * (1 - v) + (z(i, j + 1) * (1 - u) + z(i + 1, j + 1) * u) * v;
    };
  }

  const partes = { base: [], calles: [], edificios: [] };

  // Base
  if (S.relieve && S.elev) partes.base.push(baseRelieve(tam, base, terreno));
  else if (circ) { const g = new THREE.CylinderGeometry(half, half, base, 128); g.rotateX(Math.PI / 2); g.translate(0, 0, base / 2); partes.base.push(g); }
  else { const g = new THREE.BoxGeometry(tam, tam, base); g.translate(0, 0, base / 2); partes.base.push(g); }

  let nEd = 0, nCa = 0;
  for (const el of osm.elements) {
    if (!el.geometry || el.geometry.length < 2) continue;
    const t = el.tags || {};
    if (t.building && el.geometry.some(p => !p)) continue;        // edificio recortado por el borde: fuera
    const pts = P(el.geometry.map(p => p || { lat: NaN, lon: NaN }));   // NaN marca los cortes de las calles

    if (t.building && S.edificios) {
      if (pts.length < 4 || !pts.every(dentro)) continue;
      const ring = pts.slice(0, -1);
      let area = 0; for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; area += x1 * y2 - x2 * y1; }
      if (Math.abs(area / 2) < 0.3) continue;                        // < 0,3 mm²: imprimible no es
      if (area < 0) ring.reverse();
      const zs = ring.map(([x, y]) => terreno(x, y)), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const h = Math.max(0.8, alturaEdificio(t, el.id) * s * exag) + (z1 - z0);
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y))), { depth: h + 0.2, bevelEnabled: false });
      g.translate(0, 0, base + z0 - 0.2);                            // 0,2 mm hundido para que se una a la base
      partes.edificios.push(g); nEd++;
    } else if (t.highway && S.calles) {
      const w = Math.max(0.5, (ANCHO_M[t.highway] || 6) * s), hRoad = 0.6;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        if (isNaN(a[0]) || isNaN(b[0]) || !dentro(a) || !dentro(b)) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        if (len < 0.05) continue;
        const za = terreno(...a), zb = terreno(...b);
        const g = new THREE.BoxGeometry(len + w, w, hRoad + Math.abs(za - zb) + 0.2);   // +w: cubre las juntas
        g.rotateZ(Math.atan2(dy, dx));
        g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, base + Math.min(za, zb) + (hRoad + Math.abs(za - zb) + 0.2) / 2 - 0.2);
        partes.calles.push(g); nCa++;
      }
    }
  }
  return { partes, nEd, nCa };
}

// Base con relieve: superficie superior a partir de la rejilla + paredes + fondo (malla cerrada)
function baseRelieve(tam, base, terreno) {
  const half = tam / 2, n = 80, pos = [];
  const X = i => -half + tam * i / n, Z = (x, y) => base + terreno(x, y);
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x0 = X(i), x1 = X(i + 1), y0 = X(j), y1 = X(j + 1);
    const a = [x0, y0, Z(x0, y0)], b = [x1, y0, Z(x1, y0)], c = [x1, y1, Z(x1, y1)], d = [x0, y1, Z(x0, y1)];
    tri(a, b, c); tri(a, c, d);
  }
  for (let i = 0; i < n; i++) {                                     // 4 paredes
    const t0 = X(i), t1 = X(i + 1);
    const wall = (p0, p1) => { const A = [...p0, 0], B = [...p1, 0], C = [...p1, Z(...p1)], D = [...p0, Z(...p0)]; tri(A, B, C); tri(A, C, D); };
    wall([t0, -half], [t1, -half]); wall([half, t0], [half, t1]); wall([t1, half], [t0, half]); wall([-half, t1], [-half, t0]);
  }
  // Fondo con la misma subdivisión que las paredes (sin uniones en T → malla cerrada)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x0 = X(i), x1 = X(i + 1), y0 = X(j), y1 = X(j + 1);
    tri([x0, y0, 0], [x1, y1, 0], [x1, y0, 0]); tri([x0, y0, 0], [x0, y1, 0], [x1, y1, 0]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

// ---------- STL binario ----------
function stl(geoms) {
  let n = 0; const list = geoms.map(g => g.index ? g.toNonIndexed() : g);
  for (const g of list) n += g.attributes.position.count / 3;
  const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const head = "Tu ciudad en 3D - erik-fustes.github.io - datos (c) OpenStreetMap contributors";
  for (let i = 0; i < 80; i++) dv.setUint8(i, i < head.length ? head.charCodeAt(i) : 32);
  dv.setUint32(80, n, true);
  let o = 84; const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), nr = new THREE.Vector3(), e1 = new THREE.Vector3();
  for (const g of list) {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) {
      A.set(p[i], p[i + 1], p[i + 2]); B.set(p[i + 3], p[i + 4], p[i + 5]); C.set(p[i + 6], p[i + 7], p[i + 8]);
      nr.subVectors(B, A).cross(e1.subVectors(C, A)).normalize();
      for (const v of [nr, A, B, C]) { dv.setFloat32(o, v.x, true); dv.setFloat32(o + 4, v.y, true); dv.setFloat32(o + 8, v.z, true); o += 12; }
      dv.setUint16(o, 0, true); o += 2;
    }
  }
  return new Blob([buf], { type: "model/stl" });
}

// ---------- Vista previa ----------
const view = $("vista");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
view.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9e4da);
const camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
camera.position.set(0, -150, 115); camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.autoRotate = true; controls.autoRotateSpeed = 0.6;
controls.addEventListener("start", () => controls.autoRotate = false);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f70, 1.2));
const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(-80, -120, 200); scene.add(dl);
const grid = new THREE.GridHelper(400, 40, 0xcfc8bb, 0xd9d3c7); grid.rotateX(Math.PI / 2); grid.position.z = -0.1; scene.add(grid);
const MAT = {
  base: new THREE.MeshStandardMaterial({ color: 0xd9d4ca, roughness: 0.9 }),
  calles: new THREE.MeshStandardMaterial({ color: 0x3d3a35, roughness: 0.8 }),
  edificios: new THREE.MeshStandardMaterial({ color: 0xfaf8f3, roughness: 0.7 }),
};
let grupo = new THREE.Group(); scene.add(grupo);
let modelo = null;

function resize() { const w = view.clientWidth, h = Math.round(w * 0.75); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
window.addEventListener("resize", resize);
(function loop() { controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); })();

function mostrar() {
  if (!S.osm) return;
  const t0 = performance.now();
  scene.remove(grupo); grupo.traverse(o => o.geometry && o.geometry.dispose());
  modelo = construir();
  grupo = new THREE.Group();
  let tris = 0;
  for (const [k, geoms] of Object.entries(modelo.partes)) {
    if (!geoms.length) continue;
    // Para la vista previa unimos en una sola malla por parte (mucho más rápido de dibujar)
    const merged = mergeSimple(geoms);
    tris += merged.attributes.position.count / 3;
    grupo.add(new THREE.Mesh(merged, MAT[k]));
  }
  scene.add(grupo);
  const mb = (84 + tris * 50) / 1048576;
  $("s-ed").textContent = modelo.nEd.toLocaleString("es-ES");
  $("s-ca").textContent = modelo.nCa.toLocaleString("es-ES");
  $("s-tri").textContent = Math.round(tris).toLocaleString("es-ES");
  $("s-mb").textContent = mb.toFixed(1) + " MB";
  $("s-tam").textContent = `${S.tam} × ${S.tam} mm`;
  estado(`Modelo generado en ${((performance.now() - t0) / 1000).toFixed(1)} s` + (S.relieve && !S.elev ? " (sin relieve)" : ""));
}

function mergeSimple(geoms) {
  const arrs = geoms.map(g => (g.index ? g.toNonIndexed() : g).attributes.position.array);
  const total = arrs.reduce((s, a) => s + a.length, 0), pos = new Float32Array(total);
  let o = 0; for (const a of arrs) { pos.set(a, o); o += a.length; }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

// ---------- Interfaz ----------
function estado(t, err) { const e = $("estado"); e.textContent = t || ""; e.className = "estado" + (err ? " error" : ""); }

let ultimo = null;
async function cargar(desdeMapa = true) {
  if (desdeMapa && sel) {
    const z = sel.zona();
    if (!z.valido) { estado(z.motivo, true); return; }
    S.centro = z.centro; S.radio = z.radio; ultimo = z; $("gen").classList.remove("pendiente");
    fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=14&accept-language=es&lat=${S.centro[0]}&lon=${S.centro[1]}`)
      .then(r => r.json()).then(j => { const a = j.address || {}; S.nombre = a.suburb || a.neighbourhood || a.city || a.town || a.village || S.nombre; }).catch(() => {});
  }
  $("gen").disabled = true;
  try {
    S.osm = window.__MOCK__ || await overpass(...S.centro, S.radio);
    S.elev = null;
    if (S.relieve) {
      try { S.elev = await elevaciones(...S.centro, S.radio); }
      catch (e) { estado("No he podido descargar el relieve; genero la maqueta plana.", true); }
    }
    mostrar();
  } catch (e) {
    estado("No he podido descargar los datos (" + (e.name === "AbortError" ? "tiempo agotado" : e.message) + "). Prueba con un radio menor o espera un minuto.", true);
  } finally { $("gen").disabled = false; }
}

// Mapa para elegir la zona (lo que queda dentro del marco es lo que se imprime)
const sel = window.SelectorZona ? SelectorZona({
  el: $("mapa"), centro: S.centro, zoom: 15.25, forma: "circulo", min: 120, max: 1500,
  onCambio: z => {
    $("v-radio").textContent = z.radio >= 1000 ? (z.radio / 1000).toFixed(1) + " km" : z.radio + " m";
    const cambiado = !ultimo || Math.abs(z.radio - ultimo.radio) > z.radio * 0.03 ||
      Math.hypot((z.centro[0] - ultimo.centro[0]) * 110540, (z.centro[1] - ultimo.centro[1]) * 80000) > z.radio * 0.03;
    $("gen").classList.toggle("pendiente", z.valido && cambiado);
  },
}) : null;

for (const [nom, c] of Object.entries(LUGARES)) {
  const b = document.createElement("button"); b.textContent = nom;
  b.onclick = () => { sel.irA(c[0], c[1], 15.25); S.nombre = nom.split(" · ")[0]; $("q").value = nom; setTimeout(() => cargar(), 50); };
  $("lugares").appendChild(b);
}
$("buscar").onsubmit = async e => {
  e.preventDefault(); const q = $("q").value.trim(); if (!q) return;
  estado("Buscando lugar…");
  try {
    const r = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q));
    const j = await r.json(); if (!j[0]) throw 0;
    sel.irA(+j[0].lat, +j[0].lon, 15.5);
    estado("Ajusta el encuadre y pulsa «Generar esta zona».");
  } catch { estado("No encuentro ese lugar.", true); }
};
$("gen").onclick = () => cargar();

const slider = (id, key, fmt, recarga) => {
  const el = $(id), out = $("v-" + id);
  el.oninput = () => { S[key] = +el.value; out.textContent = fmt(S[key]); if (!recarga) mostrar(); };
  if (recarga) el.onchange = cargar;
  out.textContent = fmt(+el.value); S[key] = +el.value;
};
slider("tam", "tam", v => v + " mm");
slider("exag", "exag", v => "×" + v.toFixed(1));
slider("base", "base", v => v + " mm");
document.querySelectorAll("[data-forma]").forEach(b => b.onclick = () => {
  S.forma = b.dataset.forma; document.querySelectorAll("[data-forma]").forEach(x => x.classList.toggle("activo", x === b));
  sel && sel.setForma(S.forma === "circulo" && !S.relieve ? "circulo" : "cuadrado"); mostrar();
});
$("c-calles").onchange = e => { S.calles = e.target.checked; mostrar(); };
$("c-edif").onchange = e => { S.edificios = e.target.checked; mostrar(); };
$("c-relieve").onchange = e => {
  S.relieve = e.target.checked;
  sel && sel.setForma(S.forma === "circulo" && !S.relieve ? "circulo" : "cuadrado");
  $("nota-relieve").style.display = S.relieve ? "" : "none";
  if (S.relieve && !S.elev) cargar(false); else mostrar();
};

// Descargas
const nombre = sufijo => "maqueta-" + (S.nombre || "ciudad").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-") + sufijo + ".stl";
function bajar(blob, n) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
$("d-todo").onclick = () => modelo && bajar(stl([...modelo.partes.base, ...modelo.partes.calles, ...modelo.partes.edificios]), nombre(""));
$("d-base").onclick = () => modelo && bajar(stl(modelo.partes.base), nombre("-base"));
$("d-calles").onclick = () => modelo && modelo.partes.calles.length && bajar(stl(modelo.partes.calles), nombre("-calles"));
$("d-edif").onclick = () => modelo && bajar(stl(modelo.partes.edificios), nombre("-edificios"));

resize();
setTimeout(() => cargar(), 100);
// (prueba) window.__stl permite exportar desde la consola
window.__stl = () => modelo && stl([...modelo.partes.base, ...modelo.partes.calles, ...modelo.partes.edificios]);
