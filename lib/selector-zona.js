// Selector de zona sobre un mapa real (Leaflet).
// Un marco fijo (círculo o cuadrado) en el centro del mapa marca el área que se dibujará.
// El radio en metros se calcula a partir del zoom: lo que ves dentro del marco es lo que obtienes.
//
// Uso: const sel = SelectorZona({ el, centro:[lat,lon], zoom, forma:"circulo", min:150, max:5000, onCambio(z){} })
//      sel.zona() -> { centro:[lat,lon], radio, valido, motivo }
//      sel.irA(lat, lon, zoom) · sel.setForma("cuadrado") · sel.setLimites(min, max)
(function () {
  const css = `
  .sz-wrap { position: relative; border-radius: 10px; overflow: hidden; border: 1.5px solid var(--borde, #222); }
  .sz-mapa { width: 100%; height: 100%; }
  .sz-marco { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: none; z-index: 500;
    border: 2.5px solid #ff5a36; box-shadow: 0 0 0 9999px rgba(20, 18, 15, .38); transition: border-color .15s; }
  .sz-marco.circulo { border-radius: 50%; }
  .sz-marco.malo { border-color: #e02424; border-style: dashed; }
  .sz-cruz { position: absolute; left: 50%; top: 50%; width: 14px; height: 14px; transform: translate(-50%, -50%); z-index: 501; pointer-events: none; }
  .sz-cruz::before, .sz-cruz::after { content: ""; position: absolute; background: #ff5a36; }
  .sz-cruz::before { left: 6px; top: 0; width: 2px; height: 14px; } .sz-cruz::after { top: 6px; left: 0; height: 2px; width: 14px; }
  .sz-etq { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); z-index: 502; pointer-events: none;
    background: rgba(255,255,255,.95); color: #1d1b18; font: 600 12px ui-monospace, Menlo, monospace; padding: 4px 9px; border-radius: 999px; white-space: nowrap; }
  .sz-etq.malo { background: #e02424; color: #fff; }`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  window.SelectorZona = function (o) {
    const FRAC = 0.82;                                   // el marco ocupa el 82% del lado menor
    let forma = o.forma || "circulo", min = o.min || 150, max = o.max || 5000;
    o.el.classList.add("sz-wrap");
    const div = document.createElement("div"); div.className = "sz-mapa"; o.el.appendChild(div);
    const marco = document.createElement("div"); marco.className = "sz-marco " + forma; o.el.appendChild(marco);
    const cruz = document.createElement("div"); cruz.className = "sz-cruz"; o.el.appendChild(cruz);
    const etq = document.createElement("div"); etq.className = "sz-etq"; o.el.appendChild(etq);

    const map = L.map(div, { zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, worldCopyJump: true })
      .setView(o.centro, o.zoom || 14);
    // Mapa estándar de OpenStreetMap: sin clave; uso moderado con atribución (tile.openstreetmap.org)
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    function ladoPx() { const r = o.el.getBoundingClientRect(); return Math.min(r.width, r.height) * FRAC; }
    function zona() {
      const c = map.getCenter();
      const mpp = 40075016.686 * Math.cos(c.lat * Math.PI / 180) / Math.pow(2, map.getZoom() + 8);
      const radio = Math.round(ladoPx() / 2 * mpp);
      const motivo = radio > max ? "Zona demasiado grande: acércate" : radio < min ? "Zona demasiado pequeña: aléjate" : "";
      return { centro: [c.lat, ((c.lng + 540) % 360) - 180], radio, valido: !motivo, motivo };
    }
    const fmt = r => r >= 1000 ? (r / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 }) + " km" : r + " m";
    function actualizar() {
      const l = ladoPx(); marco.style.width = marco.style.height = l + "px";
      marco.className = "sz-marco " + forma;
      const z = zona();
      marco.classList.toggle("malo", !z.valido); etq.classList.toggle("malo", !z.valido);
      etq.textContent = z.valido ? (forma === "circulo" ? "radio " : "medio lado ") + "≈ " + fmt(z.radio) : z.motivo;
      o.onCambio && o.onCambio(z);
    }
    map.on("move zoom resize", actualizar);
    new ResizeObserver(() => { map.invalidateSize(); actualizar(); }).observe(o.el);
    setTimeout(actualizar, 0);

    return {
      map, zona,
      irA(lat, lon, zoom) { map.setView([lat, lon], zoom || map.getZoom()); },
      setForma(f) { forma = f; actualizar(); },
      setLimites(a, b) { min = a; max = b; actualizar(); },
    };
  };
})();
