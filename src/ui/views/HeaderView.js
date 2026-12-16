import { el } from "../../utils/dom.js";
import { DAY_MS } from "../../core/constants.js";

/** En-tête : wordmark éditable (= nom de l'app) + pastille de statut. */
export class HeaderView {
  constructor(app) {
    this.app = app;
    this.wordmark = el("wordmark");
    this.pill = el("backupPill");
    this.pillText = el("backupText");
    this.memoBtn = el("memoBtn");
    this.memoCount = el("memoCount");
  }

  bind() {
    this.wordmark.addEventListener("input", (e) => {
      const name = e.target.value.trim();
      this.app.store.setAppName(name);
      this.app.hero.updateTitle();
    });
    this.wordmark.addEventListener("blur", () => {
      if (!this.wordmark.value.trim()) this.app.store.setAppName("Stint");
      this.app.render();
    });
    this.pill.addEventListener("click", () => this.app.exportJSON());
    this.memoBtn.addEventListener("click", () => this.app.toggleMemos());
  }

  render() {
    const { settings, segments, meta } = this.app.store;
    const name = settings.appName || "Stint";
    // Le titre du document est tenu par HeroView (il porte le chrono qui tourne).
    if (document.activeElement !== this.wordmark) this.wordmark.value = name;

    // Mémos ouverts : un compteur d'accent (N3, « ça se clique »). Il ne passe
    // au minium (N1) que si un mémo daté est EN RETARD — le seul cas où un mémo
    // exige le regard maintenant. Bouton marqué actif panneau ouvert.
    const open = this.app.store.openMemos().length;
    const late = this.app.store.lateMemoCount();
    this.memoCount.hidden = open === 0;
    this.memoCount.textContent = String(open);
    this.memoCount.classList.toggle("late", late > 0);
    this.memoBtn.title = late ? `Mémos (M) — ${late} en retard` : "Mémos (M)";
    this.memoBtn.classList.toggle("active", !!this.app.memoPanel?.isOpen);

    this.pill.classList.remove("warn", "crit");
    // La pastille n'est plus qu'une icône : son message passe dans l'infobulle.
    const say = (t) => { this.pillText.textContent = t; this.pill.title = t + " — cliquer pour exporter"; };

    // Rappel de sauvegarde.
    const last = meta.lastExport ? new Date(meta.lastExport) : null;
    if (!last) {
      say(segments.length ? "Jamais exporté — pensez à sauvegarder" : "Aucune donnée");
      if (segments.length) this.pill.classList.add("warn");
      return;
    }
    const days = Math.floor((Date.now() - last.getTime()) / DAY_MS);
    say(days === 0 ? "Sauvegardé aujourd'hui"
      : days === 1 ? "Sauvegardé hier"
      : "Dernière sauvegarde il y a " + days + " j");
    if (days >= 7) this.pill.classList.add("crit");
    else if (days >= 3) this.pill.classList.add("warn");
  }
}
