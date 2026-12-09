import { el, qsa } from "../../utils/dom.js";
import { emerge, recede, fade, originPoint } from "../motion.js";

/**
 * Base des modales : ouverture/fermeture du fond, et leur MOUVEMENT. Une modale
 * naît du point où on l'a demandée (le bouton cliqué, sinon l'élément
 * focalisé) sur le ressort de l'app, et y retourne en se fermant, plus vite.
 * Toute fermeture passe par `close()` — Échap compris (cf. `App`) — pour
 * qu'aucune ne disparaisse d'un coup.
 */
export class Modal {
  constructor(backdropId) {
    this.backdrop = el(backdropId);
    this.card = this.backdrop.querySelector(".modal");
    this.origin = null;
    this.closing = null;
  }

  /** Câble la fermeture sur [data-close] et le clic hors carte. */
  bindDismiss() {
    qsa("[data-close]", this.backdrop).forEach((b) =>
      b.addEventListener("click", () => this.close()));
    this.backdrop.addEventListener("click", (e) => {
      if (e.target === this.backdrop) this.close();
    });
  }

  /** La modale est-elle ouverte (et pas déjà en train de se refermer) ? */
  get isOpen() { return this.backdrop.classList.contains("open") && !this.closing; }

  open() {
    this.closing = null;
    this.backdrop.getAnimations?.().forEach((a) => a.cancel());
    this.card.getAnimations?.().forEach((a) => a.cancel());
    this.origin = originPoint();
    this.backdrop.classList.add("open");
    fade(this.backdrop, true);
    emerge(this.card, this.origin);
  }

  close() {
    if (!this.backdrop.classList.contains("open") || this.closing) return;
    const done = () => {
      if (this.closing !== done) return;   // rouverte entre-temps
      this.closing = null;
      this.backdrop.classList.remove("open");
      this.backdrop.getAnimations?.().forEach((a) => a.cancel());
      this.card.getAnimations?.().forEach((a) => a.cancel());
    };
    this.closing = done;
    Promise.all([recede(this.card, this.origin), fade(this.backdrop, false)]).then(done);
  }
}
