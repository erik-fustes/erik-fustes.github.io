// Tu ciudad en 3D — maqueta imprimible a partir de OpenStreetMap
// Unidades del modelo: milímetros, eje Z hacia arriba (convención STL / impresoras 3D).
import * as THREE from "../atasco/three.module.min.js";
import { OrbitControls } from "./OrbitControls.js";

const $ = id => document.getElementById(id);
const LUGARES = {
  "Donostia · Parte Vieja": [43.3236, -1.9853], "Bilbao · Guggenheim": [43.2687, -2.9340],
  "Gasteiz · Casco": [42.8483, -2.6727], "Pamplona · Casco": [42.8181, -1.6440],
  "Barcelona · Eixample": [41.3917, 2.1649], "Madrid · Gran Vía": [40.4200, -3.7025],
  "Nueva York · Midtown": [40.7549, -73.9840], "Venecia · San Marco": [45.4343, 12.3388],
};
// Anchura real aproximada de cada tipo de vía (m)
const ANCHO_M = { motorway: 22, trunk: 18, primary: 14, secondary: 12, tertiary: 10, minor: 8, service: 5, pedestrian: 6 };

const S = {
  centro: [43.3236, -1.9853], nombre: "Donostia", radio: 500, tam: 120, exag: 1.5, base: 3,
  forma: "circulo", calles: true, edificios: true, relieve: false, colores: true, osm: null, elev: null,
};

// ---------- Descarga ----------
// ---------- Datos: teselas vectoriales de OpenFreeMap (OpenMapTiles) ----------
async function datosOSM(lat, lon, r) {
  return Teselas.cargar(lat, lon, r, { capas: ["building", "transportation", "water", "park", "landcover"], onEstado: estado });
}

// Elevación del terreno: Terrain Tiles de AWS (formato Terrarium, datos abiertos, sin clave ni límite).
// Cada píxel codifica la altura: h = R·256 + G + B/256 − 32768 (metros). A zoom 14 ≈ 10 m por píxel.
const G = 64;                                     // rejilla de muestreo del relieve
const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
async function elevaciones(lat, lon, r) {
  if (window.__MOCK_ELEV__) return window.__MOCK_ELEV__(G);
  const Z = r > 900 ? 13 : 14;
  const lon2x = l => (l + 180) / 360 * 2 ** Z;
  const lat2y = l => { const q = l * Math.PI / 180; return (1 - Math.log(Math.tan(q) + 1 / Math.cos(q)) / Math.PI) / 2 * 2 ** Z; };
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
  const x0 = Math.floor(lon2x(lon - r / kx)), x1 = Math.floor(lon2x(lon + r / kx));
  const y0 = Math.floor(lat2y(lat + r / ky)), y1 = Math.floor(lat2y(lat - r / ky));
  const teselas = new Map();
  let hechas = 0; const total = (x1 - x0 + 1) * (y1 - y0 + 1);
  await Promise.all([...Array(x1 - x0 + 1)].flatMap((_, i) => [...Array(y1 - y0 + 1)].map(async (_, j) => {
    const tx = x0 + i, ty = y0 + j;
    const res = await fetch(TERRARIUM.replace("{z}", Z).replace("{x}", tx).replace("{y}", ty));
    if (!res.ok) throw new Error("relieve HTTP " + res.status);
    const bmp = await createImageBitmap(await res.blob());
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height).data, e = new Float32Array(bmp.width * bmp.height);
    for (let k = 0; k < e.length; k++) e[k] = Math.max(0, d[k * 4] * 256 + d[k * 4 + 1] + d[k * 4 + 2] / 256 - 32768);  // mar = 0
    teselas.set(tx + "," + ty, { e, w: bmp.width });
    estado(`Descargando relieve del terreno… ${++hechas}/${total}`);
  })));
  // Muestreo bilineal en la rejilla G×G (j crece hacia el norte)
  const muestra = (la, lo) => {
    const fx = lon2x(lo), fy = lat2y(la), tx = Math.floor(fx), ty = Math.floor(fy);
    const t = teselas.get(tx + "," + ty); if (!t) return 0;
    const px = (fx - tx) * t.w - 0.5, py = (fy - ty) * t.w - 0.5;
    const i = Math.max(0, Math.min(t.w - 2, Math.floor(px))), j = Math.max(0, Math.min(t.w - 2, Math.floor(py)));
    const u = Math.min(1, Math.max(0, px - i)), v = Math.min(1, Math.max(0, py - j)), E = (a, b) => t.e[b * t.w + a];
    return (E(i, j) * (1 - u) + E(i + 1, j) * u) * (1 - v) + (E(i, j + 1) * (1 - u) + E(i + 1, j + 1) * u) * v;
  };
  const out = [];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const x = -r + 2 * r * i / (G - 1), y = -r + 2 * r * j / (G - 1);
    out.push(muestra(lat + y / ky, lon + x / kx));
  }
  return out;
}

// ---------- Construcción del modelo ----------
// Altura (m): OpenMapTiles trae render_height (de height o building:levels en OSM).
// Cuando no hay dato, OpenMapTiles pone un valor por defecto; ahí estimamos por superficie
// con una variación determinista para que la maqueta no quede plana.
function alturaEdificio(p, areaM2, semilla) {
  const h = +p.render_height || 0;
  if (h > 0 && h !== 5) return h;
  const j = (Math.sin(semilla * 12.9898) * 43758.5453) % 1, v = Math.abs(j);
  if (areaM2 < 120) return 4 + v * 3;          // casas, garajes
  if (areaM2 < 600) return 9 + v * 9;          // bloques pequeños
  return 14 + v * 12;                          // bloques grandes, equipamientos
}

function construir() {
  const { osm, radio: R, tam, exag, base } = S;
  const s = (tam / 2) / R;                          // mm por metro
  const half = tam / 2;
  const circ = S.forma === "circulo" && !S.relieve;
  const dentro = ([x, y]) => circ ? x * x + y * y <= (half - 1) ** 2 : Math.abs(x) <= half - 1 && Math.abs(y) <= half - 1;
  // Recorta el segmento a–b al borde de la maqueta (círculo o cuadrado). Devuelve null si queda fuera.
  const recortar = (a, b) => {
    const L = half - 1, dx = b[0] - a[0], dy = b[1] - a[1];
    let t0 = 0, t1 = 1;
    if (circ) {
      const A = dx * dx + dy * dy, B = 2 * (a[0] * dx + a[1] * dy), C = a[0] * a[0] + a[1] * a[1] - L * L;
      const D = B * B - 4 * A * C; if (A === 0 || D <= 0) return null;
      const r = Math.sqrt(D); t0 = Math.max(0, (-B - r) / (2 * A)); t1 = Math.min(1, (-B + r) / (2 * A));
    } else {
      for (const [p, q] of [[-dx, a[0] + L], [dx, L - a[0]], [-dy, a[1] + L], [dy, L - a[1]]]) {   // Liang–Barsky
        if (p === 0) { if (q < 0) return null; continue; }
        const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      }
    }
    if (t0 >= t1) return null;
    return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
  };

  // Relieve: altura del terreno (mm sobre la cara superior de la base) en cualquier punto
  let terreno = () => 0, elevM = null, eMin = 0, eMax = 0;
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
    eMin = mn; eMax = Math.max(...e);
    elevM = (x, y) => terreno(x, y) / (s * exag) + mn;            // metros sobre el nivel del mar
  }

  const partes = { base: [], calles: [], edificios: [] };

  // Base
  if (S.relieve && S.elev) partes.base.push(baseRelieve(tam, base, terreno));
  else if (circ) { const g = new THREE.CylinderGeometry(half, half, base, 128); g.rotateX(Math.PI / 2); g.translate(0, 0, base / 2); partes.base.push(g); }
  else { const g = new THREE.BoxGeometry(tam, tam, base); g.translate(0, 0, base / 2); partes.base.push(g); }

  let nEd = 0, nCa = 0;
  const M = g => g.map(([x, y]) => [x * s, y * s]);          // metros → mm
  const area2 = r => { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; } return a; };
  const abrir = r => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) ? r.slice(0, -1) : r;

  if (S.edificios) for (const q of osm.poligonos) {
    if (q.capa !== "building" || q.props.hide_3d) continue;
    const anillos = q.anillos.map(r => abrir(M(r))).filter(r => r.length >= 3);
    if (!anillos.length || !anillos[0].every(dentro)) continue;
    let ext = anillos[0];
    const aExt = area2(ext);
    if (Math.abs(aExt / 2) < 0.3) continue;                        // < 0,3 mm²: no imprimible
    if (aExt < 0) ext = ext.slice().reverse();                     // exterior antihorario
    const shape = new THREE.Shape(ext.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of anillos.slice(1)) {                             // patios interiores
      if (Math.abs(area2(h) / 2) < 0.5) continue;
      const hh = area2(h) > 0 ? h.slice().reverse() : h;            // huecos horarios
      shape.holes.push(new THREE.Path(hh.map(([x, y]) => new THREE.Vector2(x, y))));
    }
    const zs = ext.map(([x, y]) => terreno(x, y)), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const areaM2 = Math.abs(aExt / 2) / (s * s);
    const h = Math.max(0.8, alturaEdificio(q.props, areaM2, ext[0][0] * 7 + ext[0][1]) * s * exag) + (z1 - z0);
    const g = new THREE.ExtrudeGeometry(shape, { depth: h + 0.2, bevelEnabled: false });
    g.translate(0, 0, base + z0 - 0.2);                             // 0,2 mm hundido para soldarse a la base
    partes.edificios.push(g); nEd++;
  }

  if (S.calles) for (const l of osm.lineas) {
    const p = l.props;
    if (l.capa !== "transportation" || p.brunnel === "tunnel") continue;
    const clase = p.class === "path" ? (p.subclass === "pedestrian" ? "pedestrian" : null) : p.class;
    const anchoM = ANCHO_M[clase]; if (!anchoM) continue;
    const w = Math.max(0.5, anchoM * s), hRoad = 0.6;
    const pts = M(l.g);
    for (let i = 0; i < pts.length - 1; i++) {
      const seg = recortar(pts[i], pts[i + 1]); if (!seg) continue;
      const [a, b] = seg;
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      const za = terreno(...a), zb = terreno(...b), alto = hRoad + Math.abs(za - zb) + 0.2;
      // +w cubre las juntas entre tramos; en el borde de la maqueta acortamos para no sobresalir
      const ext = (dentro(pts[i]) && dentro(pts[i + 1])) ? w : 0;
      const g = new THREE.BoxGeometry(len + ext, w, alto);
      g.rotateZ(Math.atan2(dy, dx));
      g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, base + Math.min(za, zb) + alto / 2 - 0.2);
      partes.calles.push(g); nCa++;
    }
  }
  return { partes, nEd, nCa, s, half, tam, circ, elevM, eMin, eMax };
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
  const uv = new Float32Array(pos.length / 3 * 2);
  for (let i = 0, k = 0; i < pos.length; i += 3, k += 2) { uv[k] = (pos[i] + half) / tam; uv[k + 1] = (pos[i + 1] + half) / tam; }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------- STL binario ----------
function stl(geoms) {
  let n = 0; const list = geoms.map(g => g.index ? g.toNonIndexed() : g);
  for (const g of list) n += g.attributes.position.count / 3;
  const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const head = "Tu ciudad en 3D - erik-fustes.github.io - (c) OpenStreetMap contributors, OpenMapTiles";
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

// ---------- Color del terreno (solo vista previa: el STL no guarda color) ----------
// Tinte hipsométrico relativo a la zona + agua en azul + parques y bosques en verde.
const RAMPA = [[0, [183, 207, 149]], [0.25, [203, 213, 155]], [0.5, [216, 196, 142]], [0.75, [185, 155, 114]], [1, [239, 234, 226]]];
function colorRampa(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < RAMPA.length; i++) if (t <= RAMPA[i][0]) {
    const [t0, a] = RAMPA[i - 1], [t1, b] = RAMPA[i], k = (t - t0) / (t1 - t0);
    return a.map((v, j) => Math.round(v + (b[j] - v) * k));
  }
  return RAMPA[RAMPA.length - 1][1];
}
function texturaTerreno(m) {
  const N = 1024, cv = document.createElement("canvas"); cv.width = cv.height = N;
  const g = cv.getContext("2d");
  if (m.elevM) {                                      // relieve coloreado por altura
    const R = 160, small = document.createElement("canvas"); small.width = small.height = R;
    const sg = small.getContext("2d"), img = sg.createImageData(R, R), rango = Math.max(40, m.eMax - m.eMin);
    for (let py = 0; py < R; py++) for (let px = 0; px < R; px++) {
      const x = (px + 0.5) / R * m.tam - m.half, y = m.half - (py + 0.5) / R * m.tam;
      const c = colorRampa((m.elevM(x, y) - m.eMin) / rango), o = (py * R + px) * 4;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    }
    sg.putImageData(img, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(small, 0, 0, N, N);
  } else { g.fillStyle = "#ddd6c8"; g.fillRect(0, 0, N, N); }
  const px = ([x, y]) => [(x * m.s + m.half) / m.tam * N, (m.half - y * m.s) / m.tam * N];
  const pintar = (q, col) => {
    g.beginPath();
    for (const r of q.anillos) { r.forEach((p, i) => { const [a, b] = px(p); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); }
    g.fillStyle = col; g.fill("evenodd");
  };
  for (const q of S.osm.poligonos) if (q.capa === "park" || (q.capa === "landcover" && ["wood", "grass", "farmland"].includes(q.props.class))) pintar(q, "rgba(120, 176, 100, .85)");
  for (const q of S.osm.poligonos) if (q.capa === "water" && q.props.brunnel !== "tunnel") pintar(q, "#7fb2d4");
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

function mostrar() {
  if (!S.osm) return;
  const t0 = performance.now();
  scene.remove(grupo); grupo.traverse(o => o.geometry && o.geometry.dispose());
  modelo = construir();
  grupo = new THREE.Group();
  let tris = 0;
  const tex = S.colores ? texturaTerreno(modelo) : null;
  for (const [k, geoms] of Object.entries(modelo.partes)) {
    if (!geoms.length) continue;
    // Para la vista previa unimos en una sola malla por parte (mucho más rápido de dibujar)
    const merged = k === "base" && geoms.length === 1 ? geoms[0] : mergeSimple(geoms);
    tris += merged.attributes.position.count / 3;
    const mat = (k === "base" && tex && merged.attributes.uv && modelo.elevM) ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }) : MAT[k];
    grupo.add(new THREE.Mesh(merged, mat));
  }
  if (tex && !modelo.elevM) {                         // base plana: "piel" de color justo encima
    const piel = modelo.circ ? new THREE.CircleGeometry(modelo.half, 128) : new THREE.PlaneGeometry(modelo.tam, modelo.tam);
    piel.translate(0, 0, S.base + 0.03);
    grupo.add(new THREE.Mesh(piel, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })));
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
    S.osm = await datosOSM(...S.centro, S.radio);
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
$("c-color").onchange = e => { S.colores = e.target.checked; mostrar(); };
$("c-relieve").onchange = e => {
  S.relieve = e.target.checked;
  sel && sel.setForma(S.forma === "circulo" && !S.relieve ? "circulo" : "cuadrado");
  $("nota-relieve").style.display = S.relieve ? "" : "none";
  if (S.relieve && !S.elev) cargar(); else mostrar();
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
