import { expand, collapse } from "../motion.js";
import { icon } from "../icons.js";
import { addDays, fmtDateInput, formatDueDay, isoDow } from "../../utils/datetime.js";

/** Libellé d'une échéance : « Demain · 14:00 », « Lundi », ou `""` sans date. */
export function dueLabel(due, at, now = new Date()) {
  if (!due) return "";
  return formatDueDay(due, now) + (at ? " · " + at : "");
}

/** Les raccourcis de date : aujourd'hui, demain, lundi prochain. */
function quickDates(now = new Date()) {
  const monday = addDays(now, 8 - isoDow(now));   // lundi PROCHAIN, jamais aujourd'hui
  return [
    ["Aujourd'hui", fmtDateInput(now)],
    ["Demain", fmtDateInput(addDays(now, 1))],
    ["Lundi " + monday.getDate(), fmtDateInput(monday)],
  ];
}

/**
 * Le choix d'une échéance (jour + heure facultative), monté dans `root` :
 * trois raccourcis (Aujourd'hui, Demain, lundi prochain) et « Retirer la
 * date » quand il y en a une, puis un champ date et un champ heure. Câblé une fois ; `set(value)` repeint sans
 * notifier. C'est la matière de `createDueField` (le panneau) et de l'éditeur
 * en place d'une ligne de mémo — une seule façon de dater, partout.
 *
 * @param {object} o
 * @param {HTMLElement} o.root
 * @param {({due, at}) => void} o.onChange  à chaque choix
 * @param {() => void} [o.onDone]  Entrée dans un champ, ou le bouton OK
 * @param {boolean} [o.ok]  affiche un bouton « OK » qui appelle `onDone`
 */
export function createDuePicker({ root, onChange, onDone, ok = false }) {
  let value = { due: null, at: null };
  root.classList.add("df-pick");
  root.innerHTML =
    '<div class="df-quick"></div>' +
    '<div class="df-fields">' +
      '<input type="date" class="tinput df-date" aria-label="Jour du rappel">' +
      '<input type="time" class="tinput df-time" aria-label="Heure du rappel (facultative)" title="Heure facultative : sans elle, le rappel tombe à votre arrivée">' +
      (ok ? `<button type="button" class="mini-btn icon-only df-ok" data-due-ok aria-label="Fermer" title="Fermer">${icon("check", { size: 14 })}</button>` : "") +
    '</div>';
  const quick = root.querySelector(".df-quick");
  const date = root.querySelector(".df-date");
  const time = root.querySelector(".df-time");

  let quickSig = "";
  function paint() {
    // Les raccourcis ne se reconstruisent que si le jour a changé (un panneau
    // ouvert la veille doit dire « Demain » juste) : reconstruire le bouton
    // cliqué lui ferait perdre le focus, et la liste se re-rendrait en plein
    // geste.
    const dates = quickDates();
    const sig = dates.map(([, k]) => k).join();
    if (sig !== quickSig) {
      quickSig = sig;
      quick.innerHTML = dates.map(([label, key]) =>
        `<button type="button" class="mini-btn" data-due-pick="${key}" aria-pressed="false">${label}</button>`).join("") +
        `<button type="button" class="mini-btn icon-only df-clear" data-due-clear title="Retirer la date" aria-label="Retirer la date">${icon("calendar-x", { size: 14 })}</button>`;
    }
    for (const b of quick.querySelectorAll("[data-due-pick]")) b.setAttribute("aria-pressed", String(value.due === b.dataset.duePick));
    const clear = quick.querySelector(".df-clear");
    // « Retirer » n'existe que s'il y a une date à retirer ; s'il a le focus,
    // celui-ci passe au premier raccourci avant qu'il disparaisse.
    if (!value.due && document.activeElement === clear) quick.firstElementChild.focus();
    clear.hidden = !value.due;
    date.value = value.due ?? "";
    time.value = value.at ?? "";
    time.disabled = !value.due;   // une heure sans jour n'a pas de sens
  }

  function change(next) {
    value = { due: next.due ?? null, at: next.due ? (next.at ?? null) : null };
    onChange({ ...value });   // d'abord : un re-rendu déclenché pendant `paint` lirait l'ancien état
    paint();
  }

  root.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-due-pick]");
    if (pick) { change({ due: pick.dataset.duePick, at: value.at }); return; }
    if (e.target.closest("[data-due-clear]")) { change({ due: null }); return; }
    if (e.target.closest("[data-due-ok]")) onDone?.();
  });
  date.addEventListener("change", () => change({ due: date.value || null, at: value.at }));
  time.addEventListener("change", () => change({ due: value.due, at: time.value || null }));
  root.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input")) { e.preventDefault(); e.stopPropagation(); onDone?.(); }
  });

  paint();
  return {
    get value() { return { ...value }; },
    set(v) { value = { due: v?.due ?? null, at: v?.due ? (v.at ?? null) : null }; paint(); },
    focus: () => (quick.querySelector('[aria-pressed="true"]') ?? quick.firstElementChild)?.focus(),
  };
}

/**
 * Champ « Date » d'un formulaire (le panneau des mémos) : un déclencheur qui
 * dit l'échéance (« Date », « Demain · 14:00 ») et déplie EN PLACE, dans
 * `pickRoot`, le choix commun (`createDuePicker`). Factory comme `TaskField`.
 *
 * @param {object} o
 * @param {HTMLElement} o.root  reçoit le déclencheur
 * @param {HTMLElement} o.pickRoot  reçoit le choix, déplié sous le formulaire
 * @param {() => void} [o.onPick]  après un choix (le panneau rend le focus au texte)
 */
export function createDueField({ root, pickRoot, onPick }) {
  root.classList.add("df");
  root.innerHTML =
    '<button type="button" class="df-trigger" aria-expanded="false" aria-label="Date du rappel">' +
      icon("calendar", { size: 14 }) + '<span class="df-label"></span></button>';
  const trigger = root.querySelector(".df-trigger");
  pickRoot.hidden = true;
  const picker = createDuePicker({
    root: pickRoot,
    // Un raccourci rend la main au texte ; un champ date/heure garde le focus
    // (on y enchaîne le jour puis l'heure).
    onChange: () => { paint(); if (!document.activeElement?.matches("input")) onPick?.(); },
    onDone: () => { close(); onPick?.(); },
  });
  let opened = false;

  function paint() {
    const { due, at } = picker.value;
    const label = trigger.querySelector(".df-label");
    label.textContent = due ? dueLabel(due, at) : "Date";
    label.classList.toggle("is-empty", !due);
    trigger.classList.toggle("is-set", !!due);
  }
  function open() {
    picker.set(picker.value);   // raccourcis du jour
    opened = true;
    expand(pickRoot);
    trigger.setAttribute("aria-expanded", "true");
    picker.focus();
  }
  function close() {
    if (!opened) return;
    opened = false;
    collapse(pickRoot);
    trigger.setAttribute("aria-expanded", "false");
  }

  trigger.addEventListener("click", () => (opened ? close() : open()));
  pickRoot.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && opened) { e.preventDefault(); e.stopPropagation(); close(); trigger.focus(); }
  });

  paint();
  return {
    get value() { return picker.value; },
    /** Pose la valeur sans notifier (et replie le choix). */
    set value(v) { picker.set(v); paint(); close(); },
    refresh: paint,
    close,
  };
}
