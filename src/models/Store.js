import { EventEmitter } from "../core/EventEmitter.js";
import { SCHEMA_VERSION, PALETTES, PALETTE, DAY_MS, MEMO_TEXT_MAX } from "../core/constants.js";
import { Settings, normalizeOffLabel, offKey } from "./Settings.js";
import { Task } from "./Task.js";
import { Segment } from "./Segment.js";
import { Memo, normalizeDue, normalizeAt, memoBucket } from "./Memo.js";
import { normalizeLines } from "./TimesheetLines.js";
import { startOfDay, toLocalISO, addDays, mondayOf, parseDateInput } from "../utils/datetime.js";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Source de vérité unique. Détient settings / tasks / segments / meta,
 * expose des requêtes et des commandes, persiste et émet `change` à chaque
 * mutation. Les primitives privées ne committent pas ; les commandes
 * publiques regroupent les primitives et committent une seule fois.
 */
export class Store extends EventEmitter {
  #active = { rev: -1, seg: null }; // cache de `activeSegment()`
  #idSeq = 0;
  #hadLocal = false;

  constructor(persistence) {
    super();
    this.persistence = persistence;
    this.version = SCHEMA_VERSION;
    this.settings = new Settings();
    this.tasks = [];
    this.segments = [];
    this.memos = [];
    // Saisie (v15, v18) : SEULES les cases fixées sont stockées, `{ "YYYY-MM-DD": [cases] }`.
    // Un jour absent est une proposition, recalculée à chaque rendu (§17).
    this.timesheet = {};
    this.meta = { lastExport: null };
    // Compteur de révision : incrémenté à chaque mutation committée (et à chaque
    // hydratation). Sert de clé de cache aux agrégats coûteux (StatsAggregator)
    // pour ne pas rebalayer l'historique à chaque rendu.
    this.rev = 0;
    const local = this.persistence.loadSync();
    if (local) { this.hydrate(local); this.#hadLocal = true; } // affichage instantané (miroir récent)
  }

  /**
   * Charge l'historique complet depuis IndexedDB une fois prêt, et migre les
   * anciennes données (localStorage seul) vers IndexedDB si nécessaire.
   * À appeler une fois au démarrage, avant de câbler les interactions.
   */
  async ready() {
    await this.persistence.init();
    const full = await this.persistence.loadFull();
    if (full) {
      this.hydrate(full);                 // historique complet (IndexedDB fait foi)
    } else if (this.#hadLocal) {
      this.persist();                     // IndexedDB vide : on y migre l'état local
    }
  }

  hydrate(raw) {
    const data = this.#migrate(raw);
    this.version = SCHEMA_VERSION; // toujours réécrit au format courant
    this.settings = Settings.fromJSON(data.settings);
    this.tasks = (data.tasks ?? []).map(Task.fromJSON);
    this.segments = (data.segments ?? []).map(Segment.fromJSON);
    // Un mémo rattaché à une tâche disparue redevient général plutôt que de
    // pointer dans le vide (import d'un JSON partiel) — normalisation
    // idempotente, à l'hydratation comme le repli de `jiraKey`.
    const ids = new Set(this.tasks.map((t) => t.id));
    this.memos = (data.memos ?? []).map(Memo.fromJSON).filter((m) => m.text);
    for (const m of this.memos) if (m.taskId && !ids.has(m.taskId)) m.taskId = null;
    // Saisie : même normalisation — une ligne dont la tâche manque tombe.
    this.timesheet = {};
    for (const [key, lines] of Object.entries(data.timesheet ?? {})) {
      if (!DATE_KEY.test(key) || !Array.isArray(lines)) continue;
      const pins = normalizeLines(lines, (id) => ids.has(id));
      if (pins.length) this.timesheet[key] = pins;
    }
    this.meta = { lastExport: null, ...(data.meta ?? {}) };
    this.rev += 1;
  }

  /**
   * Migration ascendante du format. La plupart des champs ajoutés ont des
   * valeurs par défaut gérées par les modèles. Cas explicite v3 → v4 :
   * suppression de `task.jiraKey`, replié dans le nom pour ne rien perdre.
   * v4 → v5 : ajout du réglage `bgDots` (fond réactif) — purement additif,
   * valeur par défaut fournie par `Settings`, aucune transformation ici.
   * v5 → v6 : ajout de `task.link` (lien externe, ex. URL Jira) — purement
   * additif, valeur par défaut fournie par `Task`, aucune transformation ici.
   * v6 → v7 : ajout du réglage `roundedDay` (vue arrondie de la journée) et de
   * nouveaux pas d'arrondi (30m, 1h) — purement additif, valeurs par défaut
   * fournies par `Settings`, aucune transformation ici.
   * v7 → v8 : ajout du réglage `eyeBreak` (rappel « repos des yeux ») — purement
   * additif, valeurs par défaut fournies par `Settings`, aucune transformation ici.
   * v8 → v9 : ajout de `eyeBreak.restSeconds` (durée du repos) — purement additif,
   * valeur par défaut (20 s, la règle) fournie par `Settings`, rien à faire ici.
   * v9 → v10 : ajout de `eyeBreak.sound`/`eyeBreak.volume` (bip du repos) et de
   * `reminders` (pauses planifiées : déjeuner, fin de journée, rappels posés à
   * la main) — purement additif, valeurs par défaut fournies par `Settings`,
   * aucune transformation ici.
   * v10 → v11 : ajout du réglage `lunch` (la pause déjeuner de la base est
   * désormais un état, « ou non »). Rien ici non plus : un stockage v10 encodait
   * « pas de pause » en collant `lunchStart` et `lunchEnd`, et c'est le
   * constructeur de `Settings` qui le relit — local au champ, donc idempotent,
   * et couvre aussi un JSON importé.
   * v11 → v12 : ajout de `settings.segments` (seuil de fusion des micro-pauses,
   * jusque-là une constante, et seuil des segments courts) — purement additif,
   * valeurs par défaut fournies par `Settings`, aucune transformation ici.
   * v12 → v13 : vides justifiés — `segment.reason` (libellé hors tâche, `taskId`
   * alors nul) et `settings.offReasons` (motifs épinglés). Additif : un segment
   * sans `reason` est une tâche comme avant, c'est le constructeur de `Segment`
   * qui tient l'invariant « une tâche OU un motif ».
   * v13 → v14 : ajout de `memos` (une ligne de texte, rattachée ou non à une
   * tâche) — additif ; `hydrate` rend général tout mémo dont la tâche manque.
   * v14 → v15 : saisie lissée — `settings.timesheet` (cible du jour, blocs par
   * type) et `timesheet` (jours figés). Additif ; `hydrate` écarte les lignes
   * dont la tâche manque.
   * v15 → v16 : `settings.timesheet.dayMin` est retiré — la cible du jour de la
   * saisie est désormais le « 1d » des unités Jira (`Settings.jiraDayMinutes`),
   * une seule source pour une même journée. Rien à transformer : `Settings`
   * ignore le champ, `toJSON` ne le réécrit plus.
   * v16 → v17 : `settings.rounding` (pas d'arrondi UNIQUE de la vue arrondie de
   * Journée) est retiré — Journée arrondit désormais au bloc du type de chaque
   * tâche, les blocs de la Saisie (`timesheet.steps`). Même traitement : ignoré
   * à la lecture, plus réécrit.
   * v17 → v18 : la saisie ne fige plus un jour EN BLOC mais case par case
   * (`TimesheetLines`) : un jour stocké ne liste plus que ses cases fixées, le
   * reste se propose. Un jour figé d'avant gardait TOUT tel quel — y compris
   * l'absence d'une tâche : on la rend explicite (`min: 0`, retirée) pour toute
   * tâche pointée cette semaine-là jusqu'à ce jour, et ses cases deviennent
   * choisies à la main (`set`). Ce qui a été déclaré ne bouge donc pas.
   * v18 → v19 : `settings.bgDots` (fond réactif au curseur) est retiré — un
   * ornement qui suivait la souris, contraire à la direction « aucun ornement ».
   * Comme v16 et v17 : ignoré à la lecture, plus réécrit.
   * v19 → v20 : un mémo peut porter une échéance (`due`, et en option `at`).
   * Additif : un mémo d'avant n'a pas de date, c'est le constructeur de `Memo`
   * qui pose `null`.
   */
  #migrate(raw) {
    if (!raw) return {};
    if ((raw.version ?? 0) < 18 && raw.timesheet && typeof raw.timesheet === "object") {
      const segs = (Array.isArray(raw.segments) ? raw.segments : [])
        .filter((s) => s && s.taskId && !s.reason)
        .map((s) => ({ taskId: s.taskId, a: new Date(s.start).getTime(), b: s.end ? new Date(s.end).getTime() : Infinity }));
      for (const [key, lines] of Object.entries(raw.timesheet)) {
        if (!DATE_KEY.test(key) || !Array.isArray(lines)) continue;
        const day = parseDateInput(key);
        const from = mondayOf(day).getTime();
        const to = addDays(day, 1).getTime();
        const listed = new Set(lines.map((l) => l?.taskId));
        const out = lines.map((l) => ({ ...l, set: true }));
        for (const s of segs) {
          if (s.a < to && s.b > from && !listed.has(s.taskId)) {
            listed.add(s.taskId);
            out.push({ taskId: s.taskId, min: 0, done: false, set: true });
          }
        }
        raw.timesheet[key] = out;
      }
    }
    if (Array.isArray(raw.tasks)) {
      for (const t of raw.tasks) {
        if (!t || !t.jiraKey) continue;
        const key = String(t.jiraKey).trim();
        if (key) {
          const name = (t.name || "").trim();
          if (!name) t.name = key;
          else if (!name.includes(key)) t.name = `${name} ${key}`;
        }
        delete t.jiraKey;
      }
    }
    return raw;
  }

  toJSON() {
    return {
      version: this.version,
      settings: this.settings.toJSON(),
      tasks: this.tasks.map((t) => t.toJSON()),
      segments: this.segments.map((s) => s.toJSON()),
      memos: this.memos.map((m) => m.toJSON()),
      timesheet: Object.fromEntries(Object.entries(this.timesheet)
        .map(([k, lines]) => [k, lines.map((l) => ({ ...l }))])),
      meta: { ...this.meta },
    };
  }

  /** Persiste sans notifier (ex. frappe dans le wordmark). */
  persist() {
    this.persistence.save(this.toJSON());
  }

  #commit() {
    this.rev += 1;
    this.persist();
    this.emit("change", this);
  }

  /* ----------------- requêtes ----------------- */
  activeSegment() {
    // Mémorisé sur `rev` : toute mutation passe par `#commit` ou `hydrate`, qui
    // l'incrémentent. Sans ce cache, chaque appel reparcourait tout
    // l'historique — une fois par ligne de tâche, et à chaque seconde du chrono.
    if (this.#active.rev !== this.rev || (this.#active.seg && !this.#active.seg.isRunning)) {
      this.#active = { rev: this.rev, seg: this.segments.find((s) => s.isRunning) ?? null };
    }
    return this.#active.seg;
  }

  activeTask() {
    const seg = this.activeSegment();
    return seg ? this.taskById(seg.taskId) : null;
  }

  taskById(id) {
    return this.tasks.find((t) => t.id === id) ?? null;
  }

  /** Dernière tâche en cours (ni archivée ni terminée) réellement utilisée. */
  lastUsedTask() {
    for (let i = this.segments.length - 1; i >= 0; i--) {
      const t = this.taskById(this.segments[i].taskId);
      if (t && !t.archived && !t.done) return t;
    }
    return this.tasks.find((t) => !t.archived && !t.done) ?? null;
  }

  /** Tâches en cours (résumables) : ni archivées ni terminées. */
  openTasks() {
    return this.tasks.filter((t) => !t.archived && !t.done);
  }

  /** Segments chevauchant la journée [00:00, lendemain 00:00). */
  segmentsForDay(day) {
    const ds = startOfDay(day).getTime();
    const de = ds + DAY_MS;
    return this.segments.filter((s) => s.startMs() < de && s.endMs() > ds);
  }

  /* ----------------- primitives privées ----------------- */
  #uid(prefix) {
    this.#idSeq += 1;
    return prefix + Date.now().toString(36) + this.#idSeq.toString(36);
  }

  /**
   * Couleur suivante pour une tâche, **dans la famille de son type**.
   * On prend la première teinte encore libre de la catégorie (variation maximale
   * entre tâches d'un même type) ; une fois la palette épuisée, on cycle.
   */
  #nextColor(type) {
    const pal = PALETTES[type] ?? PALETTE;
    const sameType = this.tasks.filter((t) => t.type === type);
    const used = new Set(sameType.map((t) => t.color));
    return pal.find((c) => !used.has(c)) ?? pal[sameType.length % pal.length];
  }

  #createTask({ name, type, link = "" }) {
    const task = new Task({ id: this.#uid("t_"), name, type, link, color: this.#nextColor(type) });
    this.tasks.push(task);
    return task;
  }

  #startSegment(taskId, at = new Date()) {
    this.segments.push(new Segment({ id: this.#uid("s_"), taskId, start: toLocalISO(at) }));
  }

  /**
   * Reprend le segment juste mis en pause s'il s'agit de la même tâche et que
   * l'écart est inférieur au seuil réglé (micro-pause) ; sinon démarre un nouveau
   * segment. Évite de fragmenter la base / la timeline pour des pauses brèves.
   * À n'appeler qu'après #stopActive() (aucun segment ne doit être en cours).
   *
   * Seuil à 0 = jamais de fusion : l'écart est strictement positif dès qu'une
   * pause a eu lieu, la comparaison échoue d'elle-même.
   */
  #startOrResume(taskId, at = new Date()) {
    // Segment terminé le plus récemment, toutes tâches confondues : c'est la
    // dernière activité. On ne fusionne que si c'est bien la tâche reprise.
    let last = null;
    for (const s of this.segments) {
      if (s.isRunning) continue;
      if (!last || s.endMs() > last.endMs()) last = s;
    }
    if (last && last.taskId === taskId && at.getTime() - last.endMs() <= this.settings.mergeGapMs()) {
      last.end = null; // rouvre le segment : la micro-pause est absorbée
      return;
    }
    this.#startSegment(taskId, at);
  }

  /**
   * Arrête le segment en cours. S'il n'a pas atteint la durée minimale réglée
   * (`settings.segments.minMin`), il est **supprimé** plutôt que fermé : un
   * double-clic sur Play, ou une reprise sur la mauvaise tâche corrigée dans la
   * foulée, ne laisse pas de segment de douze secondes.
   *
   * Seul le chrono passe ici (Play, Pause, Reprendre, Terminer, archivage) —
   * une saisie explicite (modale, glisser) n'est jamais jetée. Corollaire pour
   * `#startOrResume` : un segment jeté n'est plus « le dernier », c'est celui
   * d'avant qui peut être rouvert si SON écart passe le seuil de fusion.
   */
  #stopActive(at = new Date()) {
    const seg = this.activeSegment();
    if (!seg) return;
    if (at.getTime() - seg.startMs() < this.settings.minSegmentMs()) {
      this.segments = this.segments.filter((s) => s !== seg);
      return;
    }
    seg.end = toLocalISO(at);
  }

  /* ----------------- commandes (3 boutons) ----------------- */

  /** Play/Stop. Renvoie "stopped" | "started" | "needsTask". */
  toggle() {
    if (this.activeSegment()) {
      this.#stopActive();
      this.#commit();
      return "stopped";
    }
    const last = this.lastUsedTask();
    if (last) {
      this.#startOrResume(last.id);
      this.#commit();
      return "started";
    }
    return "needsTask";
  }

  /** Nouvelle tâche : arrête l'active, crée, démarre. */
  startNew({ name, type, link = "" }) {
    this.#stopActive();
    const task = this.#createTask({ name, type, link });
    this.#startSegment(task.id);
    this.#commit();
    return task;
  }

  /**
   * Pause : arrête le chrono de la tâche active sans la terminer
   * (elle reste « en cours » et résumable).
   */
  pause() {
    this.#stopActive();
    this.#commit();
  }

  /** Reprise : met en pause l'active, rouvre si besoin, relance un segment. */
  resume(taskId) {
    this.#stopActive();
    const t = this.taskById(taskId);
    if (t) t.done = false; // reprendre une tâche la rouvre
    this.#startOrResume(taskId);
    this.#commit();
  }

  /** Terminer : met en pause si active, puis marque la tâche comme terminée. */
  closeTask(taskId) {
    const seg = this.activeSegment();
    if (seg && seg.taskId === taskId) this.#stopActive();
    const t = this.taskById(taskId);
    if (t) t.done = true;
    this.#commit();
  }

  /** Rouvrir une tâche terminée (la remet « en cours »). */
  reopenTask(taskId) {
    const t = this.taskById(taskId);
    if (!t) return;
    t.done = false;
    this.#commit();
  }

  /* ----------------- commandes tâches ----------------- */
  updateTask(id, patch) {
    const t = this.taskById(id);
    if (!t) return;
    Object.assign(t, patch);
    this.#commit();
  }

  toggleArchive(id) {
    const t = this.taskById(id);
    if (!t) return;
    t.archived = !t.archived;
    const seg = this.activeSegment();
    if (t.archived && seg && seg.taskId === id) this.#stopActive();
    this.#commit();
  }

  /** Supprime une tâche et, en cascade, ses segments, ses mémos ET ses lignes de saisie. */
  deleteTask(id) {
    this.segments = this.segments.filter((s) => s.taskId !== id);
    this.memos = this.memos.filter((m) => m.taskId !== id);
    for (const key of Object.keys(this.timesheet)) {
      this.timesheet[key] = this.timesheet[key].filter((l) => l.taskId !== id);
      if (!this.timesheet[key].length) delete this.timesheet[key];
    }
    this.tasks = this.tasks.filter((t) => t.id !== id);
    this.#commit();
  }

  segmentCountFor(taskId) {
    return this.segments.filter((s) => s.taskId === taskId).length;
  }

  /* ----------------- mémos ----------------- */
  /**
   * Ouverts d'abord, puis faits ; les plus récents en haut dans chaque groupe.
   * Deux mémos nés dans la même milliseconde se départagent par leur ordre
   * d'insertion (le dernier écrit en haut), sinon le tri serait instable.
   */
  #sortMemos(list) {
    const pos = new Map(this.memos.map((m, i) => [m.id, i]));
    return list.sort((a, b) =>
      (a.done - b.done) ||
      (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0) ||
      (pos.get(b.id) - pos.get(a.id)));
  }

  /** Tous les mémos, triés (cf. `#sortMemos`). */
  allMemos() { return this.#sortMemos([...this.memos]); }

  /** Les mémos non faits. */
  openMemos() { return this.#sortMemos(this.memos.filter((m) => !m.done)); }

  /** Les mémos d'une tâche (`null` = les généraux), triés. */
  memosFor(taskId) { return this.#sortMemos(this.memos.filter((m) => m.taskId === (taskId ?? null))); }

  /** Nombre de mémos ouverts d'une tâche — l'indicateur des lignes de tâche. */
  openMemoCountFor(taskId) { return this.memos.filter((m) => m.taskId === taskId && !m.done).length; }

  /** Mémos ouverts en retard à l'instant `now` (cf. `memoBucket`) — le compteur de l'en-tête. */
  lateMemoCount(now = new Date()) { return this.memos.filter((m) => !m.done && memoBucket(m, now) === "late").length; }

  /**
   * Ajoute un mémo, avec en option une échéance (`due` "YYYY-MM-DD", `at`
   * "HH:MM"). Renvoie le mémo, ou `"invalid"` (texte vide). Une tâche inconnue
   * → mémo général.
   */
  addMemo({ text, taskId = null, due = null, at = null }) {
    const memo = new Memo({ id: this.#uid("m_"), text, taskId: this.taskById(taskId) ? taskId : null, due, at });
    if (!memo.text) return "invalid";
    this.memos.push(memo);
    this.#commit();
    return memo;
  }

  toggleMemo(id) {
    const m = this.memos.find((x) => x.id === id);
    if (!m) return;
    m.done = !m.done;
    this.#commit();
  }

  /**
   * Corrige le texte, le rattachement et/ou l'échéance d'un mémo (texte vide
   * ignoré ; `due: null` retire la date et l'heure avec).
   */
  updateMemo(id, patch) {
    const m = this.memos.find((x) => x.id === id);
    if (!m) return;
    if ("text" in patch) {
      const t = String(patch.text ?? "").trim();
      if (t) m.text = t.slice(0, MEMO_TEXT_MAX);
    }
    if ("taskId" in patch) m.taskId = this.taskById(patch.taskId) ? patch.taskId : null;
    if ("due" in patch) m.due = normalizeDue(patch.due);
    if ("at" in patch) m.at = normalizeAt(patch.at);
    if (!m.due) m.at = null;
    this.#commit();
  }

  deleteMemo(id) {
    this.memos = this.memos.filter((m) => m.id !== id);
    this.#commit();
  }

  /* ----------------- saisie (cases fixées) ----------------- */
  /** Les cases fixées d'un jour ("YYYY-MM-DD"), ou `null` s'il n'en a aucune. */
  timesheetDay(key) {
    return this.timesheet[key] ?? null;
  }

  /**
   * Remplace les cases fixées d'un jour (normalisées : tâches connues, doublons
   * fusionnés, retraits `min: 0` gardés — cf. `TimesheetLines`). Une liste vide
   * libère le jour. Renvoie `"invalid"` sur une clé mal formée.
   */
  setTimesheetDay(key, lines) {
    if (!DATE_KEY.test(String(key))) return "invalid";
    const pins = normalizeLines(lines, (id) => !!this.taskById(id));
    if (pins.length) this.timesheet[key] = pins;
    else delete this.timesheet[key];
    this.#commit();
    return key;
  }

  /** Oublie les cases fixées d'un jour : il redevient entièrement une proposition. */
  clearTimesheetDay(key) {
    if (!(key in this.timesheet)) return;
    delete this.timesheet[key];
    this.#commit();
  }

  /* ----------------- commandes segments ----------------- */
  addSegment({ taskId, start, end = null, raw = false }) {
    this.segments.push(new Segment({
      id: this.#uid("s_"),
      taskId,
      start: toLocalISO(start),
      end: end ? toLocalISO(end) : null,
      raw,
    }));
    this.#commit();
  }

  /**
   * Pose un vide justifié (hors tâche) sur `[start, end]` : un segment sans
   * tâche, porteur d'un libellé en clair. `pin` l'épingle aussi dans les
   * réglages (silencieusement ignoré s'il y est déjà ou si la liste est
   * pleine), dans le même commit. La fin est obligatoire : un vide qui
   * « tourne » n'a pas de sens, et le chrono ne saurait pas quoi en faire.
   * Renvoie l'id du segment, ou `"invalid"`.
   */
  addOffSegment({ reason, start, end, pin = false }) {
    const label = normalizeOffLabel(reason);
    if (!label || !start || !end) return "invalid";
    if (pin) this.settings.addOffReason(label);
    const seg = new Segment({
      id: this.#uid("s_"), reason: label,
      start: toLocalISO(start), end: toLocalISO(end),
    });
    this.segments.push(seg);
    this.#commit();
    return seg.id;
  }

  /**
   * Met à jour un segment ; `start`/`end` attendus en ISO. Garantit fin ≥ début.
   * Tient l'invariant « une tâche OU un motif » : `taskId` est ignoré sur un
   * hors tâche, `reason` sur une tâche (et un motif vide est ignoré aussi).
   */
  updateSegment(id, patch) {
    const seg = this.segments.find((s) => s.id === id);
    if (!seg) return;
    if ("taskId" in patch && !seg.isOff) seg.taskId = patch.taskId;
    if ("reason" in patch && seg.isOff) {
      const label = normalizeOffLabel(patch.reason);
      if (label) seg.reason = label;
    }
    if ("raw" in patch) seg.raw = patch.raw;
    if ("start" in patch) seg.start = patch.start;
    if ("end" in patch) seg.end = patch.end;
    if (seg.end && new Date(seg.end) < new Date(seg.start)) {
      const fixed = new Date(seg.end); // chrono de nuit : on décale la fin au lendemain
      fixed.setDate(fixed.getDate() + 1);
      seg.end = toLocalISO(fixed);
    }
    this.#commit();
  }

  deleteSegment(id) {
    this.segments = this.segments.filter((s) => s.id !== id);
    this.#commit();
  }

  /** Les segments triés par début — l'ordre de la timeline. */
  #sortedSegments() {
    return [...this.segments].sort((a, b) => a.startMs() - b.startMs());
  }

  /**
   * Voisins d'un segment sur la timeline, toutes tâches confondues :
   * `{ prev, next }` (`null` si aucun). Sert à la modale pour proposer la
   * fusion — c'est `canMerge` qui dit ensuite si elle est possible.
   */
  neighbours(id) {
    const sorted = this.#sortedSegments();
    const i = sorted.findIndex((s) => s.id === id);
    if (i < 0) return { prev: null, next: null };
    return { prev: sorted[i - 1] ?? null, next: sorted[i + 1] ?? null };
  }

  /**
   * La fusion de deux segments est-elle possible ? `null` si oui, sinon une
   * **raison** (comme `addBreak`) : `"missing"`, `"task"` (pas la même tâche —
   * fusionner deux tâches réassignerait du temps en silence, c'est le rôle du
   * select de la modale), `"blocked"` (un troisième segment s'intercale, ou le
   * premier tourne encore). L'ordre des identifiants est indifférent, et l'écart
   * entre les deux est absorbé : c'est le sens même de « fusionner », et
   * l'équivalent du « Prolonger » du popover de remplissage.
   */
  canMerge(idA, idB) {
    const a0 = this.segments.find((s) => s.id === idA);
    const b0 = this.segments.find((s) => s.id === idB);
    if (!a0 || !b0 || a0 === b0) return "missing";
    // Même tâche — ou même motif pour deux vides justifiés (« Pause » ≡ « pause »).
    const keyOf = (s) => (s.isOff ? "off:" + offKey(s.reason) : "task:" + s.taskId);
    if (keyOf(a0) !== keyOf(b0)) return "task";
    const [a, b] = a0.startMs() <= b0.startMs() ? [a0, b0] : [b0, a0];
    if (a.isRunning) return "blocked";
    const lo = a.startMs(), hi = b.endMs();
    const between = this.segments.some((s) => s !== a && s !== b && s.startMs() < hi && s.endMs() > lo);
    return between ? "blocked" : null;
  }

  /**
   * Fusionne deux segments consécutifs de la même tâche : le premier garde son
   * début et son `raw`, prend la fin du second (donc « en cours » si le second
   * tourne), le second disparaît. Renvoie `"merged"` ou la raison de `canMerge`.
   */
  mergeSegments(idA, idB) {
    const why = this.canMerge(idA, idB);
    if (why) return why;
    const a0 = this.segments.find((s) => s.id === idA);
    const b0 = this.segments.find((s) => s.id === idB);
    const [a, b] = a0.startMs() <= b0.startMs() ? [a0, b0] : [b0, a0];
    a.end = b.end; // null si b court : le résultat court
    this.segments = this.segments.filter((s) => s !== b);
    this.#commit();
    return "merged";
  }

  /**
   * Coupe un segment en deux à l'instant `atMs` (strictement à l'intérieur) :
   * l'original garde `[début, at]`, le nouveau prend `[at, fin]` avec la même
   * tâche et le même `raw` — et c'est la moitié droite qui tourne si l'original
   * tournait. Renvoie l'identifiant du nouveau, ou `"missing"` / `"outside"`.
   */
  splitSegment(id, atMs) {
    const seg = this.segments.find((s) => s.id === id);
    if (!seg) return "missing";
    const at = Number(atMs);
    const end = seg.isRunning ? Date.now() : seg.endMs();
    if (!Number.isFinite(at) || at <= seg.startMs() || at >= end) return "outside";
    const right = new Segment({
      id: this.#uid("s_"), taskId: seg.taskId, reason: seg.reason, raw: seg.raw,
      start: toLocalISO(new Date(at)), end: seg.end,
    });
    seg.end = toLocalISO(new Date(at));
    this.segments.splice(this.segments.indexOf(seg) + 1, 0, right);
    this.#commit();
    return right.id;
  }

  /* ----------------- réglages & global ----------------- */
  updateSettings(mutator) {
    mutator(this.settings);
    this.#commit();
  }

  setAppName(name) {
    this.settings.appName = name || "Stint";
    this.persist(); // pas de re-rendu pendant la frappe
  }

  markExported() {
    this.meta.lastExport = new Date().toISOString();
    this.#commit();
  }

  /**
   * Un instantané de tout l'état (JSON figé), pour `restore` : c'est ce qui rend
   * une suppression annulable (`App.undoable`) sans écrire l'inverse de chaque
   * commande — la cascade d'une tâche supprimée (segments, mémos, saisie)
   * revient d'un bloc.
   */
  snapshot() {
    return JSON.stringify(this.toJSON());
  }

  /** Revient à un instantané de `snapshot()` (commit + persistance + rendu). */
  restore(snap) {
    this.replaceAll(JSON.parse(snap));
  }

  replaceAll(raw) {
    this.hydrate(raw);
    this.#commit();
  }

  reset() {
    this.version = SCHEMA_VERSION;
    this.settings = new Settings();
    this.tasks = [];
    this.segments = [];
    this.memos = [];
    this.timesheet = {};
    this.meta = { lastExport: null };
    this.#commit();
  }

  /** Vide tâches, segments, mémos et saisie en conservant les réglages et le méta. */
  clearEntries() {
    this.tasks = [];
    this.segments = [];
    this.memos = [];
    this.timesheet = {};
    this.#commit();
  }

  /** Supprime les segments terminés avant (maintenant − N jours). Renvoie le nb retiré. */
  purgeSegmentsOlderThan(days) {
    const cutoff = Date.now() - days * DAY_MS;
    const before = this.segments.length;
    this.segments = this.segments.filter((s) => s.isRunning || s.endMs() >= cutoff);
    const removed = before - this.segments.length;
    if (removed) this.#commit();
    return removed;
  }
}
