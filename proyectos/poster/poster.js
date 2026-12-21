// Tu ciudad en un póster — datos © OpenStreetMap contributors (ODbL)
(() => {
  const $ = id => document.getElementById(id);

  const OVERPASS = window.__OVERPASS__ || [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ];

  const TEMAS = {
    papel:     { nombre: "Papel",      bg: "#f4efe6", road: "#1d1b18", water: "#a9c4d4", park: "#d3dcbc", rail: "#6b655c", text: "#1d1b18" },
    noche:     { nombre: "Noche",      bg: "#10141f", road: "#ebe4d0", water: "#1f3b5c", park: "#18261d", rail: "#8a8574", text: "#ebe4d0" },
    blueprint: { nombre: "Plano",      bg: "#1d4f82", road: "#f2f6fa", water: "#143b63", park: "#235a8f", rail: "#a9c4e0", text: "#f2f6fa" },
    terracota: { nombre: "Terracota",  bg: "#ecdcc8", road: "#8c3a20", water: "#9db8b0", park: "#d9caa2", rail: "#b07a5e", text: "#5e2614" },
    pastel:    { nombre: "Pastel",     bg: "#fdf6ee", road: "#4a4a6a", water: "#bcd9ea", park: "#d4e6c4", rail: "#9a9ab8", text: "#4a4a6a" },
    tinta:     { nombre: "Tinta roja", bg: "#ffffff", road: "#c0392b", water: "#f3d3cf", park: "#fbe9e6", rail: "#e08a80", text: "#c0392b" },
    bosque:    { nombre: "Bosque",     bg: "#e7ece1", road: "#23402c", water: "#9cc0b4", park: "#c4d6b0", rail: "#5d7a63", text: "#23402c" },
  };

  // Grosor (px a 1200 de ancho) por tipo de vía
  const ANCHO = {
    motorway: 4.2, motorway_link: 2.4, trunk: 3.8, trunk_link: 2.2, primary: 3.3, primary_link: 2, secondary: 2.7,
    secondary_link: 1.8, tertiary: 2.2, tertiary_link: 1.5, unclassified: 1.4, residential: 1.4, living_street: 1.2,
    pedestrian: 1.3, service: 0.8, footway: 0.5, path: 0.5, cycleway: 0.55, steps: 0.5, track: 0.5,
  };
  const ORDEN = Object.keys(ANCHO).sort((a, b) => ANCHO[a] - ANCHO[b]);

  const LUGARES = {
    "Donostia": [43.3183, -1.9812], "Bilbao": [43.2630, -2.9350], "Vitoria-Gasteiz": [42.8467, -2.6716],
    "Pamplona": [42.8169, -1.6432], "Barcelona · Eixample": [41.3917, 2.1649], "Madrid · Centro": [40.4168, -3.7038],
    "Venecia": [45.4371, 12.3326], "París": [48.8566, 2.3522], "Nueva York · Manhattan": [40.7580, -73.9855],
  };

  const S = {
    centro: [43.3183, -1.9812], nombre: "Donostia", sub: "", radio: 1500, detalle: "normal",
    tema: "papel", forma: "circulo", fuente: "sans", grosor: 1, datos: null,
  };

  // ---------- Descarga de datos ----------
  const NIVELES = {
    basico: "motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link",
    normal: "motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|pedestrian",
    maximo: Object.keys(ANCHO).join("|"),
  };
  function consulta(lat, lon, r, detalle) {
    const a = `(around:${r},${lat},${lon})`;
    return `[out:json][timeout:60];
(
  way["highway"~"^(${NIVELES[detalle] || NIVELES.normal})$"]${a};
  way["waterway"~"^(river|canal)$"]${a};
  way["natural"="water"]${a};
  relation["natural"="water"]${a};
  way["waterway"="riverbank"]${a};
  way["leisure"="park"]${a};
  way["railway"="rail"]${a};
);
out geom(${bboxDe(lat, lon, r)});`;
  }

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

  async function descargar(lat, lon, r, detalle) {
    const json = await overpassRapido(consulta(lat, lon, r, detalle), `poster|${lat.toFixed(4)}|${lon.toFixed(4)}|${r}|${detalle}`, estado, "calles");
    estado("Procesando…");
    return procesar(json, lat, lon);
  }

  // Convierte a metros alrededor del centro (proyección equirectangular local)
  function procesar(json, lat0, lon0) {
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    const P = g => g.filter(Boolean).map(p => [(p.lon - lon0) * kx, -(p.lat - lat0) * ky]);
    // Las líneas recortadas por el servidor traen null donde salen del área: se parten en tramos
    const tramos = g => { const out = []; let cur = []; for (const p of g) { if (p) cur.push(p); else { if (cur.length > 1) out.push(cur); cur = []; } } if (cur.length > 1) out.push(cur); return out.map(P); };
    const d = { roads: [], waterA: [], waterL: [], parks: [], rail: [] };
    for (const el of json.elements) {
      const t = el.tags || {};
      if (el.type === "relation") {
        for (const m of el.members || []) if (m.geometry && m.role === "outer") d.waterA.push(P(m.geometry));
        continue;
      }
      if (!el.geometry) continue;
      if (t.highway) for (const g of tramos(el.geometry)) d.roads.push({ c: t.highway, g });
      else if (t.natural === "water" || t.waterway === "riverbank") d.waterA.push(P(el.geometry));
      else if (t.waterway) for (const g of tramos(el.geometry)) d.waterL.push({ w: t.waterway === "river" ? 5 : 3.5, g });
      else if (t.leisure || t.landuse) d.parks.push(P(el.geometry));
      else if (t.railway) for (const g of tramos(el.geometry)) d.rail.push(g);
    }
    d.roads.sort((a, b) => ORDEN.indexOf(a.c) - ORDEN.indexOf(b.c));
    return d;
  }

  async function buscar(q) {
    try {
      const r = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=es&q=" + encodeURIComponent(q));
      const j = await r.json();
      if (j[0]) return [+j[0].lat, +j[0].lon, j[0].display_name.split(",")[0]];
    } catch (e) {}
    const r = await fetch("https://photon.komoot.io/api/?limit=1&q=" + encodeURIComponent(q));
    const j = await r.json();
    const f = j.features && j.features[0];
    if (!f) throw new Error("No encuentro ese lugar");
    return [f.geometry.coordinates[1], f.geometry.coordinates[0], f.properties.name || q];
  }

  // ---------- Dibujo ----------
  const W = 1200, H = 1680;   // proporción 5:7 (como 50×70 cm)

  function coords(lat, lon) {
    const f = (v, p, n) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? p : n}`;
    return `${f(lat, "N", "S")}   ${f(lon, "E", "O")}`;
  }

  // Dibuja el póster en un "lienzo" abstracto (canvas 2D o generador SVG)
  function dibujar(c, escala = 1) {
    const T = TEMAS[S.tema], k = escala;
    c.rect(0, 0, W * k, H * k, T.bg);
    const m = 90 * k;                                   // margen
    let area;                                            // zona del mapa
    if (S.forma === "sangre") area = { x: 0, y: 0, w: W * k, h: 1250 * k };
    else { const lado = W * k - 2 * m; area = { x: m, y: m, w: lado, h: lado }; }
    const cx = area.x + area.w / 2, cy = area.y + area.h / 2;
    const sc = Math.max(area.w, area.h) / (2 * S.radio) * (S.forma === "circulo" ? 1 : 1.0);
    const tr = g => g.map(([x, y]) => [cx + x * sc, cy + y * sc]);

    c.save();
    if (S.forma === "circulo") c.clipCircle(cx, cy, area.w / 2);
    else c.clipRect(area.x, area.y, area.w, area.h);

    if (S.datos) {
      const d = S.datos, g = S.grosor * k * (2000 / S.radio) ** 0.35;
      for (const p of d.parks) c.poly(tr(p), T.park);
      for (const p of d.waterA) c.poly(tr(p), T.water);
      for (const w of d.waterL) c.line(tr(w.g), T.water, w.w * g * 1.6);
      for (const r of d.roads) c.line(tr(r.g), T.road, (ANCHO[r.c] || 0.6) * g);
      for (const r of d.rail) c.line(tr(r), T.rail, 1.6 * g, [4 * k, 3 * k]);
    }
    c.restore();
    if (S.forma === "circulo") c.ring(cx, cy, area.w / 2 + 10 * k, T.text, 1.5 * k);

    // Texto
    const serif = S.fuente === "serif";
    const ty = S.forma === "sangre" ? 1250 * k : area.y + area.h;
    const titulo = (S.nombre || "").toUpperCase();
    const size = Math.min(96, 1500 / Math.max(6, titulo.length)) * k;
    c.text(titulo, W * k / 2, ty + 150 * k, size, T.text, serif ? `600 ${size}px Georgia, 'Times New Roman', serif` : `800 ${size}px system-ui, -apple-system, 'Segoe UI', sans-serif`, size * 0.22);
    c.rect(W * k / 2 - 40 * k, ty + 190 * k, 80 * k, 2 * k, T.text);
    c.text(S.sub || coords(...S.centro), W * k / 2, ty + 245 * k, 22 * k, T.text,
      `${serif ? "italic 400" : "500"} ${22 * k}px ${serif ? "Georgia, serif" : "ui-monospace, Menlo, Consolas, monospace"}`, 3 * k);
    c.text("© OpenStreetMap contributors", W * k - 40 * k, H * k - 28 * k, 11 * k, T.text, `400 ${11 * k}px system-ui, sans-serif`, 0, "right", 0.55);
  }

  // Adaptador canvas 2D
  function canvasAdapter(ctx) {
    return {
      rect(x, y, w, h, col) { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); },
      save() { ctx.save(); }, restore() { ctx.restore(); },
      clipCircle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip(); },
      clipRect(x, y, w, h) { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); },
      poly(pts, col) { if (pts.length < 3) return; ctx.beginPath(); ctx.moveTo(...pts[0]); for (const p of pts) ctx.lineTo(...p); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); },
      line(pts, col, w, dash) {
        if (pts.length < 2) return;
        ctx.beginPath(); ctx.moveTo(...pts[0]); for (const p of pts) ctx.lineTo(...p);
        ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.3, w); ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
      },
      ring(x, y, r, col, w) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); },
      text(t, x, y, size, col, font, spacing = 0, align = "center", alpha = 1) {
        ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = col; ctx.font = font; ctx.textAlign = align; ctx.textBaseline = "alphabetic";
        if ("letterSpacing" in ctx) { ctx.letterSpacing = spacing + "px"; ctx.fillText(t, x + (align === "center" ? spacing / 2 : 0), y); }
        else ctx.fillText(t, x, y);
        ctx.restore();
      },
    };
  }

  // Adaptador SVG (para imprimir en grande o editar en Illustrator/Inkscape)
  function svgAdapter() {
    const out = []; let clipN = 0; const open = [];
    const f = v => Math.round(v * 10) / 10;
    const pts = p => p.map(([x, y]) => f(x) + "," + f(y)).join(" ");
    const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return {
      out,
      rect(x, y, w, h, col) { out.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${col}"/>`); },
      save() {}, restore() { while (open.length) out.push(open.pop()); },
      clipCircle(x, y, r) { const id = "c" + clipN++; out.push(`<clipPath id="${id}"><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/></clipPath><g clip-path="url(#${id})">`); open.push("</g>"); },
      clipRect(x, y, w, h) { const id = "c" + clipN++; out.push(`<clipPath id="${id}"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"/></clipPath><g clip-path="url(#${id})">`); open.push("</g>"); },
      poly(p, col) { if (p.length >= 3) out.push(`<polygon points="${pts(p)}" fill="${col}"/>`); },
      line(p, col, w, dash) { if (p.length >= 2) out.push(`<polyline points="${pts(p)}" fill="none" stroke="${col}" stroke-width="${f(Math.max(0.3, w))}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash.join(" ")}"` : ""}/>`); },
      ring(x, y, r, col, w) { out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="none" stroke="${col}" stroke-width="${w}"/>`); },
      text(t, x, y, size, col, font, spacing = 0, align = "center", alpha = 1) {
        const anchor = align === "center" ? "middle" : align === "right" ? "end" : "start";
        out.push(`<text x="${f(x)}" y="${f(y)}" fill="${col}" fill-opacity="${alpha}" text-anchor="${anchor}" letter-spacing="${spacing}" style="font:${font}">${esc(t)}</text>`);
      },
    };
  }

  const canvas = $("poster"), ctx = canvas.getContext("2d");
  canvas.width = W; canvas.height = H;
  function render() { dibujar(canvasAdapter(ctx)); }

  // ---------- Interfaz ----------
  function estado(t, err) { const e = $("estado"); e.textContent = t || ""; e.className = err ? "estado error" : "estado"; }

  let tituloManual = false, ultimo = null;
  async function nombreDelLugar(lat, lon) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=12&accept-language=es&lat=${lat}&lon=${lon}`);
      const a = (await r.json()).address || {};
      return a.city || a.town || a.village || a.municipality || a.suburb || a.county || "";
    } catch (e) { return ""; }
  }

  async function cargar(desdeMapa = true) {
    if (desdeMapa && sel) {
      const z = sel.zona();
      if (!z.valido) { estado(z.motivo, true); return; }
      S.centro = z.centro; S.radio = z.radio; ultimo = z; $("generar").classList.remove("pendiente");
      if (!tituloManual) nombreDelLugar(...S.centro).then(n => { if (n && !tituloManual) { S.nombre = n; $("titulo").value = n; render(); } });
    }
    $("generar").disabled = true;
    try {
      S.datos = null; render();
      const t0 = performance.now();
      S.datos = await descargar(...S.centro, S.radio, S.detalle);
      const n = S.datos.roads.length;
      estado(`${n.toLocaleString("es-ES")} calles · ${((performance.now() - t0) / 1000).toFixed(1)} s`);
      render();
    } catch (e) {
      estado("No he podido descargar el mapa (" + (e.name === "AbortError" ? "tiempo agotado" : e.message) + "). Acerca un poco el mapa o espera un minuto: los servidores de OpenStreetMap son gratuitos y a veces están saturados.", true);
    } finally { $("generar").disabled = false; }
  }

  // Mapa para elegir la zona
  const sel = window.SelectorZona ? SelectorZona({
    el: $("mapa"), centro: S.centro, zoom: 13.5, forma: "circulo", min: 300, max: 5000,
    onCambio: z => {   // resalta el botón si el encuadre ha cambiado desde el último dibujo
      const cambiado = !ultimo || Math.abs(z.radio - ultimo.radio) > z.radio * 0.03 ||
        Math.hypot((z.centro[0] - ultimo.centro[0]) * 110540, (z.centro[1] - ultimo.centro[1]) * 80000) > z.radio * 0.03;
      $("generar").classList.toggle("pendiente", z.valido && cambiado);
    },
  }) : null;

  // Lugares rápidos: mueven el mapa y dibujan
  for (const [nom, c] of Object.entries(LUGARES)) {
    const b = document.createElement("button"); b.textContent = nom;
    b.onclick = () => { tituloManual = false; sel.irA(c[0], c[1], 13.75); $("q").value = nom; setTimeout(() => cargar(), 50); };
    $("lugares").appendChild(b);
  }
  $("buscar").onsubmit = async e => {
    e.preventDefault();
    const q = $("q").value.trim(); if (!q) return;
    estado("Buscando lugar…");
    try {
      const [lat, lon, nom] = await buscar(q);
      tituloManual = false; sel.irA(lat, lon, 14);
      estado("Ajusta el encuadre y pulsa «Dibujar esta zona».");
    } catch (err) { estado("No encuentro ese lugar. Prueba con otro nombre.", true); }
  };
  $("generar").onclick = () => cargar();

  // Temas
  for (const [id, t] of Object.entries(TEMAS)) {
    const b = document.createElement("button");
    b.className = "tema" + (id === S.tema ? " activo" : ""); b.title = t.nombre;
    b.innerHTML = `<span style="background:${t.bg}"><i style="background:${t.road}"></i><i style="background:${t.water}"></i></span>${t.nombre}`;
    b.onclick = () => { S.tema = id; document.querySelectorAll(".tema").forEach(x => x.classList.toggle("activo", x === b)); render(); };
    $("temas").appendChild(b);
  }
  const grupo = (sel, key, rerender = true) => document.querySelectorAll(sel).forEach(b => b.onclick = () => {
    S[key] = b.dataset.v; document.querySelectorAll(sel).forEach(x => x.classList.toggle("activo", x === b));
    if (key === "detalle") cargar(false);
    else { if (key === "forma" && sel) sel.setForma(S.forma === "circulo" ? "circulo" : "cuadrado"); if (rerender) render(); }
  });
  grupo("[data-forma]", "forma"); grupo("[data-fuente]", "fuente"); grupo("[data-detalle]", "detalle");

  $("titulo").oninput = e => { S.nombre = e.target.value; tituloManual = true; render(); };
  $("subtitulo").oninput = e => { S.sub = e.target.value; render(); };
  const rg = $("grosor"); rg.oninput = () => { S.grosor = +rg.value; $("v-grosor").textContent = "×" + S.grosor.toFixed(1); render(); }; rg.oninput();

  // Descargas
  const nombreArchivo = ext => "poster-" + (S.nombre || "ciudad").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-") + "." + ext;
  function bajar(blob, nombre) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  $("png").onclick = () => {
    const k = 3, c = document.createElement("canvas"); c.width = W * k; c.height = H * k;   // 3600×5040 px (~50×70 cm a 180 ppp)
    dibujar(canvasAdapter(c.getContext("2d")), k);
    c.toBlob(b => bajar(b, nombreArchivo("png")), "image/png");
  };
  $("svg").onclick = () => {
    const s = svgAdapter(); dibujar(s, 1);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${s.out.join("")}</svg>`;
    bajar(new Blob([svg], { type: "image/svg+xml" }), nombreArchivo("svg"));
  };

  // Arranque (window.__MOCK__ permite probar sin red)
  $("titulo").value = S.nombre;
  if (window.__MOCK__) { S.datos = procesar(window.__MOCK__, ...S.centro); render(); estado("Datos de prueba"); }
  else { render(); setTimeout(() => cargar(), 100); }
})();
