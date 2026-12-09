import { el, qsa } from "../../utils/dom.js";
import { reveal, dismiss, veil } from "../motion.js";

/**
 * Base des modales : ouverture/fermeture du fond, et leur MOUVEMENT, en 2D.
 * Ouverte d'un clic, la carte se dévoile en cercle depuis le point cliqué
 * (`reveal`) ; au clavier, elle monte de 6 px. Elle part en 120 ms.
 * Toute fermeture passe par `close()` — Échap compris (cf. `App`) — pour
 * qu'aucune ne disparaisse d'un coup.
 */
export class Modal {
  constructor(backdropId) {
    this.backdrop = el(backdropId);
    this.card = this.backdrop.querySelector(".modal");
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
    this.backdrop.classList.add("open");
    veil(this.backdrop, true);
    reveal(this.card);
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
    Promise.all([dismiss(this.card), veil(this.backdrop, false)]).then(done);
  }
}
