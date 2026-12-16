import { atTime, fmtDateInput, fmtClock } from "../utils/datetime.js";

/**
 * Rappels de la journée : pause déjeuner, fin de journée, et les pauses qu'on
 * pose soi-même (« 10:00 pause café », « 14:00 réunion » le 8 septembre).
 *
 * Deux principes, et le second est le plus important :
 *
 *  1. **Midi et la fin de journée ne se saisissent pas, ils se déduisent.**
 *     L'application connaît déjà les horaires résolus du jour
 *     (`Settings.blocksFor`, précédence date > jour de semaine > base) : la
 *     pause déjeuner EST le trou entre deux créneaux, la fin de journée EST la
 *     fin du dernier. Les redemander, c'est se garantir qu'un jour ils diront
 *     autre chose que le planning — et c'est le planning qui a raison.
 *  2. **Un rappel est un repère, pas une coupure.** Rien n'est retranché du
 *     temps ouvré : `workRangesForDay`, `gapsForDay` et les durées ne bougent
 *     pas. Retrancher une pause café la transformerait mécaniquement en « temps
 *     non tracé » à combler dans la timeline, ce qui n'a aucun sens.
 *
 * Comme `EyeBreak`, le module tient **sa propre boucle** d'une seconde et
 * compare à l'**horloge murale**. Il ne peut pas se brancher sur le `Timer` de
 * l'app : `App.#onTick()` sort immédiatement si l'onglet est caché **ou si
 * aucun chrono ne tourne** — or « fin de journée » doit précisément tomber
 * quand plus rien ne tourne.
 *
 * Rien n'est persisté : les échéances déjà tirées vivent en mémoire, le temps
 * d'une journée. Un rechargement peut donc re-sonner un rappel de la minute
 * précédente — c'est le bon compromis face à l'alternative, qui serait
 * d'écrire dans le stockage à chaque rappel.
 */
export class Reminders {
  static TAG = "stint-reminder";
  /** Au-delà, l'échéance est périmée : machine en veille, onglet gelé, page
   *  rouverte le soir. On solde sans notifier plutôt que de tirer une rafale de
   *  rappels que personne n'a manqués — ils n'ont jamais été attendus. */
  static GRACE_MS = 300_000;
  /** Clé `sessionStorage` des rappels de mémo déjà sonnés (cf. `#sessionSeen`). */
  static MEMO_SEEN = "stint-memo-seen";

  constructor(app) {
    this.app = app;
    this.handle = null;
    this.fired = new Set();  // clés déjà déclenchées (cf. #keyOf)
    this.day = "";           // jour couvert par `fired`
  }

  /**
   * La clé d'une échéance inclut son HEURE, pas seulement son identifiant.
   *
   * Sans l'heure, déplacer une échéance en cours de journée la condamnait : le
   * rappel de 10:00 avancé à 16:00 ne sonnait plus, sa clé étant déjà tirée. Et
   * le cas n'a rien de théorique — c'est ce qui arrive dès qu'on corrige un
   * rappel, ou qu'on saisit à 11 h une exception d'horaire qui déplace midi.
   */
  #keyOf(dayKey, occ) {
    return dayKey + "|" + occ.id + "|" + occ.at;
  }

  /** Démarre la boucle (une seule fois, au démarrage de l'app). */
  start() {
    if (this.handle) return;
    // On adopte les échéances déjà passées du jour SANS les tirer : ouvrir Stint
    // à 15 h ne doit pas déclencher la pause de 10 h.
    this.#reset(fmtDateInput(new Date()), Date.now());
    this.handle = setInterval(() => this.tick(), 1000);
  }

  /**
   * Occurrences d'une date, triées. **Pure** : aucun effet, aucun DOM — c'est
   * elle que lisent la timeline, les réglages et la boucle.
   * Renvoie `[{ id, kind, label, at }]`, `at` en millisecondes.
   */
  occurrencesFor(date) {
    const s = this.app.store.settings;
    const ranges = this.app.calc.workRangesForDay(date);
    const key = fmtDateInput(date);
    const out = [];

    // La pause déjeuner est le PREMIER trou entre deux créneaux — pas
    // `settings.lunchStart`, qui n'existe que pour fabriquer les créneaux de
    // base et qui est ignoré dès qu'une exception s'applique.
    if (s.reminders.lunch && ranges.length > 1) {
      out.push({ id: "lunch", kind: "lunch", label: "Pause déjeuner", at: ranges[0][1] });
    }
    if (s.reminders.dayEnd && ranges.length) {
      out.push({ id: "dayEnd", kind: "dayEnd", label: "Fin de journée", at: ranges[ranges.length - 1][1] });
    }
    for (const b of s.reminders.breaks) {
      // Datée : ce jour-là seulement. Sinon : les jours travaillés, tels que
      // les horaires les définissent (exceptions comprises).
      if (b.date ? b.date !== key : ranges.length === 0) continue;
      out.push({ id: b.id, kind: "break", label: b.label, at: atTime(date, b.time).getTime() });
    }
    // Mémos datés ce jour-là et pas encore faits : à leur heure, ou — jour
    // seul — à l'arrivée, déduite comme midi (un jour non travaillé retombe
    // sur l'arrivée de base : le mémo a été daté exprès).
    for (const m of this.app.store.memos ?? []) {
      if (m.done || m.due !== key) continue;
      const time = m.at ?? (ranges.length ? null : s.arrival);
      const at = time ? atTime(date, time).getTime() : ranges[0][0];
      out.push({ id: m.id, kind: "memo", label: m.text, at, timed: !!m.at });
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /** Un pas de la boucle : notifie les échéances du jour qui viennent d'échoir. */
  tick() {
    const now = Date.now();
    const today = new Date(now);
    const key = fmtDateInput(today);
    // Passage de minuit : on repart d'une ardoise propre, et l'on adopte tout ce
    // qui serait déjà passé (rien, à minuit — mais la règle vaut aussi au
    // premier tour, cf. `start()`).
    if (key !== this.day) this.#reset(key, now);

    for (const occ of this.occurrencesFor(today)) {
      const k = this.#keyOf(key, occ);
      if (this.fired.has(k)) continue;
      if (now < occ.at) continue;
      this.fired.add(k);
      if (occ.kind === "memo") {
        // Un mémo n'est jamais périmé le jour même : on ouvre Stint APRÈS être
        // arrivé, et c'est justement le rappel « à l'arrivée » qu'on raterait.
        // Il sonne donc une fois par session (un rechargement ne le rejoue pas).
        // Le panneau et l'en-tête passent l'échéance en retard : on re-rend.
        this.app.render?.();
        if (this.#sessionSeen(k)) continue;
        this.notify(occ);
        continue;
      }
      if (now - occ.at > Reminders.GRACE_MS) continue;   // périmée : soldée, pas sonnée
      this.notify(occ);
    }
  }

  /**
   * Vrai si ce rappel de mémo a déjà sonné dans cet onglet ; le note sinon.
   * `sessionStorage` survit au rechargement (nouvelle version de l'app) mais
   * pas à la fenêtre : rien de persistant, comme le reste des rappels.
   */
  #sessionSeen(k) {
    try {
      const seen = JSON.parse(sessionStorage.getItem(Reminders.MEMO_SEEN) || "[]");
      if (seen.includes(k)) return true;
      seen.push(k);
      sessionStorage.setItem(Reminders.MEMO_SEEN, JSON.stringify(seen.slice(-200)));
    } catch { /* stockage indisponible : on sonne */ }
    return false;
  }

  /** Marque comme déjà tirées toutes les échéances antérieures à `now`. */
  #reset(key, now) {
    this.day = key;
    this.fired = new Set();
    for (const occ of this.occurrencesFor(new Date(now))) {
      // Les mémos ne sont pas adoptés : un rappel manqué sonne au premier tour.
      if (occ.at <= now && occ.kind !== "memo") this.fired.add(this.#keyOf(key, occ));
    }
  }

  /** Notification système si possible, toast sinon (cf. `Notifier`). */
  notify(occ) {
    if (occ.kind === "memo") {
      // Un tag PAR mémo : trois mémos du matin s'empilent au lieu de s'effacer.
      return this.app.notifier.send(occ.label, occ.timed ? "Mémo · " + fmtClock(new Date(occ.at)) : "Mémo pour aujourd'hui",
        Reminders.TAG + "-memo-" + occ.id);
    }
    return this.app.notifier.send(occ.label, "Il est " + fmtClock(new Date(occ.at)) + ".", Reminders.TAG);
  }

  /**
   * Bouton « Tester » des réglages : on montre un rappel RÉEL du jour quand il y
   * en a un. Un essai qui annonce « Pause café » à quelqu'un qui n'en a pas
   * n'éprouve rien — il fait douter de ce qu'on vient de régler.
   */
  test() {
    const occ = this.occurrencesFor(new Date()).find((o) => o.kind !== "memo");
    const label = occ ? occ.label : "Rappel Stint";
    return this.app.notifier.send(label, "Il est " + fmtClock(new Date()) + ".", Reminders.TAG);
  }
}
