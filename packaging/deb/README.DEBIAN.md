## Empaquetado Debian (.deb)

Este directorio genera un instalador `.deb` para Debian/Ubuntu con:

- Lanzador de escritorio: `estudio-biblico-desktop` (Electron del sistema)

Opcionalmente puede incluir backend, frontend y servicio systemd en modo completo.

### Requisitos de build

- `go`
- `nodejs`
- `npm`
- `dpkg-deb`

### Construir

Desde la raiz del repositorio:

```bash
chmod +x packaging/deb/build-deb.sh
./packaging/deb/build-deb.sh
```

Salida esperada:

`packaging/deb/out/estudio-biblico-desktop_<version>-<revision>_<arch>.deb`

### Modo completo (backend + frontend + systemd)

```bash
INCLUDE_SERVER=1 ./packaging/deb/build-deb.sh
```

### Instalar

```bash
sudo apt install ./packaging/deb/out/estudio-biblico-desktop_1.0.0-1_amd64.deb
```

### Notas

- El lanzador desktop usa Electron instalado en el sistema.
- Si Electron no esta disponible, `estudio-biblico-desktop` mostrara error con indicaciones.
