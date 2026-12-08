import { el, createEl, escapeHtml } from "../../utils/dom.js";
import { sameDay, fmtDateInput } from "../../utils/datetime.js";
import { taskActions, taskBadgesHtml } from "../components/TaskActions.js";
import { memoBadge } from "../components/MemoList.js";

/**
 * Liste des tâches du jour : durée, copie, et actions selon le cycle de vie.
 * Porte aussi l'interrupteur « Arrondi » : bascule l'affichage de la journée sur
 * les totaux arrondis au bloc du type de chaque tâche (les blocs de la Saisie).
 */
export class TaskListView {
  // Ce que la liste montrait au rendu précédent, pour n'animer QUE ce qui a
  // changé : une ligne qui apparaît (tâche démarrée), une part qui bouge. La
  // liste est reconstruite à chaque rendu — sans mémoire, tout « entrerait »
  // toutes les 15 s, ou rien ne bougerait jamais.
  #prevDay = null;
  #prevShare = new Map();

  constructor(app) {
    this.app = app;
    this.list = el("taskList");
    this.anchor = this.list;
    this.toggle = el("roundedDay");
    this.toggleRow = el("roundedDayRow");
    this.toggleLabel = el("roundedDayLabel");
  }

  bind() {
    this.toggle.addEventListener("change", (e) =>
      this.app.store.updateSettings((s) => { s.roundedDay = e.target.checked; }));
    // Survol croisé : la ligne survolée allume ses segments sur la timeline
    // (même délégation que le tableau de l'onglet Segments).
    this.list.addEventListener("mouseover", (e) => {
      const row = e.target.closest?.(".task-row[data-task]");
      this.app.highlightTask(row ? row.getAttribute("data-task") : null);
    });
    this.list.addEventListener("mouseleave", () => this.app.highlightTask(null));
    // État vide : les raccourcis sont aussi des boutons.
    this.list.addEventListener("click", (e) => {
      const b = e.target.closest?.("[data-empty]");
      if (!b) return;
      const act = b.getAttribute("data-empty");
      if (act === "play") this.app.togglePlayStop();
      else if (act === "new") this.app.openNewTask();
      else if (act === "resume") this.app.openResume();
    });
  }

  render(viewDay) {
    const { store, calc } = this.app;
    this.list.innerHTML = "";
    const rounded = this.#syncToggle();
    this.list.classList.toggle("is-rounded", rounded);

    // Uniquement les tâches réellement tracées ce jour (un jour vide → liste vide).
    const { byTask } = calc.totalsForDay(viewDay, rounded);
    const taskIds = [...byTask.keys()];

    const dayKey = fmtDateInput(viewDay);
    const sameList = dayKey === this.#prevDay;
    const prevShare = sameList ? this.#prevShare : new Map();
    this.#prevDay = dayKey;
    this.#prevShare = new Map();

    if (taskIds.length === 0) {
      this.list.innerHTML = sameDay(viewDay, new Date())
        ? this.#emptyToday()
        : '<div class="empty">Rien de pointé ce jour.</div>';
      return;
    }

    // tri : en cours d'abord, terminées ensuite, puis par temps décroissant
    taskIds.sort((a, b) => {
      const da = store.taskById(a)?.done ? 1 : 0;
      const db = store.taskById(b)?.done ? 1 : 0;
      return da - db || (byTask.get(b) ?? 0) - (byTask.get(a) ?? 0);
    });

    const activeSeg = store.activeSegment();
    const maxMs = Math.max(1, ...[...byTask.values()]);
    let prevDone = false; // pour aérer/séparer le groupe des terminées (en bas)
    const moving = [];    // parts à faire glisser de leur ancienne largeur à la nouvelle
    for (const id of taskIds) {
      const t = store.taskById(id);
      if (!t) continue;
      const ms = byTask.get(id) ?? 0;
      const share = (ms / maxMs) * 100;
      const row = this.#row(t, ms / 60000, activeSeg?.taskId === id, share);
      if (t.done && !prevDone) row.classList.add("done-sep"); // 1ʳᵉ terminée : séparateur
      prevDone = !!t.done;
      this.#prevShare.set(id, share);
      // Une tâche qui n'était pas là au rendu précédent du MÊME jour vient
      // d'être démarrée ou saisie : elle glisse en place. Au changement de jour,
      // rien n'entre — c'est toute la liste qui change, pas une ligne.
      if (sameList && !prevShare.has(id)) row.classList.add("enter");
      else if (prevShare.has(id) && Math.abs(prevShare.get(id) - share) >= 1) {
        const bar = row.querySelector(".task-share span");
        bar.style.width = prevShare.get(id) + "%";
        moving.push([bar, share]);
      }
      this.list.appendChild(row);
    }
    // La part part de son ancienne largeur (posée ci-dessus) et la transition
    // CSS la mène à la nouvelle : une durée qui change se VOIT changer.
    if (moving.length) requestAnimationFrame(() => {
      for (const [bar, share] of moving) bar.style.width = share + "%";
    });
  }

  /** État vide d'aujourd'hui : ce qu'on peut faire, avec ses touches — et cliquable. */
  #emptyToday() {
    const last = this.app.store.lastUsedTask();
    const key = (k, label, act) =>
      `<button type="button" class="empty-act" data-empty="${act}"><kbd>${k}</kbd><span>${label}</span></button>`;
    return '<div class="empty empty-start">' +
      '<p class="empty-lead">Rien de pointé aujourd\'hui</p>' +
      '<div class="empty-acts">' +
        (last ? key("Espace", `Reprendre ${escapeHtml(last.displayName)}`, "play") : "") +
        key("N", "Nouvelle tâche", "new") +
        key("R", "Reprendre une tâche", "resume") +
      '</div></div>';
  }

  /**
   * Met l'interrupteur en phase avec les réglages et renvoie l'état effectif.
   * Il n'y a plus de pas unique : chaque tâche s'arrondit au bloc de son type,
   * que l'infobulle rappelle (les blocs se règlent dans Réglages › Jira).
   */
  #syncToggle() {
    const s = this.app.store.settings;
    const st = s.timesheet.steps;
    const active = !!s.roundedDay;
    this.toggle.checked = active;
    this.toggleRow.classList.toggle("on", active);
    // L'interrupteur seul ne dit pas ce qu'il change : l'infobulle le dit, avec
    // les blocs en vigueur — c'est exactement ce que la Saisie déclarera.
    this.toggleRow.title = `Arrondi : chaque tâche au bloc le plus proche de son type ` +
      `(dev ${st.dev} min · support ${st.support} min · autre ${st.autre} min), ` +
      `comme dans la Saisie. Le temps pointé n'est pas modifié.`;
    this.toggleLabel.textContent = "Arrondi";
    return active;
  }

  #row(task, minutes, isActive, share) {
    const fmt = this.app.formatter;
    const row = createEl("div", {
      className: "task-row" + (isActive ? " active" : "") + (task.done ? " done" : "") + (task.archived ? " archived" : ""),
      attrs: { "data-task": task.id },
      html:
        `<button class="swatch" style="background:${task.color}" title="Éditer la tâche" aria-label="Éditer la tâche"></button>` +
        `<div class="task-main"><div class="task-name">${escapeHtml(task.displayName)}` + taskBadgesHtml(task) +
        `</div>` +
        `<div class="task-share"><span style="width:${share}%;background:${task.color}"></span></div>` +
        `</div>` +
        `<div class="task-dur">${fmt.clock(minutes)}</div>`,
    });

    // Les actions communes (`TaskActions`) : cycle de vie, copie, lien, édition.
    const actions = taskActions(this.app, task, minutes);
    row.appendChild(actions);
    row.querySelector(".swatch").addEventListener("click", () => this.app.openEditTask(task.id));
    const badge = memoBadge(this.app, task.id);
    if (badge) row.querySelector(".task-name").appendChild(badge);
    return row;
  }
}
