# Estudio Bíblico — tareas de empaquetado (Arch Linux)
#
# Requisitos: base-devel, go, nodejs, npm, electron (para el .desktop)
#
#   make arch          # genera el .pkg.tar.zst en packaging/arch/
#   make arch-install  # construye e instala con pacman (makepkg -si)
#   make arch-clean    # borra artefactos de makepkg en packaging/arch/

ARCHDIR := $(CURDIR)/packaging/arch

.PHONY: arch arch-install arch-clean

arch:
	@test -f "$(ARCHDIR)/PKGBUILD" || { echo "No se encuentra $(ARCHDIR)/PKGBUILD"; exit 1; }
	cd "$(ARCHDIR)" && makepkg -f

arch-install:
	@test -f "$(ARCHDIR)/PKGBUILD" || { echo "No se encuentra $(ARCHDIR)/PKGBUILD"; exit 1; }
	cd "$(ARCHDIR)" && makepkg -si

arch-clean:
	rm -f "$(ARCHDIR)"/*.pkg.tar.zst "$(ARCHDIR)"/*.pkg.tar.zst.sig 2>/dev/null || true
	rm -rf "$(ARCHDIR)/pkg" "$(ARCHDIR)/src" 2>/dev/null || true
