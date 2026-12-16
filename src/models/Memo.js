import { MEMO_TEXT_MAX } from "../core/constants.js";
import { fmtDateInput, pad2 } from "../utils/datetime.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Date d'échéance normalisée ("YYYY-MM-DD") ou `null` si absente ou mal formée. */
export function normalizeDue(v) {
  return typeof v === "string" && DATE_RE.test(v) ? v : null;
}

/** Heure d'échéance normalisée ("HH:MM") ou `null` si absente ou mal formée. */
export function normalizeAt(v) {
  return typeof v === "string" && TIME_RE.test(v) ? v : null;
}

/**
 * Un mémo : une ligne de texte à se laisser pour demain, rattachée à une tâche
 * (`taskId`) ou générale (`null`). `done` la barre sans l'effacer — on relit
 * volontiers ce qu'on a fini. `createdAt` (ISO) sert d'ordre : le plus récent
 * en haut, les faits en bas.
 *
 * Il peut porter une **échéance** (v20) : un jour (`due`, "YYYY-MM-DD") et, en
 * option, une heure (`at`, "HH:MM"). Une heure sans jour n'a pas de sens : le
 * constructeur la retire. Le rappel lui-même n'est pas stocké : `Reminders` le
 * déduit (l'heure, ou l'arrivée du jour pour un jour seul).
 */
export class Memo {
  constructor({ id, text, taskId = null, done = false, createdAt = null, due = null, at = null }) {
    this.id = id;
    this.text = String(text ?? "").trim().slice(0, MEMO_TEXT_MAX);
    this.taskId = taskId ?? null;
    this.done = !!done;
    this.createdAt = createdAt || new Date().toISOString();
    this.due = normalizeDue(due);
    this.at = this.due ? normalizeAt(at) : null;
  }

  static fromJSON(o) {
    return new Memo(o);
  }

  toJSON() {
    return { id: this.id, text: this.text, taskId: this.taskId, done: this.done, createdAt: this.createdAt,
             due: this.due, at: this.at };
  }
}

/**
 * Où se range un mémo ouvert, à l'instant `now` : `"late"` (jour passé, ou
 * heure du jour dépassée), `"today"`, `"later"` (à venir) ou `"none"` (sans
 * date). Un jour seul n'est EN RETARD qu'une fois la journée finie : c'est un
 * « pour aujourd'hui », pas un rendez-vous. **Pure** — le panneau, l'en-tête et
 * les tests la lisent.
 */
export function memoBucket(m, now = new Date()) {
  if (!m.due) return "none";
  const today = fmtDateInput(now);
  if (m.due < today) return "late";
  if (m.due > today) return "later";
  if (m.at && m.at <= pad2(now.getHours()) + ":" + pad2(now.getMinutes())) return "late";
  return "today";
}

/** L'ordre d'affichage des groupes du panneau, et leur intitulé. */
export const MEMO_BUCKETS = [
  ["late", "En retard"], ["today", "Aujourd'hui"], ["later", "À venir"], ["none", "Sans date"],
];

/**
 * Répartit des mémos OUVERTS dans les groupes de `MEMO_BUCKETS`. Les datés
 * dans l'ordre de leur échéance (un jour seul avant les heures du même jour :
 * il vaut pour toute la journée), les sans-date dans l'ordre reçu (le plus
 * récent en haut, cf. `Store`). Renvoie `[{ key, label, memos }]`, groupes
 * vides omis.
 */
export function groupMemos(memos, now = new Date()) {
  const by = new Map(MEMO_BUCKETS.map(([k]) => [k, []]));
  for (const m of memos) by.get(memoBucket(m, now)).push(m);
  const dueKey = (m) => m.due + " " + (m.at ?? "");
  for (const k of ["late", "today", "later"]) {
    by.get(k).sort((a, b) => (dueKey(a) < dueKey(b) ? -1 : dueKey(a) > dueKey(b) ? 1 : 0));
  }
  return MEMO_BUCKETS.filter(([k]) => by.get(k).length).map(([key, label]) => ({ key, label, memos: by.get(key) }));
}
