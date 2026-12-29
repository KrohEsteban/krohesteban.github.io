# Mi página personal

Mi sitio web personal construido con Astro y desplegado en GitHub Pages.

## 🚀 Desarrollo

El sitio corre en el container `app`, que sirve Astro en el puerto 4321:

```bash
# Levantar el entorno de desarrollo
make dev

# Equivalente explícito
docker compose -f .docker/compose.yaml up app
```

Abrí <http://localhost:4321> para ver el sitio. `make down` detiene los
servicios.

## ✅ Chequeos

`make check` es el único punto de entrada. Corre dentro del container `cli`
para que la máquina del operador y CI usen exactamente el mismo toolchain:

```bash
docker compose -f .docker/compose.yaml run --rm cli make check
```

En el host, `make check` se niega a ejecutar nada y muestra ese comando. Los
targets individuales (`check-json`, `check-actions`, `check-astro`, …) sólo
funcionan dentro del container. `make help` lista todos los targets.

`make check` escribe `node_modules/`, `dist/` y `.astro/` como el usuario por
defecto del container (root), así que esos archivos quedan con dueño root en
el host. `make clean` los borra desde dentro del container:

```bash
make clean
```

Después de un `make check`, el `node_modules/` del host contiene binarios musl
y un `npm run dev` en el host falla hasta hacer `make clean` y un `npm ci` en
el host. `make clean` necesita la imagen `estebankroh-cli:local`; si no existe,
imprime el comando de recuperación:

```bash
docker compose -f .docker/compose.yaml build cli
```

## 📦 Deploy

El sitio se despliega automáticamente a GitHub Pages cuando se hace push a la
rama `master`.

## 🏗️ Tecnologías

- [Astro](https://astro.build/) - Framework web estático
- GitHub Pages - Hosting
- GitHub Actions - CI/CD (actions oficiales)
- Docker - Entorno de desarrollo y chequeos
- Node 26 - Versión única declarada en `.nvmrc`, en el `FROM node:26-alpine` del
  Dockerfile y en `engines.node`; los tres tienen que coincidir
- TypeScript 6.0.3 - Fijado porque `@astrojs/check@0.9.12` declara
  `typescript: ^5.0.0 || ^6.0.0` y `astro check` aborta con TypeScript 7

## 📁 Estructura del proyecto

```text
src/
├── assets/         # Imágenes del sitio
│   ├── cert/       # aws-cert.png opcional para la certificación
│   └── hockey/     # patinaje-1.jpg a patinaje-8.jpg opcionales (2 por paso)
├── components/     # Secciones, chips, capa PCB y firma
├── data/           # Contenido ES/EN, contactos y configuración OG
├── pages/          # index.astro y og.jpg.ts
├── scripts/        # Generador de la capa PCB (circuit.ts)
└── styles/         # Estilos globales
```

El contenido en español e inglés vive en `src/data/es.json` y
`src/data/en.json`. Las imágenes opcionales se detectan automáticamente en
build: `src/assets/cert/aws-cert.png` para la insignia de certificación y
`src/assets/hockey/patinaje-1.jpg` a `patinaje-8.jpg` para la línea de tiempo
de roller hockey, con dos imágenes por paso. Si no existen, la página muestra
marcadores de posición y el build sigue funcionando.

La capa decorativa de circuito (`src/components/PcbLayer.astro`) se dibuja en
el cliente con `src/scripts/circuit.ts`. En cada carga de página se elige una
semilla aleatoria de 32 bits con `crypto.getRandomValues` (o `Math.random` como
alternativa) y se conserva en una variable de esa carga, de modo que el mismo
trazado se reutiliza en `load`, `resize` con debounce y cambios de idioma
mientras la página sigue abierta; recargar genera un trazado nuevo. Si no hay
una semilla válida, el generador usa `data-seed` y la constante `CIRCUIT_SEED`
(`20261231`) como respaldo del HTML generado en el servidor. El módulo también
se importa en el build para compartir las etiquetas técnicas; el HTML generado
en el servidor no se reemplaza.
