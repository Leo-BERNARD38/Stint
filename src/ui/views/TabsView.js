import { EASE, reduced } from "../motion.js";
import { qsa, el } from "../../utils/dom.js";

/**
 * Onglets de l'écran application. État d'UI pur — plus le trait d'accent qui
 * GLISSE d'un onglet à l'autre : il dit d'où l'on vient et où l'on va, là où
 * deux soulignements qui s'éteignent et s'allument ne disent que « ça a
 * changé ». Un seul trait (`.tabs::after`), positionné par deux variables.
 */
export class TabsView {
  constructor(app) {
    this.app = app;
    this.bar = document.querySelector(".tabs");
    this.tabs = qsa(".tab");
    this.panels = qsa(".tab-panel");
    this.active = "journee";
  }

  bind() {
    this.tabs.forEach((tab) =>
      tab.addEventListener("click", () => this.select(tab.dataset.tab)));
    // La largeur d'un onglet bouge avec la police (chargement), la fenêtre et
    // l'écran (masqué en Réglages) : on repositionne le trait à chaque fois.
    new ResizeObserver(() => this.#placeIndicator()).observe(this.bar);
    this.#placeIndicator();
  }

  /** Pose le trait sous l'onglet actif. Le premier placement ne s'anime pas (`ind-ready` vient après). */
  #placeIndicator() {
    const tab = this.tabs.find((t) => t.dataset.tab === this.active);
    if (!tab || !tab.offsetWidth) return; // écran masqué : on attendra le retour
    this.bar.style.setProperty("--ind-x", tab.offsetLeft + "px");
    this.bar.style.setProperty("--ind-w", String(tab.offsetWidth)); // sans unité : un facteur de scaleX
    if (!this.bar.classList.contains("has-ind")) {
      this.bar.classList.add("has-ind");
      requestAnimationFrame(() => requestAnimationFrame(() => this.bar.classList.add("ind-ready")));
    }
  }

  /**
   * Change d'onglet : le trait d'accent glisse, et le contenu du nouveau
   * panneau monte de 6 px en reprenant son encre (.4 → 1, 220 ms). Jamais
   * depuis 0, et un seul mouvement : l'ancienne View Transition plus un fondu
   * depuis le vide faisaient clignoter la page ; rien du tout, c'était sec.
   * La timeline, commune à Journée et Segments, ne bouge pas.
   */
  select(name) {
    const changed = name !== this.active && this.app.started;
    this.active = name;
    this.app.closeFill?.(); // ferme un éventuel popover de trou en quittant l'onglet
    this.tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    this.#placeIndicator();
    this.panels.forEach((p) => { p.hidden = p.dataset.panel !== name; });
    // « Tâches » et « Stats » sont des vues tout-temps, « Saisie » a sa semaine :
    // pas de sélecteur de jour.
    el("dayHead").hidden = name === "taches" || name === "stats" || name === "saisie";
    this.app.render(); // rend les vues du panneau qui vient d'être révélé
    if (changed && !reduced()) {
      const panel = this.panels.find((p) => !p.hidden);
      for (const node of panel?.children ?? []) {
        if (node.classList.contains("timeline-wrap")) continue;
        node.animate([{ opacity: 0.4, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }],
          { duration: 220, easing: EASE.out });
      }
    }
  }

  render() { /* déclaratif : rien à re-rendre sur changement de données */ }
}
