import { el, createEl, escapeHtml } from "../../utils/dom.js";
import { TASK_TYPES } from "../../core/constants.js";
import { fmtClock } from "../../utils/datetime.js";
import { icon } from "../icons.js";

/**
 * Aside « Totaux » de l'onglet Journée, lu de haut en bas comme une réponse :
 *   1. combien — le total du jour, en grand, « sur » l'horaire planifié ;
 *   2. est-ce assez — la part de la journée couverte, en phrase puis en barre ;
 *   3. de quoi — la légende de la barre (un type par ligne, puis le hors tâche) ;
 *   4. ce qui manque — les trous, chacun avec « Combler ».
 * La barre de couverture EST la composition du jour : une part par type, plus
 * le hors tâche, sur la piste de l'horaire. Avant, deux barres (composition en
 * tête, couverture en pied) disaient la même journée à deux échelles, et le
 * pourcentage — la réponse à « où j'en suis » — tombait en bas du rail.
 */
export class TotalsView {
  constructor(app) {
    this.app = app;
    this.root = el("totalsGrid");
    this.anchor = this.root;
  }

  render(viewDay) {
    const fmt = this.app.formatter;
    const calc = this.app.calc;
    // Suit l'interrupteur « Arrondi » des Tâches du jour : les totaux affichés
    // restent la somme exacte des lignes lues juste à côté.
    const s = this.app.store.settings;
    const { total, byType, rounded, off } = calc.totalsForDay(viewDay, !!s.roundedDay);
    const plannedMs = calc.plannedMsForDay(viewDay);
    this.root.innerHTML = "";
    this.root.classList.toggle("is-rounded", !!rounded);

    // 1-2. Le chiffre, et sa mesure.
    const covered = total + off.total;
    const pct = plannedMs > 0 ? Math.round((covered / plannedMs) * 100) : null;
    this.root.appendChild(createEl("div", {
      className: "tot-head",
      html:
        `<span class="tot-big tamt">${fmt.clock(total / 60000)}</span>` +
        (plannedMs > 0 ? `<span class="tot-of">sur ${fmt.clock(plannedMs / 60000)}</span>` : ""),
    }));
    this.root.appendChild(createEl("div", {
      className: "tot-pct",
      html: pct == null
        ? "Jour non planifié"
        : `<b>${pct}&nbsp;%</b> de la journée ${off.total > 0 ? "tracée ou justifiée" : "tracée"}`,
    }));
    this.#renderBar(byType, off.total, plannedMs, pct);

    // 3. La légende : une ligne par type présent, puis le hors tâche.
    const legend = createEl("div", { className: "tot-legend" });
    for (const type of TASK_TYPES.filter((t) => byType[t] > 0)) {
      legend.appendChild(createEl("div", {
        className: "total-line",
        html:
          `<span class="tdot ${type}"></span>` +
          `<span class="tname">${escapeHtml(type)}</span>` +
          `<span class="tamt">${fmt.clock(byType[type] / 60000)}</span>`,
      }));
    }
    if (off.total > 0) legend.appendChild(this.#offLine(fmt, off));
    if (legend.childElementCount) this.root.appendChild(legend);

    // 4. Ce qui manque.
    this.#renderUntracked(viewDay, fmt, plannedMs);
  }

  /**
   * La barre : une part par type (dans l'ordre stable de TASK_TYPES) puis le
   * hors tâche, sur la piste de l'horaire planifié. Au-delà de 100 %, elle se
   * normalise sur ce qui est couvert (elle ne peut pas déborder de sa piste) —
   * le pourcentage, lui, dit la vérité. Un jour non planifié n'a pas de piste :
   * la barre devient la seule composition du pointé.
   */
  #renderBar(byType, offMs, plannedMs, pct) {
    const covered = TASK_TYPES.reduce((a, t) => a + (byType[t] || 0), 0) + offMs;
    if (plannedMs <= 0 && covered <= 0) return;
    const base = Math.max(plannedMs, covered);
    const parts = TASK_TYPES.filter((t) => byType[t] > 0)
      .map((t) => `<i class="${t}" style="width:${(byType[t] / base) * 100}%"></i>`);
    if (offMs > 0) parts.push(`<i class="off" style="width:${(offMs / base) * 100}%"></i>`);
    this.root.appendChild(createEl("div", {
      className: "cov-track tot-bar",
      attrs: pct == null ? { "aria-hidden": "true" }
        : { role: "img", "aria-label": `${pct} % de la journée planifiée est tracée ou justifiée` },
      html: parts.join(""),
    }));
  }

  /**
   * Hors tâche : les vides JUSTIFIÉS du jour (pause, réunion…). Une ligne de
   * légende comme les types — c'est une part de la barre —, ses motifs en
   * dessous, en petit : on les lit si on les cherche.
   */
  #offLine(fmt, off) {
    const rows = [...off.byReason.values()].sort((a, b) => b.ms - a.ms);
    const line = createEl("div", {
      className: "total-line off",
      html:
        `<span class="tdot off"></span>` +
        `<span class="tname">Hors tâche</span>` +
        `<span class="tamt">${fmt.clock(off.total / 60000)}</span>`,
    });
    line.appendChild(createEl("div", {
      className: "tot-reasons",
      html: rows.map(({ label, ms }) =>
        `<span>${escapeHtml(label)} <b>${fmt.clock(ms / 60000)}</b></span>`).join(""),
    }));
    return line;
  }

  /** Temps non tracé : les trous restants, chacun avec « Combler » — ou l'état zéro. */
  #renderUntracked(viewDay, fmt, plannedMs) {
    const gaps = this.app.calc.gapsForDay(viewDay);
    if (!gaps.length) {
      // « Rien ne manque » n'a de sens que pour une journée travaillée et entamée.
      if (plannedMs > 0 && viewDay.getTime() <= Date.now()) {
        this.root.appendChild(createEl("div", {
          className: "untracked-zero",
          html: icon("check", { size: 15 }) + "<span>Journée entièrement tracée</span>",
        }));
      }
      return;
    }
    const totalMs = gaps.reduce((a, [s, e]) => a + (e - s), 0);
    const block = createEl("div", { className: "untracked" });
    block.appendChild(createEl("div", {
      className: "untracked-head",
      html:
        `<span class="ut-dot"></span>` +
        `<span class="k">Non tracé</span>` +
        `<span class="untracked-total">${fmt.clock(totalMs / 60000)}</span>`,
    }));
    const list = createEl("div", { className: "untracked-list" });
    for (const [gs, ge] of gaps) {
      const row = createEl("div", {
        className: "untracked-row",
        html:
          `<span class="ut-range">${fmtClock(new Date(gs))} – ${fmtClock(new Date(ge))}</span>` +
          `<span class="ut-dur">${fmt.clock((ge - gs) / 60000)}</span>`,
      });
      row.appendChild(createEl("button", {
        className: "mini-btn ut-fill", text: "Combler",
        attrs: { title: `Combler ${fmtClock(new Date(gs))} – ${fmtClock(new Date(ge))} : une tâche ou un motif` },
        on: { click: () => this.app.openFillForGap(gs, ge) },
      }));
      list.appendChild(row);
    }
    block.appendChild(list);
    this.root.appendChild(block);
  }
}
