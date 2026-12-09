import { Store } from "../models/Store.js";
import { bindPageNav } from "./components/PageNav.js";
import { Persistence } from "../services/Persistence.js";
import { TimeCalculator } from "../services/TimeCalculator.js";
import { Formatter } from "../services/Formatter.js";
import { StatsAggregator, periodStart, stepPeriod } from "../services/StatsAggregator.js";
import { DataTransfer } from "../services/DataTransfer.js";
import { Timesheet } from "../services/Timesheet.js";
import { Notifier } from "../services/Notifier.js";
import { Timer } from "./Timer.js";

import { HeaderView } from "./views/HeaderView.js";
import { ThemeView } from "./views/ThemeView.js";
import { HeroView } from "./views/HeroView.js";
import { DayTotalView } from "./views/DayTotalView.js";
import { TabsView } from "./views/TabsView.js";
import { DayNavView } from "./views/DayNavView.js";
import { TimelineView } from "./views/TimelineView.js";
import { TotalsView } from "./views/TotalsView.js";
import { TaskListView } from "./views/TaskListView.js";
import { SegmentTableView } from "./views/SegmentTableView.js";
import { AllTasksView } from "./views/AllTasksView.js";
import { StatsView } from "./views/StatsView.js";
import { StatsChartView } from "./views/StatsChartView.js";
import { StatsDetailView } from "./views/StatsDetailView.js";
import { SettingsView } from "./views/SettingsView.js";
import { StorageView } from "./views/StorageView.js";
import { ToolsView } from "./views/ToolsView.js";
import { MemoPanelView } from "./views/MemoPanelView.js";
import { TimesheetView } from "./views/TimesheetView.js";

import { NewTaskModal } from "./modals/NewTaskModal.js";
import { ResumeModal } from "./modals/ResumeModal.js";
import { EditTaskModal } from "./modals/EditTaskModal.js";
import { SegmentModal } from "./modals/SegmentModal.js";
import { Toast } from "./components/Toast.js";
import { EyeBreak } from "./EyeBreak.js";
import { Chime } from "./Chime.js";
import { Reminders } from "./Reminders.js";

import { el, qsa } from "../utils/dom.js";
import { renderStaticIcons } from "./icons.js";
import { slidingIndicator, pressRipples, nudge } from "./motion.js";
import { copyText } from "../utils/clipboard.js";
import { startOfDay, addDays, sameDay, parseDateInput, toLocalISO } from "../utils/datetime.js";

/**
 * Contrôleur racine : assemble modèle (Store), services (calc, formatter),
 * vues et modales. Détient l'état d'UI (jour affiché), orchestre les flux
 * de haut niveau et relaie les évènements du Store vers le rendu.
 */
/** Élément racine de chaque écran. */
const SCREEN_IDS = { app: "appScreen", settings: "settingsScreen", guide: "guideScreen", tools: "toolsScreen" };

export class App {
  #ticksSinceRefresh = 0;
  /** L'annulation de la dernière suppression (`undoable`), ou null. */
  #undo = null;

  constructor() {
    this.store = new Store(new Persistence());
    this.calc = new TimeCalculator(this.store);
    this.formatter = new Formatter(this.store);
    this.stats = new StatsAggregator(this.store, this.calc);
    this.timesheet = new Timesheet(this.store, this.calc); // onglet Saisie (§17)
    this.timer = new Timer();
    this.eyeBreak = new EyeBreak(this);     // rappel « repos des yeux » pendant le chrono
    this.viewDay = startOfDay(new Date());
    this.screen = "app"; // app | settings | guide | tools
    // Onglet Stats : un GRAIN et une DATE POINTÉE, pas une fenêtre glissante.
    // La semaine par défaut, parce que la question du lundi matin est « alors,
    // la semaine ? ». État d'UI non persisté, comme `viewDay`.
    this.statsGrain = "week";
    this.statsRef = Date.now();
    // Onglet Saisie : une date dans la semaine affichée (état d'UI non persisté).
    this.timesheetRef = Date.now();

    this.toast = new Toast();
    // Le Notifier a besoin du toast (son dernier recours) : il vient donc après.
    this.notifier = new Notifier(this.toast);  // notifications système, repli toast
    this.chime = new Chime(this);              // bip du repos (synthèse, aucun fichier audio)
    this.reminders = new Reminders(this);      // déjeuner, fin de journée, pauses posées à la main
    this.modals = {
      newTask: new NewTaskModal(this),
      resume: new ResumeModal(this),
      editTask: new EditTaskModal(this),
      segment: new SegmentModal(this),
    };
    // Références nommées (évite toute fragilité d'index) puis liste de rendu.
    this.header = new HeaderView(this);
    this.theme = new ThemeView(this);
    this.hero = new HeroView(this);
    this.dayTotal = new DayTotalView(this);
    this.tabs = new TabsView(this);
    // Journée : survoler un segment surligne la LIGNE DE TÂCHE en dessous (et
    // réciproquement, cf. TaskListView) — le tableau des segments n'y est pas.
    this.timelineView = new TimelineView(this, {
      onSegHover: (id) => this.highlightTask(id ? (this.store.segments.find((s) => s.id === id)?.taskId ?? null) : null),
    });
    // Deuxième instance du même composant pour l'onglet Segments : édition
    // identique (glisser/remplir) + survol croisé avec la ligne du tableau.
    this.segTimelineView = new TimelineView(this, {
      timelineId: "segTimeline",
      axisId: "segTlAxis",
      onSegHover: (id) => this.highlightSegment(id),
    });
    this.views = [
      this.header,
      this.theme,
      this.hero,
      this.dayTotal,
      this.tabs,
      new DayNavView(this),
      this.timelineView,
      this.segTimelineView,
      new TotalsView(this),
      new TaskListView(this),
      new SegmentTableView(this),
      new StatsView(this),
      new StatsChartView(this),
      new StatsDetailView(this),
      new AllTasksView(this),
      new TimesheetView(this),
      new SettingsView(this),
      new StorageView(this),
      new ToolsView(this),
      this.memoPanel = new MemoPanelView(this),
    ];
  }

  async start() {
    renderStaticIcons(); // injecte les icônes statiques du HTML
    this.render();        // rendu instantané depuis le miroir local (non interactif)
    document.body.classList.remove("booting"); // fin du squelette de chargement

    await this.store.ready(); // charge l'historique complet (IndexedDB) + migration

    this.views.forEach((v) => v.bind?.());
    Object.values(this.modals).forEach((m) => m.bind());
    this.#bindIO();
    this.#bindNav();
    this.#bindKeyboard();
    // Choix uniques : la pastille active glisse d'un bouton à l'autre.
    qsa(".stat-block .chip-group, .at-groupby .chip-group, #stGrain, #ntTypeChips, #etTypeChips").forEach(slidingIndicator);
    pressRipples();
    bindPageNav(el("guideToc"));
    this.#bindLifecycle();
    this.store.on("change", () => this.render());
    this.timer.on("tick", () => this.#onTick());
    this.render();        // re-rendu avec l'historique complet
    this.timer.start();
    this.eyeBreak.start();         // surveille le chrono (inactif tant que le rappel est coupé)
    this.reminders.start();        // boucle propre : les rappels du jour tombent chrono à l'arrêt
    this.started = true;
  }

  /**
   * Re-rend les vues visibles. Une vue qui déclare `this.anchor` (un élément de
   * sa région) est sautée tant que cette région est masquée (`[hidden]` sur un
   * ancêtre : autre onglet, autre écran) — elle sera rendue à la bascule, via
   * `TabsView.select()` / `showScreen()`. Les vues sans `anchor` (header, thème,
   * hero) sont toujours rendues.
   */
  render() {
    this.eyeBreak?.sync();                               // arme/désarme le rappel « repos des yeux »
    this.views.forEach((v) => {
      if (v.anchor?.closest("[hidden]")) return;
      v.render(this.viewDay);
    });
  }

  /* ----------------- flux 3 boutons ----------------- */
  togglePlayStop() {
    if (this.store.toggle() === "needsTask") this.openNewTask();
  }
  openNewTask() { this.modals.newTask.open(); }
  openResume() { this.modals.resume.open(); }
  openEditTask(id) { this.modals.editTask.open(id); }

  /* ----------------- mémos (panneau latéral, tous écrans) ----------------- */
  openMemos(taskId = null) { this.memoPanel.open(taskId); this.header.render(); }
  closeMemos() { this.memoPanel.close(); this.header.render(); }
  toggleMemos() { this.memoPanel.isOpen ? this.closeMemos() : this.openMemos(); }

  /* ----------------- écrans (app / réglages / guide / outils) ----------------- */
  /**
   * Change d'écran. Le nouveau arrive à pleine encre et glisse de 8 px : depuis
   * la droite quand on ouvre une page, depuis la gauche quand on revient à
   * l'app — la grammaire des onglets. Un fondu partiel se lisait comme une latence.
   */
  showScreen(name) {
    const from = this.screen;
    this.screen = name;
    this.closeFill(); // ferme un éventuel popover de trou resté ouvert
    this.memoPanel?.close(); // le panneau ne suit pas d'un écran à l'autre
    el("appScreen").hidden = name !== "app";
    el("settingsScreen").hidden = name !== "settings";
    el("guideScreen").hidden = name !== "guide";
    el("toolsScreen").hidden = name !== "tools";
    el("settingsBtn").classList.toggle("active", name === "settings");
    el("helpBtn").classList.toggle("active", name === "guide");
    el("toolsBtn").classList.toggle("active", name === "tools");
    window.scrollTo({ top: 0, behavior: "instant" });
    this.render(); // rend les vues de l'écran qui vient d'être révélé
    if (from && from !== name) nudge([el(SCREEN_IDS[name])], name === "app" ? -1 : 1);
  }
  backToApp() { this.showScreen("app"); }
  toggleSettings() { this.showScreen(this.screen === "settings" ? "app" : "settings"); }
  toggleGuide() { this.showScreen(this.screen === "guide" ? "app" : "guide"); }
  toggleTools() { this.showScreen(this.screen === "tools" ? "app" : "tools"); }

  /** Termine (ferme) la tâche affichée au héros : active si en cours, sinon celle en pause. */
  finishActive() {
    const t = this.store.activeTask() ?? this.store.lastUsedTask();
    if (t) this.store.closeTask(t.id);
  }

  /* ----------------- thème ----------------- */
  setTheme(value) {
    this.store.updateSettings((s) => { s.theme = value; }); // persiste + re-render (ThemeView applique)
  }

  /* ----------------- navigation jour ----------------- */
  setViewDay(d) {
    const next = startOfDay(d);
    const dir = Math.sign(next.getTime() - this.viewDay.getTime());
    this.viewDay = next;
    this.render();
    if (dir) this.#daySwap(dir);
  }

  /**
   * Changement de jour : ce qui a changé de contenu (timeline, listes,
   * totaux) glisse de 8 px depuis le jour quitté — la veille arrive de la
   * gauche, le lendemain de la droite (`nudge`, le geste des onglets). Sans
   * lui, ‹ › remplace la page d'un coup et l'œil ne sait pas si quelque chose
   * s'est passé ; avec un fondu, le contenu paraissait en chargement. Il est
   * lisible dès la première image : c'est un geste qu'on répète au clavier.
   * WAAPI, pour qu'une flèche tenue enfoncée reparte proprement à chaque jour.
   */
  #daySwap(dir) {
    nudge(qsa("#timeline, #segTimeline, #taskList, #totalsGrid, #segBody").filter((n) => !n.closest("[hidden]")), dir);
  }
  shiftDay(n) { this.setViewDay(addDays(this.viewDay, n)); }
  goToday() { this.setViewDay(new Date()); }

  /* ----------------- navigation Stats ----------------- */
  /**
   * Grain de l'onglet Stats. La **date pointée ne bouge pas** : passer de la
   * semaine au mois montre le mois qui contient la semaine qu'on regardait, et
   * non le mois en cours — sinon changer d'échelle ferait perdre sa place.
   */
  setStatsGrain(grain) {
    if (this.statsGrain === grain) return;
    this.statsGrain = grain;
    this.render();
  }

  /** Période précédente / suivante, au grain courant. */
  shiftStatsPeriod(n) {
    // « Tout » n'a pas de voisine : ←/→ n'ont nulle part où aller.
    if (this.statsGrain === "all") return;
    const start = periodStart(this.statsGrain, new Date(this.statsRef));
    this.statsRef = stepPeriod(this.statsGrain, start, n).getTime();
    this.render();
  }

  /** Retour à la période en cours. */
  statsToday() {
    this.statsRef = Date.now();
    this.render();
  }

  /**
   * Depuis une colonne du graphique : aller à cette période. `grain` n'est
   * passé que depuis « Tout », dont les colonnes sont des mois, trimestres…
   */
  goToStatsPeriod(refMs, grain = null) {
    if (grain) this.statsGrain = grain;
    this.statsRef = refMs;
    this.render();
  }

  /** Le snapshot de la période affichée — un seul point d'entrée pour les 3 vues. */
  statsSnapshot() {
    return this.stats.snapshot(this.statsGrain, this.statsRef);
  }

  /* ----------------- saisie (semaine déclarée) ----------------- */
  /** La semaine affichée de l'onglet Saisie (cf. `Timesheet.week`). */
  timesheetWeek() {
    return this.timesheet.week(this.timesheetRef);
  }
  shiftTimesheetWeek(n) {
    // Pas au-delà de la semaine en cours : une semaine à venir ne propose rien
    // et ne se complète pas (§17) — les flèches du clavier butent comme le bouton.
    if (n > 0 && this.timesheetWeek().current) return;
    this.timesheetRef = addDays(new Date(this.timesheetRef), 7 * n).getTime();
    this.render();
  }
  timesheetToday() {
    this.timesheetRef = Date.now();
    this.render();
  }
  /**
   * Oublie les cases fixées d'un jour : il redevient entièrement une
   * proposition. Des cases déjà cochées « saisi » seraient recalculées — donc
   * peut-être plus ce qui est dans Jira : le toast le dit, et « Annuler » rend
   * les cases telles quelles (c'était un `confirm()`, cf. `undoable`).
   */
  recalcTimesheetDay(key) {
    const lines = this.store.timesheetDay(key) ?? [];
    const done = lines.some((l) => l.done);
    this.undoable(done ? "Jour recalculé — il contenait des cases cochées « saisi »" : "Jour recalculé",
      () => this.store.clearTimesheetDay(key));
  }

  /** Depuis « Tâches » : ouvre un jour ("YYYY-MM-DD") dans l'onglet Segments. */
  goToDaySegments(dayKey) {
    this.setViewDay(parseDateInput(dayKey));
    this.tabs.select("segments");
  }

  /* ----------------- segments (modale + survol croisé) ----------------- */
  /** Ouvre la modale de segment (création si segId absent, sinon édition). */
  openSegmentModal(segId = null) {
    if (!segId && this.store.tasks.length === 0) { this.openNewTask(); return; }
    this.modals.segment.open(segId);
  }

  /** Survol croisé timeline ⇄ tableau (onglet Segments) : met en évidence le
   *  bloc et la ligne du même segment. `segId` nul = retire la surbrillance. */
  highlightSegment(segId) {
    if (this._hlId === segId) return;
    this._hlId = segId;
    for (const e of qsa("#segTimeline .tl-seg.hl, #segBody tr.hl")) e.classList.remove("hl");
    if (!segId) return;
    const esc = window.CSS && CSS.escape ? CSS.escape(segId) : segId;
    document.querySelector(`#segTimeline .tl-seg[data-id="${esc}"]`)?.classList.add("hl");
    document.querySelector(`#segBody tr[data-seg-row="${esc}"]`)?.classList.add("hl");
  }

  /**
   * Survol croisé de l'onglet Journée : une tâche ⇄ tous ses segments. Même
   * mécanique que `highlightSegment`, à la maille de la tâche (la ligne du
   * tableau n'existe pas ici, la ligne de tâche oui).
   */
  highlightTask(taskId) {
    if (taskId === this._hlTask) return;
    this._hlTask = taskId;
    for (const e of qsa("#timeline .tl-seg.hl, #taskList .task-row.hl")) e.classList.remove("hl");
    if (!taskId) return;
    const esc = window.CSS && CSS.escape ? CSS.escape(taskId) : taskId;
    for (const e of qsa(`#timeline .tl-seg[data-task="${esc}"]`)) e.classList.add("hl");
    document.querySelector(`#taskList .task-row[data-task="${esc}"]`)?.classList.add("hl");
  }

  /* ----------------- timeline : redimensionnement & remplissage des trous ----------------- */
  /** Commit d'un redimensionnement par glisser : met à jour le bord déplacé. */
  resizeSegment(segId, side, date) {
    this.store.updateSegment(segId, side === "left" ? { start: toLocalISO(date) } : { end: toLocalISO(date) });
  }
  /** Ouvre le popover de remplissage pour le trou [gs, ge] (ms). */
  openFillForGap(gs, ge) { this.timelineView.openFill(gs, ge); }
  closeFill() { this.timelineView.closeFill(); }
  extendLeftIntoGap(segId, end) {
    this.store.updateSegment(segId, { end: toLocalISO(end) });
    this.toast.show("Segment prolongé");
  }
  extendRightIntoGap(segId, start) {
    this.store.updateSegment(segId, { start: toLocalISO(start) });
    this.toast.show("Segment prolongé");
  }
  /** Justifie un trou par un vide hors tâche (motif en clair, épinglé si demandé). */
  createOffInGap(label, start, end, pin = false) {
    this.store.addOffSegment({ reason: label, start, end, pin });
  }
  createSegmentInGap(taskId, start, end) {
    this.store.addSegment({ taskId, start, end });
    this.toast.show("Segment créé");
  }

  /* ----------------- suppressions annulables ----------------- */
  /**
   * LA façon de supprimer un élément (segment, tâche, mémo, motif, rappel,
   * exception d'horaire, case de la Saisie) : tout de suite, sans `confirm()`,
   * avec « Annuler » dans le toast — et Ctrl+Z tant que rien d'autre n'a
   * changé. Avant, certaines suppressions demandaient confirmation et
   * d'autres partaient d'un clic, sans retour possible. Seuls les effacements
   * de MASSE (tout effacer, vider, purger) gardent leur confirmation.
   *
   * L'annulation restaure un instantané complet (`Store.snapshot`) : elle n'a
   * de sens que si rien n'a bougé depuis — d'où la garde sur `store.rev`.
   * @param {string} message  ce qui vient d'être fait (« Segment supprimé »)
   * @param {() => any} mutate  la suppression, par une commande du Store
   */
  undoable(message, mutate) {
    const snap = this.store.snapshot();
    const res = mutate();
    const rev = this.store.rev;
    this.#undo = () => {
      this.#undo = null;
      if (this.store.rev !== rev) {
        this.toast.show("Trop tard pour annuler : d'autres changements ont suivi", { kind: "info" });
        return;
      }
      this.store.restore(snap);
      this.toast.show("Rétabli");
    };
    this.toast.show(message, { action: { label: "Annuler", run: () => this.#undo?.() } });
    return res;
  }

  /** Ctrl+Z : annule la dernière suppression, si elle est encore annulable. */
  undoLast() {
    if (this.#undo) this.#undo();
  }

  /* ----------------- presse-papier ----------------- */
  copy(value, btn) {
    copyText(value).then(() => {
      if (btn) {
        const old = btn.innerHTML;
        btn.classList.add("copied");
        btn.innerHTML = "✓ Copié";
        setTimeout(() => { btn.classList.remove("copied"); btn.innerHTML = old; }, 1100);
      }
      this.toast.show("Copié : " + value);
    });
  }

  /* ----------------- I/O ----------------- */
  exportJSON() {
    DataTransfer.exportJSON(this.store);
    this.store.markExported();
    this.toast.show("JSON exporté");
  }
  exportCSV() {
    DataTransfer.exportCSV(this.store, this.calc, this.formatter);
    this.toast.show("CSV exporté");
  }
  importJSON(file) {
    DataTransfer.readJSON(file)
      .then((raw) => {
        this.store.replaceAll(raw);
        this.viewDay = startOfDay(new Date());
        this.render();
        this.toast.show("Données importées");
      })
      .catch(() => this.toast.show("Import impossible : fichier invalide", { kind: "error" }));
  }
  resetAll() {
    if (!confirm("Tout effacer (tâches, segments, réglages) ? Pensez à exporter avant.")) return;
    this.store.reset();
    this.viewDay = startOfDay(new Date());
    this.toast.show("Données effacées");
  }
  clearEntries() {
    if (!confirm("Vider toutes les tâches, tous les segments et tous les mémos ? Les réglages sont conservés.")) return;
    this.store.clearEntries();
    this.viewDay = startOfDay(new Date());
    this.toast.show("Tâches et segments vidés (réglages conservés)");
  }
  purgeOld(days) {
    if (!confirm(`Supprimer les segments terminés il y a plus de ${days} jours ?`)) return;
    const n = this.store.purgeSegmentsOlderThan(days);
    this.toast.show(n ? `${n} segment(s) supprimé(s)` : "Aucun segment assez ancien", { kind: n ? "ok" : "info" });
  }

  /* ----------------- liaisons privées ----------------- */
  #bindIO() {
    el("exportJson").addEventListener("click", () => this.exportJSON());
    el("exportCsv").addEventListener("click", () => this.exportCSV());
    el("importJson").addEventListener("click", () => el("fileInput").click());
    el("fileInput").addEventListener("change", (e) => {
      if (e.target.files[0]) this.importJSON(e.target.files[0]);
      e.target.value = "";
    });
    el("resetAll").addEventListener("click", () => this.resetAll());
  }

  #bindNav() {
    el("settingsBtn").addEventListener("click", () => this.toggleSettings());
    el("helpBtn").addEventListener("click", () => this.toggleGuide());
    el("toolsBtn").addEventListener("click", () => this.toggleTools());
    el("settingsBack").addEventListener("click", () => this.backToApp());
    el("guideBack").addEventListener("click", () => this.backToApp());
    el("toolsBack").addEventListener("click", () => this.backToApp());
  }

  /**
   * Raccourcis, tous CONTEXTUELS : jamais dans un champ, jamais quand une
   * modale est ouverte (Espace sur un bouton de modale déclenchait Play), jamais
   * avec un modificateur (Alt+← est le retour du navigateur), jamais hors de
   * l'écran principal. ← → changent de jour là où le sélecteur de jour est
   * visible (Journée, Segments), de PÉRIODE sur Stats, de semaine sur Saisie, et ne font rien sur
   * Tâches — qui n'a ni jour ni période.
   */
  #bindKeyboard() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const open = Object.values(this.modals).filter((m) => m.isOpen);
        if (open.length) open.forEach((m) => m.close());   // avec leur mouvement de sortie
        else if (this.memoPanel.isOpen) this.closeMemos();
        else if (this.screen !== "app") this.backToApp();
        return;
      }
      const tag = (e.target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea" || e.target.isContentEditable) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        this.undoLast();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (qsa(".modal-backdrop.open").length) return;
      // Les mémos vivent sur tous les écrans : M aussi.
      if (e.key.toLowerCase() === "m") { e.preventDefault(); this.toggleMemos(); return; }
      if (this.screen !== "app") return; // raccourcis d'action désactivés hors de l'écran principal
      const k = e.key.toLowerCase();
      if (e.code === "Space") { e.preventDefault(); this.togglePlayStop(); }
      else if (k === "n") { e.preventDefault(); this.openNewTask(); }
      else if (k === "r") { e.preventDefault(); this.openResume(); }
      else if (k === "t") { e.preventDefault(); this.finishActive(); }
      else if (k === "s") { e.preventDefault(); this.openSegmentModal(); }
      else if (e.key === "ArrowLeft" && !el("dayHead").hidden) { e.preventDefault(); this.shiftDay(-1); }
      else if (e.key === "ArrowRight" && !el("dayHead").hidden) { e.preventDefault(); this.shiftDay(1); }
      // Sur Stats le sélecteur de jour est masqué : les flèches y sont libres,
      // et c'est la période qu'elles décalent.
      else if (e.key === "ArrowLeft" && this.tabs.active === "stats") { e.preventDefault(); this.shiftStatsPeriod(-1); }
      else if (e.key === "ArrowRight" && this.tabs.active === "stats") { e.preventDefault(); this.shiftStatsPeriod(1); }
      // Saisie : la semaine.
      else if (e.key === "ArrowLeft" && this.tabs.active === "saisie") { e.preventDefault(); this.shiftTimesheetWeek(-1); }
      else if (e.key === "ArrowRight" && this.tabs.active === "saisie") { e.preventDefault(); this.shiftTimesheetWeek(1); }
    });
  }

  #bindLifecycle() {
    // Premier geste de la session : les navigateurs refusent de démarrer un
    // AudioContext sans lui. On le débloque une fois pour toutes, sur n'importe
    // quel clic — pas sur l'interrupteur du son, qui pourrait n'être touché
    // qu'une seule fois, un jour, dans les réglages.
    // Après le relâché et hors du clic : créer l'AudioContext coûte une
    // trentaine de millisecondes, qui retardaient la réponse au premier clic.
    // Le geste reste valide quelques secondes pour le navigateur.
    document.addEventListener("pointerup", () => setTimeout(() => this.chime.unlock(), 150), { once: true });
    // Recalcul à la reprise (PC en veille, onglet rouvert) : durées dérivées des timestamps.
    window.addEventListener("focus", () => this.render());
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.render(); });
  }

  #onTick() {
    // Le titre d'abord, MÊME onglet caché : c'est là qu'on le lit (barre des
    // tâches, autre onglet). Le navigateur bride alors le battement à la minute,
    // ce qui tombe bien : le titre est à la minute.
    this.hero.updateTitle();
    if (document.hidden) return; // onglet caché : rien de visible, on n'anime rien
    if (!this.store.activeSegment()) return;
    this.hero.tick();
    this.dayTotal.tickValue(); // total du jour live (sans reconstruire le glyphe)
    // rafraîchissement léger périodique de la vue du jour courant
    if (sameDay(this.viewDay, new Date()) && (this.#ticksSinceRefresh += 1) >= 15) {
      this.#ticksSinceRefresh = 0;
      this.render();
    }
  }
}
