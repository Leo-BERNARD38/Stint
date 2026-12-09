import { el } from "../../utils/dom.js";
import { THEMES } from "../../core/constants.js";
import { icon } from "../icons.js";
import { viewTransition, EASE } from "../motion.js";

const ICON_NAMES = { system: "sun-moon", light: "sun", dark: "moon" };
const LABELS = { system: "Système", light: "Clair", dark: "Sombre" };

/**
 * Gère le thème (clair / sombre / système) : applique data-theme, synchronise
 * le bouton cyclique du header **et** le contrôle segmenté des réglages, et
 * tient à jour la couleur de la barre système (meta theme-color) — utile en PWA.
 */
export class ThemeView {
  #lastIcon = null; // évite de ré-injecter (et ré-animer) l'icône à chaque rendu
  #applied = null;  // le thème déjà posé : `render` ne retouche rien s'il n'a pas changé

  constructor(app) {
    this.app = app;
    this.toggle = el("themeToggle");
    this.seg = el("themeSeg");
    this.segBtns = [...this.seg.querySelectorAll("[data-theme-opt]")];
    this.meta = document.querySelector('meta[name="theme-color"]');
    this.media = window.matchMedia("(prefers-color-scheme: dark)");
  }

  bind() {
    this.toggle.addEventListener("click", () => {
      const i = THEMES.indexOf(this.app.store.settings.theme);
      this.#switch(THEMES[(i + 1) % THEMES.length], this.toggle);
    });
    this.seg.addEventListener("click", (e) => {
      const b = e.target.closest("[data-theme-opt]");
      if (b) this.#switch(b.dataset.themeOpt, b);
    });
    this.media.addEventListener("change", () => {
      if (this.app.store.settings.theme === "system") this.#updateMeta("system");
    });
  }

  /**
   * Change de thème en le FAISANT NAÎTRE du bouton : le nouveau thème s'étend
   * en cercle depuis le point cliqué (View Transition). Les transitions de
   * couleur sont coupées le temps de la bascule — sinon chaque bouton
   * interpolait sa teinte à son rythme et le changement « bavait ».
   */
  #switch(theme, from) {
    if (theme === this.app.store.settings.theme) return;
    const root = document.documentElement;
    root.classList.add("theme-swap");
    const release = () => requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-swap")));
    const vt = viewTransition(() => this.app.setTheme(theme));
    if (!vt) { release(); return; }
    vt.ready.then(() => {
      const r = from.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
        { duration: 360, easing: EASE.out, pseudoElement: "::view-transition-new(root)" });
    }).catch(() => {});
    vt.finished.finally(release);
  }

  /**
   * Ne fait RIEN si le thème n'a pas changé. Il tournait à chaque rendu (donc
   * à chaque clic et toutes les 15 s) : relire le fond calculé force le
   * navigateur à recalculer les styles de la page — 10 à 15 ms par clic sur un
   * portable modeste, la moitié de la latence d'un changement d'onglet.
   */
  render() {
    const theme = this.app.store.settings.theme;
    if (theme === this.#applied) return;
    this.#applied = theme;
    const root = document.documentElement;
    root.dataset.theme = theme;
    // Forçage inline du color-scheme : en PWA installée (standalone), le seul
    // attribut [data-theme] ne suffit pas à faire basculer light-dark().
    root.style.colorScheme = theme === "system" ? "light dark" : theme;
    this.toggle.title = "Thème : " + (LABELS[theme] ?? theme);
    // contrôle segmenté : curseur + état actif
    this.seg.style.setProperty("--seg-i", Math.max(0, THEMES.indexOf(theme)));
    this.segBtns.forEach((b) => b.classList.toggle("active", b.dataset.themeOpt === theme));
    if (theme !== this.#lastIcon) {
      this.toggle.innerHTML = icon(ICON_NAMES[theme] ?? "monitor", { size: 17 });
      this.#lastIcon = theme;
    }
    this.#updateMeta(theme);
  }

  /**
   * Couleur de la barre système. On lit le fond RÉELLEMENT calculé du body
   * plutôt que de recopier deux hex ici : `--bg` est un `light-dark()`, il ne se
   * résout qu'au calcul, et deux valeurs en dur dans le JS finiraient
   * fatalement désynchronisées de `variables.css`.
   */
  #updateMeta() {
    if (!this.meta) return;
    const bg = getComputedStyle(document.body).backgroundColor;
    if (bg) this.meta.content = bg;
  }
}
