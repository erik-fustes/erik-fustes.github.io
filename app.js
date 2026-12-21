(function () {
  const grid = document.getElementById("grid");
  const filtros = document.getElementById("filtros");
  const contador = document.getElementById("contador");
  let activa = "todos";

  const etiquetas = ["todos", ...new Set(PROYECTOS.flatMap(p => p.etiquetas))];

  function pintarFiltros() {
    filtros.innerHTML = "";
    etiquetas.forEach(e => {
      const b = document.createElement("button");
      b.textContent = e;
      b.className = e === activa ? "activo" : "";
      b.onclick = () => { activa = e; pintarFiltros(); pintarGrid(); };
      filtros.appendChild(b);
    });
  }

  function pintarGrid() {
    const lista = PROYECTOS.filter(p => activa === "todos" || p.etiquetas.includes(activa));
    grid.innerHTML = "";
    lista.forEach((p, i) => {
      const a = document.createElement("a");
      a.className = "card";
      a.href = p.url;
      a.style.setProperty("--giro", (i % 2 ? 1 : -1) * (0.6 + (i % 3) * 0.4) + "deg");
      a.innerHTML = `
        <div class="emoji">${p.emoji}</div>
        <h2></h2>
        <p></p>
        <div class="meta">
          <span>${p.etiquetas.map(t => "#" + t).join(" ")}</span>
          <time>${p.fecha}</time>
        </div>`;
      a.querySelector("h2").textContent = p.titulo;
      a.querySelector("p").textContent = p.descripcion;
      grid.appendChild(a);
    });
    contador.textContent = `${PROYECTOS.length} proyecto${PROYECTOS.length === 1 ? "" : "s"} inútil${PROYECTOS.length === 1 ? "" : "es"}`;
  }

  pintarFiltros();
  pintarGrid();
})();
