import { el, autoGrow } from "../../utils/dom.js";
import { EASE, reduced } from "../motion.js";
import { createMemoList } from "../components/MemoList.js";
import { createTaskField } from "../components/TaskField.js";
import { createDueField } from "../components/DueField.js";

/**
 * Panneau latéral des mémos : « pour demain », général ou rattaché à une
 * tâche. Ouvert depuis l'en-tête (ou `M`), accessible depuis tous les écrans,
 * **non modal** — le reste de l'app reste cliquable. `anchor` = le panneau :
 * `App.render()` le saute tant qu'il est fermé.
 */
export class MemoPanelView {
  constructor(app) {
    this.app = app;
    this.panel = el("memoPanel");
    this.anchor = this.panel;
    this.text = el("memoText");
    // Le champ de tâche commun, avec un choix « sans tâche » (mémo général).
    this.count = el("memoOpenCount");
    this.task = createTaskField({ app, root: el("memoTask"), none: "Sans tâche", label: "Tâche du mémo",
      onChange: () => this.text.focus() });
    // L'échéance facultative : un jour, et en option une heure (le rappel).
    this.due = createDueField({ root: el("memoDue"), pickRoot: el("memoDuePick"), onPick: () => this.text.focus() });
    this.list = createMemoList({ app, root: el("memoList"), showTask: true });
  }

  bind() {
    el("memoClose").addEventListener("click", () => this.app.closeMemos());
    // Le texte passe à la ligne au lieu de défiler (textarea qui grandit).
    // Entrée ajoute et garde le focus : on enchaîne trois mémos sans la souris ;
    // Maj+Entrée insère un vrai saut de ligne.
    const fit = autoGrow(this.text);
    this.text.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      const res = this.app.store.addMemo({ text: this.text.value, taskId: this.task.value, ...this.due.value });
      if (res === "invalid") return;
      this.text.value = "";
      this.due.value = null;   // une date vaut pour UN mémo : le suivant repart sans
      fit();
      this.text.focus();
    });
  }

  get isOpen() { return !this.panel.hidden && !this.#closing; }

  #closing = false;

  open(taskId = null) {
    // Sous l'en-tête, quelle que soit sa hauteur du moment (mobile, wordmark long).
    this.panel.style.top = (document.querySelector("header")?.offsetHeight ?? 64) + "px";
    this.#closing = false;
    this.panel.getAnimations().forEach((a) => a.cancel());
    const wasHidden = this.panel.hidden;
    this.panel.hidden = false;
    // Il glisse de 16 px depuis le bord droit, son bord d'attache ; refermé,
    // il y repart plus vite (cf. ui/motion.js).
    if (wasHidden && !reduced()) {
      this.panel.animate([{ transform: "translateX(16px)", opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 200, easing: EASE.out });
    }
    this.render();
    if (taskId && this.app.store.taskById(taskId)) this.task.value = taskId;
    else this.task.close();
    setTimeout(() => this.text.focus(), 50);
  }

  close() {
    if (this.panel.hidden || this.#closing) return;
    this.#closing = true;
    const a = this.panel.animate([{ transform: "none", opacity: 1 }, { transform: "translateX(12px)", opacity: 0 }],
      { duration: reduced() ? 1 : 120, easing: EASE.exit, fill: "forwards" });
    a.finished.catch(() => {}).then(() => {
      if (!this.#closing) return;   // rouvert entre-temps
      this.#closing = false;
      this.panel.hidden = true;
      a.cancel();
    });
  }

  render() {
    const { store } = this.app;
    // Le déclencheur seulement : la liste dépliée n'est jamais réécrite sous
    // les doigts. Une tâche supprimée entre-temps retombe sur « sans tâche ».
    if (this.task.value && !store.taskById(this.task.value)) this.task.value = null;
    else this.task.refresh();
    this.due.refresh();   // « Demain » devient « Aujourd'hui » passé minuit
    const open = store.openMemos().length;
    this.count.textContent = open ? String(open) : "";
    this.list.render(store.allMemos(), { empty: "Aucun mémo. Notez ici ce que vous voulez retrouver demain." });
  }
}
