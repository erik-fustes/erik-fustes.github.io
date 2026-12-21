// ¿Existe este pueblo?
// Datos: municipios de España en Wikidata (consulta SPARQL en directo, sin clave).
// Los falsos los genera una cadena de Markov de orden 3 entrenada con los nombres reales.

const SPARQL = `
SELECT ?name (MAX(?p) AS ?pop) (SAMPLE(?areaName) AS ?area) WHERE {
  ?m wdt:P31 wd:Q2074737; rdfs:label ?name. FILTER(LANG(?name) = "es")
  OPTIONAL { ?m wdt:P1082 ?p }
  OPTIONAL { ?m wdt:P131 ?a. ?a rdfs:label ?areaName. FILTER(LANG(?areaName) = "es") }
} GROUP BY ?m ?name`;

const CACHE = "existe-municipios-v1";
const ORDEN = 3;

// ---------- Markov ----------
function entrenar(nombres) {
  const tabla = new Map();
  for (const n of nombres) {
    const s = "^".repeat(ORDEN) + n + "$";
    for (let i = 0; i < s.length - ORDEN; i++) {
      const k = s.slice(i, i + ORDEN), c = s[i + ORDEN];
      if (!tabla.has(k)) tabla.set(k, []);
      tabla.get(k).push(c);
    }
  }
  return tabla;
}

function inventar(tabla, reales) {
  for (let intento = 0; intento < 500; intento++) {
    let k = "^".repeat(ORDEN), out = "";
    while (out.length < 40) {
      const ops = tabla.get(k);
      if (!ops) break;
      const c = ops[Math.floor(Math.random() * ops.length)];
      if (c === "$") break;
      out += c;
      k = k.slice(1) + c;
    }
    const limpio = out.trim();
    if (limpio.length < 5 || limpio.length > 28) continue;
    if (reales.has(limpio.toLowerCase())) continue;     // que no sea real por casualidad
    if (/[\s-]$|^[\s-]|\s{2}|\//.test(limpio)) continue;
    if (/ (de|del|la|las|los|el|y|i)$/i.test(limpio)) continue; // que no acabe a medias
    return limpio;
  }
  return null;
}

if (typeof module !== "undefined") module.exports = { entrenar, inventar };

// ---------- Juego ----------
if (typeof document !== "undefined") {
  const $ = id => document.getElementById(id);
  let municipios = [], tabla, reales, actual = null, racha = 0, record = 0, aciertos = 0, jugadas = 0;
  try { record = +localStorage.getItem("existe-record") || 0; } catch (e) {}

  async function cargar() {
    if (window.__MOCK__) return window.__MOCK__;
    // 1) Copia local generada por GitHub Actions (rápida y fiable)
    try {
      const r = await fetch("municipios.json", { cache: "no-cache" });
      if (r.ok) { const d = await r.json(); if (d.length > 1000) return d; }
    } catch (e) {}
    // 2) Caché del navegador
    try {
      const c = JSON.parse(localStorage.getItem(CACHE) || "null");
      if (c && Date.now() - c.t < 7 * 864e5) return c.d;
    } catch (e) {}
    // 3) Wikidata en directo (respaldo)
    const url = "https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(SPARQL);
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 45000);
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const d = j.results.bindings
      .map(b => ({ n: b.name.value, p: b.pop ? Math.round(+b.pop.value) : null, a: b.area ? b.area.value : null }))
      .filter(x => x.n && !/^Q\d+$/.test(x.n));
    try { localStorage.setItem(CACHE, JSON.stringify({ t: Date.now(), d })); } catch (e) {}
    return d;
  }

  function marcador() {
    $("racha").textContent = racha;
    $("record").textContent = record;
    $("pct").textContent = jugadas ? Math.round(100 * aciertos / jugadas) + "%" : "–";
  }

  function nueva() {
    $("resultado").className = "resultado";
    $("resultado").innerHTML = "";
    $("botones").style.display = "";
    $("siguiente").style.display = "none";
    if (Math.random() < 0.5) {
      const m = municipios[Math.floor(Math.random() * municipios.length)];
      actual = { nombre: m.n, real: true, m };
    } else {
      actual = { nombre: inventar(tabla, reales), real: false };
      if (!actual.nombre) return nueva();
    }
    const el = $("nombre");
    el.classList.remove("entra"); void el.offsetWidth; el.classList.add("entra");
    el.textContent = actual.nombre;
  }

  function responder(diceReal) {
    const ok = diceReal === actual.real;
    jugadas++;
    if (ok) { aciertos++; racha++; if (racha > record) { record = racha; try { localStorage.setItem("existe-record", record); } catch (e) {} } }
    else racha = 0;
    marcador();

    const r = $("resultado");
    r.className = "resultado " + (ok ? "ok" : "mal");
    const titulo = document.createElement("div");
    titulo.className = "veredicto";
    titulo.textContent = ok ? pick(["¡Bien!", "¡Exacto!", "Eso es.", "Ojo clínico."]) : pick(["¡Nooo!", "Te ha pillado.", "Casi.", "Ups."]);
    const txt = document.createElement("p");
    if (actual.real) {
      const m = actual.m;
      txt.innerHTML = "Existe de verdad" + (m.a ? `, en <b></b>` : "") + "." +
        (m.p ? ` Tiene ${m.p.toLocaleString("es-ES")} habitante${m.p === 1 ? "" : "s"}.` : "");
      if (m.a) txt.querySelector("b").textContent = m.a;
      const a = document.createElement("a");
      a.href = "https://es.wikipedia.org/wiki/Special:Search?search=" + encodeURIComponent(m.n);
      a.target = "_blank"; a.rel = "noopener";
      a.textContent = "Ver en Wikipedia →";
      r.append(titulo, txt, a);
    } else {
      txt.textContent = "Es inventado. Lo ha escrito un algoritmo que se ha leído los " +
        municipios.length.toLocaleString("es-ES") + " nombres de municipios de España.";
      r.append(titulo, txt);
    }
    $("botones").style.display = "none";
    $("siguiente").style.display = "";
    $("siguiente").focus();
  }

  const pick = a => a[Math.floor(Math.random() * a.length)];

  $("si").onclick = () => responder(true);
  $("no").onclick = () => responder(false);
  $("siguiente").onclick = nueva;
  document.addEventListener("keydown", e => {
    if ($("botones").style.display !== "none" && actual) {
      if (e.key === "ArrowLeft" || e.key.toLowerCase() === "e") responder(true);
      if (e.key === "ArrowRight" || e.key.toLowerCase() === "i") responder(false);
    } else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); nueva(); }
  });

  cargar().then(d => {
    municipios = d;
    reales = new Set(d.map(x => x.n.toLowerCase()));
    tabla = entrenar(d.map(x => x.n));
    $("cargando").style.display = "none";
    $("juego").style.display = "";
    $("total").textContent = d.length.toLocaleString("es-ES");
    marcador();
    nueva();
  }).catch(err => {
    $("cargando").textContent = "No he podido cargar los municipios (" + (err.name === "AbortError" ? "tiempo agotado" : err.message) +
      "). Prueba a recargar en un rato.";
  });
}
