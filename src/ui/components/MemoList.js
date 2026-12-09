import { createEl, escapeHtml, autoGrow } from "../../utils/dom.js";
import { icon } from "../icons.js";
import { expand, collapse } from "../motion.js";

/**
 * Liste de mémos (factory, comme `FillPopover`) : une case ronde « fait », le
 * texte, la tâche rattachée (puce + nom, clic = éditer la tâche) et une croix
 * révélée au survol. Montée une fois sur `root`, câblée par délégation ;
 * `render(memos)` reconstruit. Servie par le panneau ET par la modale de
 * tâche — une seule grammaire.
 *
 * Le texte se corrige SUR PLACE : un clic le change en champ (qui passe à la
 * ligne, Maj+Entrée pour un saut), Entrée ou la
 * sortie du champ enregistrent (`Store.updateMemo`), Échap annule. Tant que le
 * champ a le focus, `render` ne reconstruit pas la liste (le chrono re-rend
 * toute l'app) — même garde que la table des Segments.
 *
 * Les mémos faits se rangent sous un pli « Faits · n », replié par défaut :
 * une liste où six lignes barrées précèdent la seule qui reste à faire se lit
 * à l'envers. Le pli se souvient de son état le temps de la session.
 */
export function createMemoList({ app, root, showTask = true }) {
  let doneOpen = false;
  // Les mémos du rendu précédent : seul celui qui APPARAÎT entre (la liste est
  // reconstruite à chaque rendu — sans cette mémoire, tout entrerait toujours).
  let seen = null;

  root.addEventListener("click", (e) => {
    const toggle = e.target.closest("[data-toggle-memo]");
    if (toggle) { app.store.toggleMemo(toggle.dataset.toggleMemo); return; }
    const rm = e.target.closest("[data-rm-memo]");
    if (rm) { app.undoable("Mémo supprimé", () => app.store.deleteMemo(rm.dataset.rmMemo)); return; }
    const fold = e.target.closest("[data-memo-fold]");
    if (fold) {
      doneOpen = !doneOpen;
      fold.setAttribute("aria-expanded", String(doneOpen));
      const box = root.querySelector(".memo-done");
      doneOpen ? expand(box) : collapse(box);
      return;
    }
    const task = e.target.closest("[data-memo-task]");
    if (task) { app.openEditTask(task.dataset.memoTask); return; }
    const text = e.target.closest("[data-edit-memo]");
    if (text) startEdit(text);
  });

  /** Remplace le texte par un champ, focus et sélection au bout. */
  function startEdit(textEl) {
    const id = textEl.dataset.editMemo;
    const memo = app.store.allMemos().find((m) => m.id === id);
    if (!memo) return;
    const input = createEl("textarea", {
      className: "memo-edit",
      attrs: { rows: "1", maxlength: "200", "aria-label": "Modifier le mémo", spellcheck: "true" },
    });
    input.value = memo.text;
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      // Le champ sort AVANT le rendu : focalisé, il bloquerait la reconstruction.
      input.replaceWith(textEl);
      if (save && v && v !== memo.text) app.store.updateMemo(id, { text: v });   // re-rend
      else app.render();                                                         // rend le texte
    };
    input.addEventListener("keydown", (e) => {
      // Ni Échap (fermerait le panneau ou la modale) ni Entrée ne remontent.
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    input.addEventListener("blur", () => finish(true));
    textEl.replaceWith(input);
    autoGrow(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function item(m) {
    const task = showTask && m.taskId ? app.store.taskById(m.taskId) : null;
    const fresh = seen && !seen.has(m.id);
    return createEl("div", {
      className: "memo-item" + (m.done ? " done" : "") + (fresh ? " enter" : ""),
      html:
        `<input type="checkbox" class="check memo-check" data-toggle-memo="${escapeHtml(m.id)}"${m.done ? " checked" : ""} ` +
          `aria-label="${m.done ? "Rouvrir" : "Marquer fait"}" title="${m.done ? "Rouvrir" : "Fait"}">` +
        `<div class="memo-main"><button type="button" class="memo-text" data-edit-memo="${escapeHtml(m.id)}" title="Cliquer pour modifier">${escapeHtml(m.text)}</button>` +
          (task
            ? `<button class="memo-task" data-memo-task="${escapeHtml(task.id)}" title="Éditer la tâche">` +
                `<span class="swatch" style="background:${task.color}"></span><span>${escapeHtml(task.displayName)}</span></button>`
            : "") +
        `</div>` +
        `<button class="memo-rm" data-rm-memo="${escapeHtml(m.id)}" title="Supprimer" aria-label="Supprimer">${icon("x", { size: 14 })}</button>`,
    });
  }

  function render(memos, { empty = "Aucun mémo." } = {}) {
    if (root.contains(document.activeElement) && document.activeElement.classList.contains("memo-edit")) return;
    root.innerHTML = "";
    const ids = new Set(memos.map((m) => m.id));
    try { renderInto(memos, empty); } finally { seen = ids; }
  }

  function renderInto(memos, empty) {
    if (!memos.length) {
      root.appendChild(createEl("div", { className: "memo-empty", text: empty }));
      return;
    }
    const open = memos.filter((m) => !m.done);
    const done = memos.filter((m) => m.done);
    if (open.length) for (const m of open) root.appendChild(item(m));
    else root.appendChild(createEl("div", { className: "memo-empty", text: "Rien en attente." }));
    if (!done.length) return;
    root.appendChild(createEl("button", {
      className: "memo-fold",
      attrs: { type: "button", "data-memo-fold": "", "aria-expanded": String(doneOpen) },
      html: `<span>Faits</span><span class="memo-fold-n">${done.length}</span>` +
            `<span class="o-chev">${icon("chevron-down", { size: 14 })}</span>`,
    }));
    const box = createEl("div", { className: "memo-done" });
    box.hidden = !doneOpen;
    for (const m of done) box.appendChild(item(m));
    root.appendChild(box);
  }

  return { render };
}

/**
 * L'indicateur d'une ligne de tâche : icône + nombre de mémos ouverts, ou rien.
 * Posé dans la colonne élastique (le nom) : rien ne bouge. Clic = ouvrir le
 * panneau sur cette tâche.
 */
export function memoBadge(app, taskId) {
  const n = app.store.openMemoCountFor(taskId);
  if (!n) return null;
  return createEl("button", {
    className: "memo-badge",
    html: icon("sticky-note", { size: 12 }) + `<span>${n}</span>`,
    attrs: { title: n > 1 ? `${n} mémos` : "1 mémo", "aria-label": n > 1 ? `${n} mémos` : "1 mémo", type: "button" },
    on: { click: (e) => { e.stopPropagation(); app.openMemos(taskId); } },
  });
}
