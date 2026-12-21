import * as THREE from "./three.module.min.js";
import { L, N, LEN, P, crear, paso, gap, stats } from "./trafico.js";

const R = L / (2 * Math.PI);           // radio del anillo ≈ 36,6 m
const $ = id => document.getElementById(id);
let st = crear();
let speedMul = 1, paused = false;

// ---------- Escena 3D ----------
const view = $("vista");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9d3f0);
scene.fog = new THREE.Fog(0xa9d3f0, 60, 220);

const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xffffff, 0x5a7a3a, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(60, 100, 40); scene.add(sun);

// Suelo, asfalto y líneas
const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 64), new THREE.MeshLambertMaterial({ color: 0x7da35a }));
ground.rotation.x = -Math.PI / 2; scene.add(ground);
const road = new THREE.Mesh(new THREE.RingGeometry(R - 4, R + 4, 256), new THREE.MeshLambertMaterial({ color: 0x45474d }));
road.rotation.x = -Math.PI / 2; road.position.y = 0.01; scene.add(road);
for (const r of [R - 3.5, R + 3.5]) {
  const line = new THREE.Mesh(new THREE.RingGeometry(r - 0.12, r + 0.12, 256), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  line.rotation.x = -Math.PI / 2; line.position.y = 0.02; scene.add(line);
}
// Conos cada 10 m en el borde exterior (dan sensación de velocidad)
const coneGeo = new THREE.ConeGeometry(0.3, 0.8, 12), coneMat = new THREE.MeshLambertMaterial({ color: 0xff7a1a });
for (let s = 0; s < L; s += 10) {
  const th = s / R, c = new THREE.Mesh(coneGeo, coneMat);
  c.position.set((R + 5) * Math.cos(th), 0.4, (R + 5) * Math.sin(th)); scene.add(c);
}
// Árboles alrededor y una carpa en el centro (como en el campo del experimento)
const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 2, 8), trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2b });
const leafGeo = new THREE.ConeGeometry(2, 5, 10), leafMat = new THREE.MeshLambertMaterial({ color: 0x2f6b34 });
let sd = 12345; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
for (let k = 0; k < 140; k++) {
  const a = rnd() * Math.PI * 2, rr = k < 25 ? 6 + rnd() * (R - 16) : R + 14 + rnd() * 120;
  const g = new THREE.Group();
  const t = new THREE.Mesh(trunkGeo, trunkMat); t.position.y = 1; g.add(t);
  const l = new THREE.Mesh(leafGeo, leafMat); l.position.y = 4.2; g.add(l);
  const sc = 0.7 + rnd() * 0.9; g.scale.set(sc, sc, sc);
  g.position.set(rr * Math.cos(a), 0, rr * Math.sin(a)); scene.add(g);
}
const tent = new THREE.Mesh(new THREE.ConeGeometry(5, 4, 4), new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }));
tent.position.y = 2; scene.add(tent);

// Coches
const COLORES = [0xe63946, 0x457b9d, 0xf4a261, 0x2a9d8f, 0x8d5bd6, 0xe9c46a, 0x264653, 0xd62828, 0x3a86ff, 0xfb8500, 0x6a994e];
const bodyGeo = new THREE.BoxGeometry(1.8, 0.75, LEN - 0.2);
const cabGeo = new THREE.BoxGeometry(1.6, 0.6, 2.2);
const lightGeo = new THREE.BoxGeometry(0.4, 0.18, 0.05);
const plateGeo = new THREE.BoxGeometry(0.55, 0.14, 0.04);
const cabMat = new THREE.MeshLambertMaterial({ color: 0x223040 });
const plateMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
const cars = [];
for (let i = 0; i < N; i++) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo, new THREE.MeshLambertMaterial({ color: COLORES[i % COLORES.length] }));
  body.position.y = 0.6; g.add(body);
  const cab = new THREE.Mesh(cabGeo, cabMat); cab.position.set(0, 1.25, -0.3); g.add(cab);
  const lm = new THREE.MeshStandardMaterial({ color: 0x551111, emissive: 0x000000 });
  for (const sx of [-0.65, 0.65]) { const lt = new THREE.Mesh(lightGeo, lm); lt.position.set(sx, 0.75, -(LEN - 0.2) / 2 - 0.02); g.add(lt); }
  const pl = new THREE.Mesh(plateGeo, plateMat); pl.position.set(0, 0.5, -(LEN - 0.2) / 2 - 0.02); g.add(pl);
  g.userData.lights = lm;
  scene.add(g); cars.push(g);
}
// Capó del coche propio (pegado a la cámara)
const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.3, 2.2), new THREE.MeshLambertMaterial({ color: 0x1d3557 }));
hood.position.set(0, -0.95, -2.2); camera.add(hood);

function placeCars() {
  for (let i = 0; i < N; i++) {
    const th = st.x[i] / R, g = cars[i];
    g.visible = i !== st.player;
    g.position.set(R * Math.cos(th), 0, R * Math.sin(th));
    g.rotation.y = -th;
    const frenando = st.acc[i] < -0.8;
    g.userData.lights.emissive.setHex(frenando ? 0xff2020 : 0x000000);
    g.userData.lights.color.setHex(frenando ? 0xff4040 : 0x551111);
  }
  const s = st.x[st.player], th = s / R;
  camera.position.set(R * Math.cos(th), 1.25, R * Math.sin(th));
  const ahead = (s + 14) / R;
  camera.lookAt(R * Math.cos(ahead), 1.0, R * Math.sin(ahead));
}

function resize() {
  const w = view.clientWidth, h = Math.round(w * 9 / 16);
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);

// ---------- Minimapa y diagrama espacio-tiempo ----------
const mini = $("mini").getContext("2d"), st2 = $("espacio").getContext("2d");
const colVel = v => { const k = Math.min(1, v / 8); return `hsl(${Math.round(k * 120)}, 85%, 50%)`; };

function drawMini() {
  const c = mini.canvas, cx = c.width / 2, cy = c.height / 2, r = c.width * 0.38;
  mini.clearRect(0, 0, c.width, c.height);
  mini.lineWidth = 16; mini.strokeStyle = "#45474d";
  mini.beginPath(); mini.arc(cx, cy, r, 0, Math.PI * 2); mini.stroke();
  for (let i = 0; i < N; i++) {
    const th = st.x[i] / R;
    mini.beginPath(); mini.arc(cx + r * Math.cos(th), cy + r * Math.sin(th), i === st.player ? 7 : 5, 0, Math.PI * 2);
    mini.fillStyle = colVel(st.v[i]); mini.fill();
    if (i === st.player) { mini.lineWidth = 3; mini.strokeStyle = "#fff"; mini.stroke(); }
  }
}

let lastCol = 0;
function drawEspacio() {
  // Cada columna = 0,5 s. Eje vertical = posición en el anillo. Color = velocidad.
  const c = st2.canvas;
  if (st.t - lastCol < 0.5) return;
  lastCol = st.t;
  st2.drawImage(c, -1, 0);
  st2.fillStyle = "#14161c"; st2.fillRect(c.width - 1, 0, 1, c.height);
  for (let i = 0; i < N; i++) {
    const y = (1 - st.x[i] / L) * c.height;
    st2.fillStyle = i === st.player ? "#ffffff" : colVel(st.v[i]);
    st2.fillRect(c.width - 1, y - (i === st.player ? 2 : 1.5), 1, i === st.player ? 4 : 3);
  }
}

// ---------- Controles ----------
const keys = { gas: false, brake: false };
function setMode(m) {
  st.mode = m;
  document.querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("activo", b.dataset.mode === m));
  $("ayuda-manual").style.display = m === "manual" ? "" : "none";
}
document.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));
window.addEventListener("keydown", e => {
  if (["ArrowUp", "ArrowDown", " "].includes(e.key)) e.preventDefault();
  if (e.key === "ArrowUp" || e.key === "w") { keys.gas = true; if (st.mode !== "manual") setMode("manual"); }
  if (e.key === "ArrowDown" || e.key === "s" || e.key === " ") { keys.brake = true; if (st.mode !== "manual") setMode("manual"); }
});
window.addEventListener("keyup", e => {
  if (e.key === "ArrowUp" || e.key === "w") keys.gas = false;
  if (e.key === "ArrowDown" || e.key === "s" || e.key === " ") keys.brake = false;
});
for (const [id, k] of [["b-gas", "gas"], ["b-freno", "brake"]]) {
  const b = $(id);
  const on = e => { e.preventDefault(); keys[k] = true; if (st.mode !== "manual") setMode("manual"); };
  const off = () => keys[k] = false;
  b.addEventListener("pointerdown", on); b.addEventListener("pointerup", off); b.addEventListener("pointerleave", off);
}
$("frenazo").onclick = () => { st.forceBrake = 1.6; st.frenazos++; };
$("reiniciar").onclick = () => nuevo(false);
$("con-atasco").onclick = () => nuevo(true);
$("pausa").onclick = () => { paused = !paused; $("pausa").textContent = paused ? "▶ Seguir" : "⏸ Pausa"; };
document.querySelectorAll("[data-vel]").forEach(b => b.onclick = () => {
  speedMul = +b.dataset.vel;
  document.querySelectorAll("[data-vel]").forEach(x => x.classList.toggle("activo", x === b));
});
const rs = $("r-sigma");
rs.oninput = () => { P.sigma = +rs.value; $("v-sigma").textContent = P.sigma.toFixed(2); };
rs.oninput();

// ---------- Reto: disolver el atasco ----------
let reto = null;
function nuevo(conAtasco) {
  const modo = st.mode;
  st = crear(); lastCol = 0;
  st2.fillStyle = "#14161c"; st2.fillRect(0, 0, st2.canvas.width, st2.canvas.height);
  reto = null;
  if (conAtasco) {
    st.mode = "auto";
    while (st.t < 500) { paso(st, 1 / 30); if (st.t > 60 && stats(st).parados >= 3) break; }
    for (let k = 0; k < 20 * 30; k++) paso(st, 1 / 30);   // que el atasco madure
    st.t = 0; lastCol = 0;
    reto = { inicio: 0, estable: 0, hecho: null };
    $("reto").style.display = "";
  } else $("reto").style.display = "none";
  setMode(conAtasco ? "manual" : modo);
}

function updateReto(s, dt) {
  if (!reto || reto.hecho !== null) return;
  // Disuelto: ningún coche parado y dispersión < 3 km/h durante 20 s seguidos
  if (s.parados === 0 && s.sd * 3.6 < 3) reto.estable += dt; else reto.estable = 0;
  const pct = Math.min(100, reto.estable / 20 * 100);
  $("reto-barra").style.width = pct + "%";
  $("reto-txt").textContent = reto.estable > 0 ? `Tráfico fluido… ${Math.ceil(20 - reto.estable)} s` : "Todavía hay ondas de parar y arrancar";
  if (reto.estable >= 20) {
    reto.hecho = st.t;
    $("reto-txt").textContent = `🎉 ¡Atasco disuelto en ${Math.round(st.t)} s! Choques: ${st.choques}`;
  }
}

// ---------- Bucle ----------
let prev = performance.now(), hudT = 0;
function loop(now) {
  const real = Math.min(0.1, (now - prev) / 1000); prev = now;
  if (!paused) {
    st.input.gas = keys.gas; st.input.brake = keys.brake;
    const sim = real * speedMul, n = Math.ceil(sim / (1 / 60));
    for (let k = 0; k < n; k++) paso(st, sim / n);
    drawEspacio();
    updateReto(stats(st), sim);
  }
  placeCars();
  renderer.render(scene, camera);
  drawMini();
  if ((hudT += real) > 0.1) {
    hudT = 0;
    const s = stats(st), me = st.player;
    $("h-vel").textContent = Math.round(st.v[me] * 3.6);
    $("h-gap").textContent = Math.max(0, gap(st, me)).toFixed(1) + " m";
    $("h-media").textContent = Math.round(s.media * 3.6) + " km/h";
    $("h-parados").textContent = s.parados;
    $("h-sd").textContent = (s.sd * 3.6).toFixed(1) + " km/h";
    $("h-choques").textContent = st.choques;
    $("h-tiempo").textContent = Math.floor(st.t / 60) + ":" + String(Math.floor(st.t % 60)).padStart(2, "0");
    $("h-freno").classList.toggle("on", st.acc[me] < -0.8);
  }
  requestAnimationFrame(loop);
}

// ?warmup=segundos para pruebas
const qs = new URLSearchParams(location.search);
if (qs.get("atasco")) nuevo(true);
for (let k = 0, w = Math.min(+qs.get("warmup") || 0, 600) * 30; k < w; k++) { paso(st, 1 / 30); if (k % 15 === 0) drawEspacio(); }
resize();
setMode(qs.get("modo") || "auto");
requestAnimationFrame(loop);
