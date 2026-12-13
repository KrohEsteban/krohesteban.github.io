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
├── components/     # Componentes reutilizables
├── data/          # Datos estáticos (JSON)
├── pages/         # Páginas del sitio
└── styles/        # Estilos globales
```
