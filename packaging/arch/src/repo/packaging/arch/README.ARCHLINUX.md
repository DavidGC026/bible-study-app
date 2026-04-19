# Estudio Bíblico — paquete Arch Linux

## Construir

Desde la raíz del repositorio:

```bash
cd packaging/arch
makepkg -f
```

Se genera `estudio-biblico-1.0.0-*-x86_64.pkg.tar.zst` (u otro `arch` si compilas en aarch64).

Depende de `go` y `npm` solo en tiempo de construcción.

## Instalar

```bash
sudo pacman -U estudio-biblico-*.pkg.tar.zst
```

Escritorio opcional:

```bash
sudo pacman -S electron
estudio-biblico-desktop
```

## Servidor local (PostgreSQL)

1. Crea la base e importa, por orden típico, el esquema y migraciones bajo `/usr/share/estudio-biblico/sql/`, más `bible_pg.sql` si aplica.
2. Ajusta `DATABASE_URL`, `JWT_SECRET`, `PORT`, `WEB_DIR` y `UPLOAD_DIR` en `/etc/estudio-biblico/server.conf`.
3. Activa usuario y directorios (la primera vez, tras instalar):

   ```bash
   sudo systemd-sysusers
   sudo systemd-tmpfiles --create
   ```

4. Arranque:

   ```bash
   sudo systemctl enable --now estudio-biblico
   ```

## Desinstalar

```bash
sudo pacman -Rns estudio-biblico
```

`-Rns` quita el paquete y dependencias que ya no use ningún otro paquete opcional.

**Puede quedar:** datos en `/var/lib/estudio-biblico`, la base PostgreSQL que creaste, y copias de `/etc/estudio-biblico/*.conf` si las renombraste o generaste `.pacsave` al cambiar el paquete. Revísalos y elimínalos a mano si ya no los necesitas.

## Escritorio y caché

La app de Electron usa una sesión aislada; si ves una UI antigua tras actualizar, cierra la app por completo o comprueba la documentación de la partición de sesión en `desktop/main.cjs`.
