import { el } from "../../utils/dom.js";

/**
 * Total du jour RÉEL dans l'en-tête — toujours visible, quel que soit l'onglet
 * et indépendant de `app.viewDay`. Un libellé, un nombre ; les deux unités de
 * report (décimal et Jira) vivent dans l'infobulle.
 */
export class DayTotalView {
  #built = false;

  constructor(app) {
    this.app = app;
    this.root = el("dayTotalCard");
  }

  #build() {
    this.root.innerHTML = '<span class="k">Aujourd\'hui</span><span class="v">0:00</span>';
    this.valueEl = this.root.querySelector(".v");
    this.#built = true;
  }

  render() {
    if (!this.#built) this.#build();
    this.#updateValues();
  }

  #updateValues() {
    const { total } = this.app.calc.totalsForDay(new Date());
    const min = total / 60000;
    const fmt = this.app.formatter;
    this.valueEl.textContent = fmt.clock(min);
    this.root.title = `Total d'aujourd'hui · ${fmt.decimal(min)} déc · ${fmt.jira(min)}`;
  }

  /** Total live au tick (1 s). */
  tickValue() {
    if (this.#built) this.#updateValues();
  }
}
