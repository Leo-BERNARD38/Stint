import { el, createEl, escapeHtml } from "../../utils/dom.js";
import { TASK_TYPES } from "../../core/constants.js";
import { icon } from "../icons.js";
import { taskActions, taskBadgesHtml } from "../components/TaskActions.js";
import { memoBadge } from "../components/MemoList.js";
import { matchesQuery, queryTerms } from "../../utils/search.js";
import {
  sameDay, addDays, mondayOf, startOfDay, fmtClock, fmtDateInput, pad2, cap,
} from "../../utils/datetime.js";

// Formateurs créés une fois : `toLocaleDateString` en recrée un à chaque
// appel, et l'onglet en appelle un par groupe et par segment.
const SHORT_DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const DAY_LABEL = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const DAY_LABEL_Y = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const MONTH_LABEL = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });
const WEEK_LABEL = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });

/**
 * Onglet Tâches : recherche/filtres + liste des tâches **regroupées** par jour,
 * semaine ou mois (selon la date d'ouverture). Chaque en-tête de groupe affiche
 * le total du groupe et un bouton « Récap Jira » (une ligne « tâche → durée »
 * par tâche, prêt à coller). Les temps sont en brut/net selon les segments.
 */
export class AllTasksView {
  constructor(app) {
    this.app = app;
    this.root = el("allTasks");
    this.anchor = this.root;
    this.expanded = new Set();
    this.metaById = new Map(); // dernier rendu : de quoi construire une liste dépliée à la demande
    this.lastKey = null;       // clé du dernier rendu (cf. `render`)
    this.filter = { q: [], types: new Set(TASK_TYPES), state: "all", group: "day" };
  }

  bind() {
    this.root.addEventListener("click", (e) => {
      // Les boutons de copie (en-tête de tâche, en-tête de groupe) agissent sans
      // déclencher le plier/déplier.
      if (e.target.closest(".at-actions, .at-date-copy")) return;
      const head = e.target.closest("[data-task-toggle]");
      // Clic sur la couleur = éditer la tâche (pas plier/déplier).
      if (head && e.target.closest(".swatch")) { this.app.openEditTask(head.dataset.taskToggle); return; }
      if (head) { this.#toggle(head.dataset.taskToggle); return; }
      const seg = e.target.closest("[data-seg-day]");
      if (seg) this.app.goToDaySegments(seg.dataset.segDay);
    });
    this.root.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target.closest(".at-actions, .at-date-copy")) return;
      const head = e.target.closest("[data-task-toggle]");
      if (head) { e.preventDefault(); this.#toggle(head.dataset.taskToggle); }
    });

    // --- contrôles (câblés une seule fois ; ne touchent qu'à `filter` puis re-rendu) ---
    el("atSearch").addEventListener("input", (e) => { this.filter.q = queryTerms(e.target.value); this.render(); });
    el("atTypes").addEventListener("click", (e) => {
      const b = e.target.closest("[data-type]");
      if (!b) return;
      const t = b.dataset.type;
      this.filter.types.has(t) ? this.filter.types.delete(t) : this.filter.types.add(t);
      b.setAttribute("aria-pressed", String(b.classList.toggle("active")));
      this.render();
    });
    el("atState").addEventListener("change", (e) => { this.filter.state = e.target.value; this.render(); });
    const groupGroup = el("atGroup");
    groupGroup.addEventListener("click", (e) => {
      const b = e.target.closest("[data-group]");
      if (!b) return;
      this.filter.group = b.dataset.group;
      [...groupGroup.children].forEach((c) => c.classList.toggle("active", c === b));
      this.render();
    });
  }

  /**
   * Plie/déplie une tâche en agissant sur le DOM vivant (pas de re-render
   * complet) pour que la transition CSS hauteur + chevron puisse jouer.
   */
  #toggle(id) {
    const willOpen = !this.expanded.has(id);
    willOpen ? this.expanded.add(id) : this.expanded.delete(id);
    const head = this.root.querySelector(`[data-task-toggle="${CSS.escape(id)}"]`);
    const card = head?.closest(".at-task");
    if (!card) { this.lastKey = null; this.render(); return; }
    // La liste des segments n'est construite qu'au premier dépli.
    if (willOpen) this.#fillSegs(card, this.metaById.get(id));
    card.classList.toggle("open", willOpen);
    head.setAttribute("aria-expanded", String(willOpen));
  }

  /**
   * Reconstruit la liste — seulement si quelque chose a changé. `App.render`
   * passe ici à chaque clic et toutes les 15 s ; avec des centaines de tâches
   * et des milliers de segments, reconstruire à chaque fois coûtait près d'une
   * seconde. La clé : les données (`store.rev`), les filtres, la date (« Hier »
   * change à minuit) et, si un chrono tourne, la minute (son total avance).
   */
  render() {
    const { store, calc } = this.app;
    const f = this.filter;
    const running = !!store.activeSegment();
    const key = [store.rev, f.q.join(" "), [...f.types].sort().join(), f.state, f.group,
      fmtDateInput(new Date()), running ? Math.floor(Date.now() / 60000) : ""].join("|");
    if (key === this.lastKey) return;
    this.lastKey = key;

    const matches = (t) => {
      if (!f.types.has(t.type)) return false;
      if (f.state === "open" && (t.done || t.archived)) return false;
      if (f.state === "done" && !t.done) return false;
      if (f.state === "archived" && !t.archived) return false;
      if (!matchesQuery(t.displayName, f.q)) return false;
      return true;
    };

    // UN passage sur les segments, indexés par tâche (avant : un filtrage de
    // tous les segments PAR tâche, puis un second pour le total).
    const byTask = new Map();
    for (const s of store.segments) {
      if (!s.taskId) continue;
      let m = byTask.get(s.taskId);
      if (!m) byTask.set(s.taskId, m = { segs: [], total: 0, openedAt: Infinity });
      m.segs.push(s);
      m.total += calc.segmentMs(s);
      m.openedAt = Math.min(m.openedAt, s.startMs());
    }
    const metas = store.tasks.filter(matches).map((task) => {
      const m = byTask.get(task.id);
      return { task, segs: m?.segs ?? [], openedAt: m ? m.openedAt : null, total: m?.total ?? 0 };
    });
    this.metaById = new Map(metas.map((m) => [m.task.id, m]));

    this.#renderList(metas);
  }

  /** Clé/étiquette/ordre du groupe d'une tâche selon la granularité choisie. */
  #groupOf(openedAt) {
    if (openedAt == null) return { key: "—", label: "Sans segment", order: -Infinity };
    const d = new Date(openedAt);
    if (this.filter.group === "month") {
      return {
        key: d.getFullYear() + "-" + pad2(d.getMonth() + 1),
        label: cap(MONTH_LABEL.format(d)),
        order: new Date(d.getFullYear(), d.getMonth(), 1).getTime(),
      };
    }
    if (this.filter.group === "week") {
      const monday = mondayOf(d);
      return {
        key: fmtDateInput(monday),
        label: "Semaine du " + WEEK_LABEL.format(monday),
        order: monday.getTime(),
      };
    }
    return { key: fmtDateInput(d), label: this.#dayLabel(d), order: startOfDay(d).getTime() };
  }

  #renderList(metas) {
    this.root.innerHTML = "";
    if (metas.length === 0) {
      this.root.innerHTML = '<div class="empty">Aucune tâche ne correspond.</div>';
      return;
    }

    // Regroupe puis ordonne les groupes (plus récents en haut).
    const groups = new Map();
    for (const m of metas) {
      const g = this.#groupOf(m.openedAt);
      if (!groups.has(g.key)) groups.set(g.key, { g, items: [] });
      groups.get(g.key).items.push(m);
    }
    const ordered = [...groups.values()].sort((a, b) => b.g.order - a.g.order);

    for (const grp of ordered) {
      grp.items.sort((a, b) => (b.openedAt ?? -Infinity) - (a.openedAt ?? -Infinity));
      // Un groupe = une carte pointillée (en-tête + ses tâches) pour bien séparer
      // visuellement les périodes et garder une unité avec les autres pages.
      const card = createEl("div", { className: "at-group dot-card" });
      card.appendChild(this.#groupHeader(grp));
      for (const m of grp.items) card.appendChild(this.#taskCard(m));
      this.root.appendChild(card);
    }
  }

  #groupHeader({ g, items }) {
    const fmt = this.app.formatter;
    const lines = items.filter((m) => m.total > 0)
      .sort((a, b) => b.total - a.total)
      .map((m) => `${m.task.displayName}\t${fmt.jira(m.total / 60000)}`)
      .join("\n");

    const head = createEl("div", { className: "at-date" });
    head.appendChild(createEl("span", { className: "at-date-label", text: g.label }));
    const copyBtn = createEl("button", {
      className: "mini-btn at-date-copy",
      html: icon("copy", { size: 13 }) + " Jira",
      attrs: { title: "Copier le récap Jira de ce groupe (tâche → durée)" },
      on: { click: (e) => this.app.copy(lines, e.currentTarget) },
    });
    copyBtn.disabled = !lines;
    head.appendChild(copyBtn);
    return head;
  }

  #taskCard({ task, segs, total }) {
    const fmt = this.app.formatter;
    const open = this.expanded.has(task.id);
    const card = createEl("div", { className: "at-task" + (open ? " open" : "") });

    const head = createEl("div", {
      className: "at-head",
      attrs: { "data-task-toggle": task.id, role: "button", tabindex: "0", "aria-expanded": String(open) },
      html:
        `<span class="at-chev">${icon("chevron-right", { size: 16 })}</span>` +
        `<span class="swatch" style="background:${task.color}" title="Éditer la tâche"></span>` +
        `<div class="at-main"><div class="at-name">${escapeHtml(task.displayName)}` + taskBadgesHtml(task) +
        `</div><div class="at-sub">${segs.length} segment${segs.length > 1 ? "s" : ""}</div></div>` +
        `<span class="at-total">${fmt.clock(total / 60000)}</span>`,
    });

    // Les actions communes (`TaskActions`), sur le temps total (brut/net déjà
    // pris en compte dans `total`).
    const actions = taskActions(this.app, task, total / 60000, { className: "at-actions" });
    const badge = memoBadge(this.app, task.id);
    if (badge) head.querySelector(".at-name")?.appendChild(badge);
    head.appendChild(actions);
    card.appendChild(head);

    // Le conteneur est toujours dans le DOM (replié en hauteur 0 via CSS) : c'est
    // ce qui permet d'animer l'ouverture. Ses LIGNES, elles, ne sont construites
    // qu'au dépli (`#fillSegs`) : des milliers de lignes repliées, reconstruites
    // à chaque rendu, faisaient l'essentiel de la lenteur de l'onglet.
    const wrap = createEl("div", { className: "at-segs-wrap" });
    wrap.appendChild(createEl("div", { className: "at-segs" }));
    card.appendChild(wrap);
    if (open) this.#fillSegs(card, { segs });
    return card;
  }

  /** Remplit la liste des segments d'une carte, la première fois qu'elle s'ouvre. */
  #fillSegs(card, meta) {
    const list = card.querySelector(".at-segs");
    if (!list || list.dataset.filled) return;
    list.dataset.filled = "1";
    const segs = [...(meta?.segs ?? [])].sort((a, b) => b.startMs() - a.startMs());
    if (segs.length === 0) {
      list.appendChild(createEl("div", { className: "at-empty", text: "Aucun segment." }));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const s of segs) frag.appendChild(this.#segLine(s));
    list.appendChild(frag);
  }

  #segLine(seg) {
    const fmt = this.app.formatter;
    const start = new Date(seg.start);
    const end = seg.end ? new Date(seg.end) : null;
    const dur = this.app.calc.segmentMs(seg) / 60000;
    const oneDay = end && fmtDateInput(end) === fmtDateInput(start);
    const range = !end
      ? `${fmtClock(start)} · en cours`
      : oneDay
        ? `${fmtClock(start)}–${fmtClock(end)}`
        : `${this.#shortDate(start)} ${fmtClock(start)} → ${this.#shortDate(end)} ${fmtClock(end)}`;

    return createEl("div", {
      className: "at-seg",
      attrs: { "data-seg-day": fmtDateInput(start), title: "Ouvrir ce jour dans Segments" },
      html:
        `<span class="at-seg-date">${this.#shortDate(start)}</span>` +
        `<span class="at-seg-range">${range}</span>` +
        (seg.raw ? `<span class="raw-tag">brut</span>` : "") +
        `<span class="at-seg-dur">${fmt.clock(dur)}</span>`,
    });
  }

  #dayLabel(d) {
    const today = new Date();
    if (sameDay(d, today)) return "Aujourd'hui";
    if (sameDay(d, addDays(today, -1))) return "Hier";
    // L'année n'est dite que si elle n'est pas la courante.
    return cap((d.getFullYear() !== today.getFullYear() ? DAY_LABEL_Y : DAY_LABEL).format(d));
  }

  #shortDate(d) {
    return SHORT_DATE.format(d); // un formateur partagé : `toLocaleDateString` en recrée un à chaque appel
  }
}
