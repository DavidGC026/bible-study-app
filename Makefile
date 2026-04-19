# Estudio Bíblico — tareas de empaquetado (Arch Linux / Debian)
#
# Requisitos: base-devel, go, nodejs, npm, electron (para el .desktop)
#
#   make arch          # genera el .pkg.tar.zst en packaging/arch/
#   make arch-install  # construye e instala con pacman (makepkg -si)
#   make arch-clean    # borra artefactos de makepkg en packaging/arch/
#   make deb           # genera .deb en packaging/deb/out/

ARCHDIR := $(CURDIR)/packaging/arch
DEBDIR := $(CURDIR)/packaging/deb

.PHONY: arch arch-install arch-clean deb

arch:
	@test -f "$(ARCHDIR)/PKGBUILD" || { echo "No se encuentra $(ARCHDIR)/PKGBUILD"; exit 1; }
	cd "$(ARCHDIR)" && makepkg -f

arch-install:
	@test -f "$(ARCHDIR)/PKGBUILD" || { echo "No se encuentra $(ARCHDIR)/PKGBUILD"; exit 1; }
	cd "$(ARCHDIR)" && makepkg -si

arch-clean:
	rm -f "$(ARCHDIR)"/*.pkg.tar.zst "$(ARCHDIR)"/*.pkg.tar.zst.sig 2>/dev/null || true
	rm -rf "$(ARCHDIR)/pkg" "$(ARCHDIR)/src" 2>/dev/null || true

deb:
	@test -x "$(DEBDIR)/build-deb.sh" || chmod +x "$(DEBDIR)/build-deb.sh"
	"$(DEBDIR)/build-deb.sh"
