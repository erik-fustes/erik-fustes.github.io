# Proyectos tontos

Web estática sin dependencias ni paso de compilación: HTML, CSS y JS a pelo.

## Estructura

```
index.html        portada con la lista de proyectos
style.css         estilos comunes (los proyectos también los usan)
proyectos.js      LISTA DE PROYECTOS: edita esto para añadir uno
app.js            pinta las tarjetas y los filtros
proyectos/
  que-hago/       primer proyecto: generador anti-aburrimiento
  plantilla/      cópiala para empezar uno nuevo
```

## Verla en local

Abre `index.html` con doble clic, o para ir más fino:

```
python -m http.server 8000
```

y entra en http://localhost:8000

## Publicarla gratis en GitHub Pages

1. Crea una cuenta en github.com si no tienes.
2. Crea un repositorio **público** llamado exactamente `TU_USUARIO.github.io`.
3. Sube el contenido de esta carpeta (en la web de GitHub: *Add file → Upload files*, arrastras todo y *Commit*).
   O desde terminal:
   ```
   git init
   git add .
   git commit -m "primera versión"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/TU_USUARIO.github.io.git
   git push -u origin main
   ```
4. En el repo: *Settings → Pages → Source: Deploy from a branch → main / (root)*.
5. En uno o dos minutos estará en `https://TU_USUARIO.github.io`.

Cada `git push` la actualiza sola.

### Alternativa: Cloudflare Pages
Mismo repo, pero conectándolo en Cloudflare (Workers & Pages → Create → Pages → conectar GitHub).
Sin paso de build, directorio de salida `/`. Ventaja: ancho de banda sin límite y funciones serverless
si algún día un proyecto necesita backend.

## Añadir un proyecto

1. Copia `proyectos/plantilla` → `proyectos/mi-cosa`.
2. Añade una entrada al principio de `PROYECTOS` en `proyectos.js`.
3. Push. Listo.
