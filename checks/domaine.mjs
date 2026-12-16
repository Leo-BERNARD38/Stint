/**
 * Contrôles du DOMAINE, en Node ESM pur : ni DOM, ni IndexedDB. On teste les
 * règles (horaires, plages, formats, rappels), pas le rendu.
 *
 *   node checks/domaine.mjs
 */
import { Settings, mergeBlocks, blocksFromDay, dayFromBlocks, validateDay, offKey, normalizeOffLabel } from "../src/models/Settings.js";
import { Segment } from "../src/models/Segment.js";
import { StatsAggregator, periodStart, stepPeriod, allUnit } from "../src/services/StatsAggregator.js";
import { Store } from "../src/models/Store.js";
import { SCHEMA_VERSION } from "../src/core/constants.js";
import { TimeCalculator } from "../src/services/TimeCalculator.js";
import { Formatter } from "../src/services/Formatter.js";
import { Reminders } from "../src/ui/Reminders.js";
import { Memo, memoBucket, groupMemos } from "../src/models/Memo.js";
import { Timesheet } from "../src/services/Timesheet.js";
import { normalizeLines, toggleLine, setAllDone, releaseLine, addToLine, setLine } from "../src/models/TimesheetLines.js";
import { searchKey, matchesQuery } from "../src/utils/search.js";
import { countDays, eachDateKey, formatDateRange, formatSpan, parseDateInput, atTime, toLocalISO, fmtDateInput, parseDuration, formatDueDay } from "../src/utils/datetime.js";

let failed = 0, total = 0;
function ok(cond, label) {
  total++;
  if (!cond) { failed++; console.log("  ÉCHEC  " + label); }
}
function eq(got, want, label) {
  ok(JSON.stringify(got) === JSON.stringify(want),
     `${label} — attendu ${JSON.stringify(want)}, obtenu ${JSON.stringify(got)}`);
}
const fmtClockLocal = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
function section(name) { console.log("\n· " + name); }

/** Persistance simulée : l'API que `Store` attend, sans navigateur. */
function fakePersistence() {
  return {
    saved: null,
    loadSync() { return null; },
    async init() {},
    async loadFull() { return null; },
    save(full) { this.saved = full; },
    async clear() { this.saved = null; },
  };
}

/* ------------------------------------------------------------------ §1 */
section("baseBlocks : la pause, et la fusion des créneaux jointifs");
{
  const s = new Settings();
  eq(s.baseBlocks(), [["08:30", "12:30"], ["13:30", "17:00"]], "pause nominale : deux créneaux");

  eq(new Settings({ lunch: false }).baseBlocks(), [["08:30", "17:00"]], "sans pause : un créneau continu");

  // L'encodage v10 de « pas de pause » : deux bornes collées. La fusion doit le
  // rattraper, sinon on annonce une pause déjeuner qui n'existe pas.
  const v10 = new Settings({ lunchStart: "12:30", lunchEnd: "12:30" });
  ok(v10.lunch === false, "v10 aux bornes collées se relit en lunch:false");
  eq(v10.baseBlocks(), [["08:30", "17:00"]], "bornes collées : UN créneau, pas deux jointifs");

  eq(new Settings({ arrival: "18:00", departure: "17:00" }).baseBlocks(), [], "départ avant arrivée : rien");
  eq(new Settings({ lunchStart: "07:00", lunchEnd: "08:00" }).baseBlocks(), [["08:30", "17:00"]],
     "pause hors journée : ignorée, journée entière");

  eq(mergeBlocks([["13:30", "17:00"], ["08:30", "12:30"]]), [["08:30", "12:30"], ["13:30", "17:00"]],
     "mergeBlocks trie");
  eq(mergeBlocks([["08:30", "12:30"], ["12:30", "17:00"]]), [["08:30", "17:00"]], "mergeBlocks fusionne les jointifs");
  eq(mergeBlocks([["09:00", "09:00"], ["10:00", "09:00"]]), [], "mergeBlocks jette les créneaux vides ou inversés");

  const b = new Settings({ arrival: "07:00", departure: "22:00", lunchStart: "12:00", lunchEnd: "13:00" }).baseBlocks();
  ok(b.every((p, i) => i === 0 || p[0] > b[i - 1][1]), "invariant : créneaux disjoints et croissants");
}

/* ------------------------------------------------------------------ §2 */
section("invariant Jira : les unités ne doivent PAS bouger");
{
  const s = new Settings();
  const store = { settings: s };
  eq(s.scheduleMinutesPerDay(), 450, "défauts : 450 min");
  eq(new Formatter(store).effHoursPerDay(), 7.5, "défauts : 1d = 7,5 h");

  const sc = new Settings({ lunch: false });
  eq(sc.scheduleMinutesPerDay(), 510, "journée continue 08:30–17:00 : 510 min");
  eq(new Formatter({ settings: sc }).effHoursPerDay(), 8.5, "journée continue : 1d = 8,5 h");

  const collé = new Settings({ lunchStart: "12:30", lunchEnd: "12:30" });
  eq(collé.scheduleMinutesPerDay(), sc.scheduleMinutesPerDay(), "bornes collées ≡ lunch:false, à la minute près");

  // `scheduleMinutesPerDay` lit la BASE seule, volontairement : « une journée »
  // au sens Jira, pas « aujourd'hui ». Une année de congés ne bouge pas 1d.
  const avecConges = new Settings();
  avecConges.setDateRange("2026-08-10", "2026-08-21", []);
  eq(avecConges.scheduleMinutesPerDay(), 450, "les exceptions de date ne touchent pas l'unité Jira");
}

/* ------------------------------------------------------------------ §3 */
section("blocksFor : la précédence sur les 3 niveaux");
{
  const s = new Settings({ weekdayHours: { 5: [["08:30", "12:50"]] } });
  s.setDateHours("2026-08-14", []);                      // un vendredi
  eq(s.blocksFor(parseDateInput("2026-08-10")), [["08:30", "12:30"], ["13:30", "17:00"]], "lundi → base");
  eq(s.blocksFor(parseDateInput("2026-08-07")), [["08:30", "12:50"]], "vendredi → jour de semaine");
  eq(s.blocksFor(parseDateInput("2026-08-14")), [], "date > jour de semaine");
  eq(s.blocksFor(parseDateInput("2026-08-08")), [], "samedi → non travaillé");

  s.setDateHours("2026-08-15", [["09:00", "12:00"]]);    // un samedi
  eq(s.blocksFor(parseDateInput("2026-08-15")), [["09:00", "12:00"]], "date > workDays");

  eq(s.scheduleFor(parseDateInput("2026-08-14")), [["08:30", "12:50"]],
     "scheduleFor ignore le niveau date (c'est tout son intérêt)");
}

/* ------------------------------------------------------------------ §4 */
section("setDateRange : l'expansion d'une période");
{
  const mk = () => new Settings();
  eq(countDays("2026-03-25", "2026-03-31"), 7, "changement d'heure : 7 jours, pas 6 (Math.round)");
  eq(eachDateKey("2026-12-30", "2027-01-02").length, 4, "année à cheval");

  const a = mk();
  eq(a.setDateRange("2026-08-10", "2026-08-21", []), 10, "12 jours calendaires → 10 jours ouvrés écrits");
  ok(!a.dateHours["2026-08-15"], "le samedi n'est PAS écrit");

  const b = mk();
  eq(b.setDateRange("2026-08-28", "2026-09-03", []), 5, "mois à cheval");
  const c = mk();
  eq(c.setDateRange("2026-12-28", "2027-01-03", []), 5, "année à cheval");
  const d = mk();
  eq(d.setDateRange("2026-03-25", "2026-03-31", []), 5, "plage enjambant le changement d'heure");

  const e = mk();
  eq(e.setDateRange("2026-08-10", "", []), 1, "`to` vide = ce jour-là seulement");

  for (const [args, raison] of [
    [["2026-08-21", "2026-08-10"], "range"],
    [["2026-01-01", "2027-06-01"], "too-long"],
    [["2026-08-08", "2026-08-09"], "empty"],
    [["2026-8-1", ""], "invalid"],
  ]) {
    const s = mk();
    eq(s.setDateRange(args[0], args[1], []), raison, `refus « ${raison} »`);
    eq(Object.keys(s.dateHours).length, 0, `refus « ${raison} » : RIEN d'écrit`);
  }

  const f = mk();
  f.setDateRange("2026-08-10", "2026-08-11", [["09:00", "17:00"]]);
  f.dateHours["2026-08-10"][0][0] = "10:00";
  eq(f.dateHours["2026-08-11"][0][0], "09:00", "copie par clé : pas d'aliasing entre les dates");

  const g = mk();
  g.setDateRange("2026-08-10", "2026-08-21", []);
  eq(g.setDateRange("2026-08-10", "2026-08-21", null), 12, "blocks null : la plage est retirée");
  eq(Object.keys(g.dateHours).length, 0, "plus rien après retrait");
}

/* ------------------------------------------------------------------ §5 */
section("dateGroups : le regroupement à l'affichage");
{
  const s = new Settings();
  s.setDateRange("2026-08-10", "2026-08-21", []);
  let g = s.dateGroups();
  eq(g.length, 1, "deux semaines de congés = UNE ligne (les week-ends sont enjambés)");
  eq([g[0].from, g[0].to, g[0].keys.length], ["2026-08-10", "2026-08-21", 10], "bornes et contenu du groupe");

  s.setDateRange("2026-08-14", "", [["09:00", "12:00"]]);
  eq(s.dateGroups().length, 3, "un planning différent au milieu coupe en trois");

  s.setDateRange("2026-08-14", "", null);
  g = s.dateGroups();
  eq(g.length, 2, "un jour travaillé SANS exception au milieu coupe aussi");
  eq([g[0].to, g[1].from], ["2026-08-13", "2026-08-17"], "bornes des deux morceaux");

  const solo = new Settings();
  solo.setDateRange("2026-08-12", "", []);
  eq(solo.dateGroups()[0].from === solo.dateGroups()[0].to, true, "date isolée : groupe d'un jour");

  const all = new Settings();
  all.setDateRange("2026-08-10", "2026-08-21", []);
  eq(all.dateGroups().flatMap((x) => x.keys), Object.keys(all.dateHours).sort(),
     "aller-retour : les groupes couvrent exactement les clés stockées");

  eq(formatDateRange("2026-08-10", "2026-08-21"), "du lun. 10 au ven. 21 août 2026", "libellé d'une période");
  eq(formatDateRange("2026-08-10", "2026-08-10"), "lun. 10 août 2026", "libellé d'un jour seul");
  // Un seul libellé de période (Saisie et Stats écrivaient « déc. » et « déc »).
  eq(formatSpan(new Date(2026, 11, 7), new Date(2026, 11, 13)), "7 – 13 déc. 2026", "formatSpan : même mois, l'abréviation garde son point");
  eq(formatSpan(new Date(2026, 8, 28), new Date(2026, 9, 4)), "28 sept. – 4 oct. 2026", "formatSpan : deux mois");
  eq(formatSpan(new Date(2026, 11, 28), new Date(2027, 0, 3)), "28 déc. 2026 – 3 janv. 2027", "formatSpan : deux années");
}

/* ------------------------------------------------------------------ §6 */
section("modification partielle d'une période");
{
  const s = new Settings();
  s.setDateRange("2026-08-10", "2026-08-21", []);
  const keys = s.dateGroups()[0].keys;
  eq(s.setDateRange("2026-08-10", "2026-08-14", [], { replacing: keys }), 5, "rétrécie à une semaine");
  const g = s.dateGroups();
  eq(g.length, 1, "toujours UNE période après rétrécissement");
  eq([g[0].from, g[0].to], ["2026-08-10", "2026-08-14"], "la période a bien rétréci, elle ne s'est pas dédoublée");

  const t = new Settings();
  t.setDateRange("2026-08-10", "2026-08-14", []);
  const k2 = t.dateGroups()[0].keys;
  t.setDateRange("2026-08-10", "2026-08-21", [], { replacing: k2 });
  eq(t.dateGroups()[0].to, "2026-08-21", "et elle s'étend aussi");
}

/* ------------------------------------------------------------------ §7 */
section("validation : une raison par cause");
{
  const jour = { worked: true, arrival: "09:00", departure: "17:00", lunch: true, lunchStart: "12:00", lunchEnd: "13:00" };
  eq(validateDay(jour), null, "journée valide");
  eq(validateDay({ ...jour, worked: false }), null, "jour non travaillé : rien à valider");
  eq(validateDay({ ...jour, arrival: "" }), "invalid", "heure absente");
  eq(validateDay({ ...jour, departure: "08:00" }), "order", "départ avant arrivée");
  eq(validateDay({ ...jour, lunchEnd: "11:00" }), "lunch-order", "fin de pause avant son début");
  eq(validateDay({ ...jour, lunchStart: "08:00" }), "lunch-outside", "pause hors de la journée");

  eq(blocksFromDay(jour), [["09:00", "12:00"], ["13:00", "17:00"]], "saisie → créneaux");
  eq(blocksFromDay({ ...jour, lunch: false }), [["09:00", "17:00"]], "sans pause → un créneau");
  const back = dayFromBlocks([["08:00", "10:00"], ["10:30", "12:00"], ["14:00", "17:00"]]);
  ok(back.extra === true, "3 créneaux : `extra` signale la perte à venir");
  eq([back.arrival, back.departure, back.lunchStart, back.lunchEnd], ["08:00", "17:00", "12:00", "14:00"],
     "3 créneaux : le plus grand trou devient la pause");

  // Régression : les trois raisons d'`addBreak`, le motif qu'on recopie.
  const s = new Settings();
  eq(s.addBreak({ time: "nope" }), "invalid", "addBreak : invalid");
  s.addBreak({ label: "Café", time: "10:00" });
  eq(s.addBreak({ label: "Thé", time: "10:00" }), "duplicate", "addBreak : duplicate");
}

/* ------------------------------------------------------------------ §8 */
section("migration v10 → v11 (Store, persistance simulée)");
{
  const brut = {
    version: 10,
    settings: { arrival: "08:30", lunchStart: "12:30", lunchEnd: "12:30", departure: "17:00" },
    tasks: [], segments: [], meta: {},
  };
  const store = new Store(fakePersistence());
  store.hydrate(JSON.parse(JSON.stringify(brut)));
  ok(store.settings.lunch === false, "v10 aux bornes collées → lunch:false");
  eq(store.version, SCHEMA_VERSION, "version réécrite au format courant");

  const store2 = new Store(fakePersistence());
  store2.hydrate({ ...brut, settings: { ...brut.settings, lunchEnd: "13:30" } });
  ok(store2.settings.lunch === true, "v10 normal → lunch:true");

  const store3 = new Store(fakePersistence());
  store3.hydrate(store.toJSON());
  ok(store3.settings.lunch === false, "ré-hydratation idempotente");
}

/* ------------------------------------------------------------------ §9 */
section("non-régression : TimeCalculator et Reminders");
{
  const jour = parseDateInput("2026-08-10");
  const continu = new Settings({ lunch: false });
  const store = { settings: continu, segments: [], segmentsForDay: () => [], taskById: () => null };
  const calc = new TimeCalculator(store);
  eq(calc.plannedMsForDay(jour), (17 * 60 + 0 - (8 * 60 + 30)) * 60000, "journée continue : planifié = départ − arrivée");
  eq(calc.workRangesForDay(jour).length, 1, "journée continue : une seule plage");
  eq(calc.gapsForDay(jour).length, 1, "journée continue sans segment : UN trou, pas deux");

  const avecPause = new TimeCalculator({ ...store, settings: new Settings() });
  eq(avecPause.gapsForDay(jour).length, 2, "avec pause : deux trous, de part et d'autre du déjeuner");

  // La pause déjeuner est le trou entre deux créneaux : sans pause, pas de rappel.
  const rem = new Reminders({
    store: { settings: continu }, calc, notifier: null, toast: null,
  });
  const kinds = (s) => rem.occurrencesFor(jour).map((o) => o.kind);
  continu.reminders.lunch = true;
  continu.reminders.dayEnd = true;
  eq(kinds(), ["dayEnd"], "journée continue : aucun rappel « déjeuner » fantôme");

  const s2 = new Settings();
  s2.reminders.lunch = true;
  s2.reminders.dayEnd = true;
  const rem2 = new Reminders({ store: { settings: s2 }, calc: new TimeCalculator({ ...store, settings: s2 }) });
  eq(rem2.occurrencesFor(jour).map((o) => o.kind), ["lunch", "dayEnd"], "avec pause : les deux rappels");
  eq(rem2.occurrencesFor(jour)[0].at, atTime(jour, "12:30").getTime(), "le déjeuner tombe au début du trou");
}

/* ----------------------------------------------------------------- §10 */
section("seuils du chrono : micro-pauses fusionnées, segments courts jetés (v12)");
{
  const ago = (ms) => toLocalISO(new Date(Date.now() - ms));
  const fresh = (segments = {}) => {
    const store = new Store(fakePersistence());
    store.hydrate({ version: 12, settings: { segments }, tasks: [], segments: [], meta: {} });
    return store;
  };

  // Défauts et bornes.
  const d = fresh();
  eq(d.settings.segments, { mergeGapMin: 2, minMin: 1 }, "v11 → v12 : défauts fournis");
  eq(fresh({ mergeGapMin: -5, minMin: 999 }).settings.segments, { mergeGapMin: 0, minMin: 15 },
     "valeurs absurdes ramenées dans les bornes");
  const back = new Store(fakePersistence());
  back.hydrate(fresh({ mergeGapMin: 7, minMin: 3 }).toJSON());
  eq(back.settings.segments, { mergeGapMin: 7, minMin: 3 }, "round-trip toJSON idempotent");

  // Un segment de 30 s mis en pause est jeté.
  const a = fresh();
  const t = a.startNew({ name: "A", type: "dev" });
  a.segments[0].start = ago(30_000);
  a.pause();
  eq(a.segments.length, 0, "pause sous la minute : le segment est jeté");
  ok(!a.activeSegment(), "…et plus rien ne tourne");

  // Seuil à 0 : tout est gardé.
  const z = fresh({ minMin: 0 });
  z.startNew({ name: "Z", type: "dev" });
  z.segments[0].start = ago(5_000);
  z.pause();
  eq(z.segments.length, 1, "minMin = 0 : un segment de 5 s est conservé");
  ok(!z.segments[0].isRunning, "…et il est bien fermé");

  // Terminer une tâche sur un segment court : jeté, mais la tâche est terminée.
  const c = fresh();
  const tc = c.startNew({ name: "C", type: "dev" });
  c.segments[0].start = ago(10_000);
  c.closeTask(tc.id);
  eq(c.segments.length, 0, "Terminer sur un segment court : jeté");
  ok(c.taskById(tc.id).done === true, "…mais la tâche est terminée");

  // Fusion : reprise à 60 s → même segment rouvert ; à 3 min → un second.
  const m = fresh();
  const tm = m.startNew({ name: "M", type: "dev" });
  m.segments[0].start = ago(20 * 60_000);
  m.pause();
  const id0 = m.segments[0].id;
  m.segments[0].end = ago(60_000);
  m.resume(tm.id);
  eq(m.segments.length, 1, "reprise à 60 s : aucun segment ajouté");
  ok(m.segments[0].id === id0 && m.segments[0].isRunning, "…le segment est rouvert");
  m.segments[0].start = ago(30 * 60_000);
  m.pause();
  m.segments[0].end = ago(3 * 60_000);
  m.resume(tm.id);
  eq(m.segments.length, 2, "reprise à 3 min : un second segment");

  const n = fresh({ mergeGapMin: 0 });
  const tn = n.startNew({ name: "N", type: "dev" });
  n.segments[0].start = ago(20 * 60_000);
  n.pause();
  n.segments[0].end = ago(10_000);
  n.resume(tn.id);
  eq(n.segments.length, 2, "mergeGapMin = 0 : jamais de fusion, même à 10 s");

  // Un segment jeté n'est plus « le dernier » : c'est celui d'avant qui compte.
  const p = fresh();
  const tp = p.startNew({ name: "P", type: "dev" });
  p.segments[0].start = ago(20 * 60_000);
  p.pause();
  p.segments[0].end = ago(90_000);
  p.resume(tp.id);                   // rouvre (90 s ≤ 2 min)
  eq(p.segments.length, 1, "reprise à 90 s : rouvert");
  const other = p.startNew({ name: "Q", type: "support" });   // ferme P (long), démarre Q
  p.segments.at(-1).start = ago(20_000);
  p.resume(tp.id);                   // Q (20 s) est jeté, P rouvert : son écart est nul
  eq(p.segments.length, 1, "bascule corrigée dans la foulée : Q jeté, P rouvert");
  ok(p.segments[0].taskId === tp.id && p.segments[0].isRunning, "…et c'est bien P qui tourne");
  ok(p.taskById(other.id) != null, "la tâche Q, elle, existe toujours");
}

/* ----------------------------------------------------------------- §11 */
section("fusionner / couper un segment");
{
  const iso = (h, m = 0) => toLocalISO(new Date(2026, 7, 10, h, m));
  const fresh = () => {
    const store = new Store(fakePersistence());
    store.hydrate({ version: 12, settings: { segments: { minMin: 0, mergeGapMin: 0 } },
      tasks: [{ id: "tA", name: "A", type: "dev", color: "#000" }, { id: "tB", name: "B", type: "dev", color: "#000" }],
      segments: [], meta: {} });
    return store;
  };
  const add = (store, taskId, s, e, raw = false) => {
    store.addSegment({ taskId, start: new Date(2026, 7, 10, ...s), end: e ? new Date(2026, 7, 10, ...e) : null, raw });
    return store.segments.at(-1).id;
  };

  // Fusion nominale : même tâche, adjacents (l'écart est absorbé), raw de A.
  const m = fresh();
  const a = add(m, "tA", [9, 0], [10, 0], true);
  const b = add(m, "tA", [10, 15], [11, 0]);
  eq(m.canMerge(a, b), null, "même tâche, rien entre : fusion possible");
  eq(m.mergeSegments(b, a), "merged", "ordre des ids indifférent");
  eq(m.segments.length, 1, "un seul segment après fusion");
  eq([m.segments[0].start, m.segments[0].end, m.segments[0].raw], [iso(9), iso(11), true],
     "[A.start, B.end], raw de A");

  // Refus : tâches différentes, tiers intercalé, ids inconnus.
  const r = fresh();
  const ra = add(r, "tA", [9, 0], [10, 0]);
  const rb = add(r, "tB", [10, 0], [11, 0]);
  eq(r.canMerge(ra, rb), "task", "tâches différentes : refusé");
  eq(r.mergeSegments(ra, rb), "task", "mergeSegments rend la même raison");
  eq(r.segments.length, 2, "…et ne touche à rien");
  const rc = add(r, "tA", [11, 0], [12, 0]);
  eq(r.canMerge(ra, rc), "blocked", "un segment s'intercale : refusé");
  eq(r.canMerge(ra, "nope"), "missing", "id inconnu : missing");
  eq(r.canMerge(ra, ra), "missing", "un segment avec lui-même : missing");

  // Fusion avec un segment en cours : le résultat court.
  const run = fresh();
  const ua = add(run, "tA", [9, 0], [10, 0]);
  run.segments.push(new (run.segments[0].constructor)({ id: "live", taskId: "tA", start: iso(10, 5), end: null }));
  eq(run.mergeSegments(ua, "live"), "merged", "fusion avec le segment en cours");
  ok(run.segments.length === 1 && run.segments[0].isRunning && run.segments[0].id === ua,
     "…A garde son id et tourne");
  eq(run.canMerge("nope2", ua), "missing", "après fusion, B n'existe plus");

  // Coupe : deux segments jointifs, même tâche, même raw, ids distincts.
  const c = fresh();
  const ca = add(c, "tA", [9, 0], [11, 0], true);
  const newId = c.splitSegment(ca, new Date(2026, 7, 10, 10, 0).getTime());
  ok(typeof newId === "string" && newId !== ca, "splitSegment rend l'id du nouveau");
  eq(c.segments.map((s) => [s.start, s.end, s.taskId, s.raw]),
     [[iso(9), iso(10), "tA", true], [iso(10), iso(11), "tA", true]], "deux moitiés jointives");
  eq(c.splitSegment(ca, new Date(2026, 7, 10, 9, 0).getTime()), "outside", "coupe au début : outside");
  eq(c.splitSegment(ca, new Date(2026, 7, 10, 12, 0).getTime()), "outside", "coupe après la fin : outside");
  eq(c.splitSegment("nope", 0), "missing", "coupe d'un inconnu : missing");
  // Coupe puis fusion = identité.
  eq(c.mergeSegments(ca, newId), "merged", "recoller les deux moitiés");
  eq([c.segments.length, c.segments[0].start, c.segments[0].end], [1, iso(9), iso(11)], "coupe ∘ fusion = identité");

  // Coupe d'un segment en cours : la moitié droite tourne.
  const l = fresh();
  l.segments.push(new (m.segments[0].constructor)({ id: "live2", taskId: "tA", start: toLocalISO(new Date(Date.now() - 3_600_000)), end: null }));
  const rid = l.splitSegment("live2", Date.now() - 1_800_000);
  ok(typeof rid === "string", "coupe d'un segment en cours acceptée");
  ok(!l.segments[0].isRunning && l.segments[1].isRunning && l.segments[1].id === rid,
     "…la gauche est fermée, la droite tourne");
  eq(l.activeSegment()?.id, rid, "activeSegment() est la moitié droite");

  // Voisins : toutes tâches confondues, par début.
  const v = fresh();
  const v1 = add(v, "tA", [9, 0], [10, 0]);
  const v2 = add(v, "tB", [10, 0], [11, 0]);
  const v3 = add(v, "tA", [11, 0], [12, 0]);
  eq([v.neighbours(v2).prev?.id, v.neighbours(v2).next?.id], [v1, v3], "neighbours : prev/next");
  eq([v.neighbours(v1).prev, v.neighbours(v3).next], [null, null], "neighbours : bords");
}

/* ----------------------------------------------------------------- §12 */
section("vides justifiés (hors tâche, v13)");
{
  // Réglages : épinglés, normalisation, raisons.
  const s = new Settings();
  eq(s.offReasons, ["Pause", "Réunion", "Discussion"], "trois motifs épinglés par défaut");
  eq(offKey("  Pause  "), "pause", "offKey : trim + minuscules");
  eq(normalizeOffLabel("  Dentiste   du   matin "), "Dentiste du matin", "normalizeOffLabel replie les espaces");
  eq(s.addOffReason("   "), "invalid", "addOffReason : vide → invalid");
  eq(s.addOffReason("pause"), "duplicate", "addOffReason : « pause » ≡ « Pause » → duplicate");
  eq(s.addOffReason("Dentiste"), "Dentiste", "addOffReason : rend le libellé normalisé");
  ok(s.isPinnedOff("DENTISTE"), "isPinnedOff insensible à la casse");
  s.removeOffReason("dentiste");
  ok(!s.isPinnedOff("Dentiste"), "removeOffReason par clé");
  for (let i = 0; i < 20; i++) s.addOffReason("Motif " + i);
  eq(s.offReasons.length, 12, "la liste est bornée à 12");
  eq(s.addOffReason("Encore"), "full", "…et refuse au-delà : full");
  eq(new Settings({ offReasons: [] }).offReasons, [], "une liste vidée reste vide (pas de retour aux défauts)");
  eq(new Settings({ offReasons: ["a", "A", " a "] }).offReasons, ["a"], "les doublons de clé sont fusionnés à l'hydratation");
  eq(new Settings(s.toJSON()).offReasons, s.offReasons, "round-trip toJSON");

  // Modèle : une tâche OU un motif.
  ok(Segment.fromJSON({ id: "x", taskId: "t1", start: "2026-08-10T09:00:00" }).isOff === false, "sans reason : une tâche");
  const off = Segment.fromJSON({ id: "y", taskId: "t1", reason: " Pause ", start: "2026-08-10T09:00:00", end: "2026-08-10T09:30:00" });
  ok(off.isOff && off.taskId === null && off.reason === "Pause", "avec reason : hors tâche, taskId nul, libellé trimé");
  eq(Segment.fromJSON({ id: "z", taskId: "t1", reason: "", start: "2026-08-10T09:00:00" }).isOff, false, "reason vide = tâche");

  // Store : addOffSegment, invariant, dernière tâche, fusion, coupe.
  const store = new Store(fakePersistence());
  store.hydrate({ version: 13, settings: { segments: { minMin: 0, mergeGapMin: 0 } },
    tasks: [{ id: "tA", name: "A", type: "dev", color: "#000" }], segments: [], meta: {} });
  const at = (h, m = 0) => new Date(2026, 7, 10, h, m);
  store.addSegment({ taskId: "tA", start: at(8, 30), end: at(12, 30) });
  eq(store.addOffSegment({ reason: "  ", start: at(13, 30), end: at(14) }), "invalid", "addOffSegment : motif vide refusé");
  eq(store.addOffSegment({ reason: "Dentiste", start: at(13, 30) }), "invalid", "addOffSegment : fin obligatoire");
  const o1 = store.addOffSegment({ reason: "Dentiste", start: at(13, 30), end: at(14) });
  ok(typeof o1 === "string", "addOffSegment rend l'id");
  ok(!store.settings.isPinnedOff("Dentiste"), "sans pin : pas épinglé");
  store.addOffSegment({ reason: "Veille techno", start: at(16), end: at(16, 30), pin: true });
  ok(store.settings.isPinnedOff("veille techno"), "pin: true épingle dans le même commit");
  store.addOffSegment({ reason: "PAUSE", start: at(16, 30), end: at(16, 45), pin: true });
  eq(store.settings.offReasons.filter((r) => offKey(r) === "pause").length, 1, "pin d'un doublon : ignoré, pas dédoublé");
  eq(store.lastUsedTask()?.id, "tA", "lastUsedTask ignore les hors tâche");
  store.updateSegment(o1, { taskId: "tA" });
  ok(store.segments.find((x) => x.id === o1).isOff, "updateSegment : taskId ignoré sur un hors tâche");
  store.updateSegment(o1, { reason: "" });
  eq(store.segments.find((x) => x.id === o1).reason, "Dentiste", "updateSegment : motif vide ignoré");
  store.updateSegment(o1, { reason: " dentiste " });
  eq(store.segments.find((x) => x.id === o1).reason, "dentiste", "updateSegment : motif normalisé");
  store.updateSegment(store.segments[0].id, { reason: "Pause" });
  ok(!store.segments[0].isOff, "updateSegment : reason ignoré sur une tâche");
  eq(store.canMerge(store.segments[0].id, o1), "task", "fusion tâche + hors tâche : refusée");
  const o2 = store.addOffSegment({ reason: "pause", start: at(16, 45), end: at(17) });
  const oPause = store.segments.find((x) => x.reason === "PAUSE").id;
  eq(store.mergeSegments(oPause, o2), "merged", "deux hors tâche « PAUSE »/« pause » : fusionnés");
  const half = store.splitSegment(o1, at(13, 45).getTime());
  eq(store.segments.find((x) => x.id === half).reason, "dentiste", "splitSegment recopie le motif");
  eq(store.mergeSegments(o1, half), "merged", "…et se recolle");

  // Calculs du jour : total / byTask sans le hors tâche, off à part, trous, couverture.
  const calc = new TimeCalculator(store);
  const day = at(0);
  const t = calc.totalsForDay(day);
  eq(t.total, 4 * 3_600_000, "total = 4 h de tâche (le hors tâche n'y est pas)");
  eq([...t.byTask.keys()], ["tA"], "byTask ne contient que la tâche");
  eq(t.off.total, 90 * 60_000, "off.total = 30 + 30 + 30 min");
  eq([...t.off.byReason.values()].map((r) => [r.label, r.ms / 60000]), [["dentiste", 30], ["Veille techno", 30], ["PAUSE", 30]],
     "off.byReason regroupe par clé, première graphie");
  // « PAUSE »/« pause » 16:30–17:00 fusionné en un seul : dans byReason aussi.
  eq(t.off.byReason.get("pause")?.ms, 30 * 60_000, "…et « pause » vaut 30 min en une entrée");
  eq(calc.gapsForDay(day).map(([a, b]) => [new Date(a).getHours() + ":" + new Date(a).getMinutes(), new Date(b).getHours() + ":" + new Date(b).getMinutes()]),
     [["14:0", "16:0"]], "un seul trou reste : 14:00 → 16:00 (les vides justifiés ne sont plus des trous)");
  eq(calc.coverageForDay(day), { workedMs: 4 * 3_600_000, offMs: 90 * 60_000, plannedMs: 450 * 60_000 },
     "coverageForDay : 4 h tracées, 1:30 hors tâche, 7:30 planifiées");
  ok(!calc.totalsForDay(day, true).off.byReason.has("nope") && calc.totalsForDay(day, true).off, "totalsForDay(rounded) transmet off");

  // Agrégats : kpi.offMs, couverture incluant le hors tâche, byTask sans lui.
  const nowDay = new Date();
  const s2 = new Store(fakePersistence());
  s2.hydrate({ version: 13, settings: { segments: { minMin: 0 } },
    tasks: [{ id: "tA", name: "A", type: "dev", color: "#000" }], segments: [], meta: {} });
  const y = new Date(nowDay); y.setDate(y.getDate() - 1);
  const yd = (h, m = 0) => { const d = new Date(y); d.setHours(h, m, 0, 0); return d; };
  s2.hydrate({ ...s2.toJSON(), settings: { ...s2.settings.toJSON(), workDays: [1, 2, 3, 4, 5, 6, 7] } });
  s2.addSegment({ taskId: "tA", start: yd(8, 30), end: yd(12, 30) });
  s2.addOffSegment({ reason: "Dentiste", start: yd(13, 30), end: yd(14) });
  s2.addOffSegment({ reason: "dentiste", start: yd(14), end: yd(14, 30) });
  const agg = new StatsAggregator(s2, new TimeCalculator(s2));
  const snapY = agg.snapshot("month", y.getTime()); // le mois contenant la veille
  const k = snapY.kpi;
  eq(k.total, 4 * 3_600_000, "kpi.total sans le hors tâche");
  eq(k.offMs, 60 * 60_000, "kpi.offMs = 1 h");
  eq(k.offByReason.map((r) => [r.key, r.ms / 60000]), [["dentiste", 60]], "kpi.offByReason : une entrée par clé");
  ok(Math.abs(k.coveragePct - (5 * 3_600_000 / k.scheduledMs) * 100) < 1e-6, "coveragePct inclut le hors tâche");
  ok(snapY.byTask.every((r) => r.task?.id === "tA"), "byTask des Stats sans le hors tâche");

  // Migration v12 → v13 : additive et idempotente.
  const m = new Store(fakePersistence());
  m.hydrate({ version: 12, settings: {}, tasks: [], segments: [{ id: "s1", taskId: "tX", start: "2026-08-10T09:00:00", end: "2026-08-10T10:00:00" }], meta: {} });
  ok(!m.segments[0].isOff && m.segments[0].taskId === "tX", "v12 : un segment sans reason reste une tâche");
  eq(m.settings.offReasons.length, 3, "v12 : motifs épinglés par défaut");
  const m2 = new Store(fakePersistence());
  m2.hydrate(m.toJSON());
  eq(m2.toJSON().segments, m.toJSON().segments, "ré-hydratation idempotente");
}

/* ----------------------------------------------------------------- §13 */
section("mémos (v14)");
{
  const store = new Store(fakePersistence());
  store.hydrate({ version: 14, settings: {}, tasks: [{ id: "tA", name: "A", type: "dev", color: "#000" }], segments: [], meta: {} });
  eq(store.memos, [], "v13 → v14 : memos vaut []");
  eq(store.addMemo({ text: "   " }), "invalid", "addMemo : texte vide → invalid");
  const g = store.addMemo({ text: "Relancer Paul" });
  ok(g && g.taskId === null, "mémo général : taskId nul");
  const a = store.addMemo({ text: "Écrire le test", taskId: "tA" });
  eq(a.taskId, "tA", "mémo rattaché à une tâche");
  const orphan = store.addMemo({ text: "Vers nulle part", taskId: "tZ" });
  eq(orphan.taskId, null, "tâche inconnue → mémo général");
  eq(store.openMemos().map((m) => m.text), ["Vers nulle part", "Écrire le test", "Relancer Paul"], "ouverts : les plus récents en haut");
  store.toggleMemo(orphan.id);
  eq(store.allMemos().map((m) => m.text), ["Écrire le test", "Relancer Paul", "Vers nulle part"], "les faits passent en bas");
  eq(store.openMemos().length, 2, "openMemos ignore les faits");
  eq(store.openMemoCountFor("tA"), 1, "openMemoCountFor");
  eq(store.memosFor("tA").map((m) => m.id), [a.id], "memosFor(tâche)");
  eq(store.memosFor(null).length, 2, "memosFor(null) = les généraux");
  store.updateMemo(a.id, { text: "  " });
  eq(store.memos.find((m) => m.id === a.id).text, "Écrire le test", "updateMemo : texte vide ignoré");
  store.updateMemo(a.id, { text: "x".repeat(500) });
  eq(store.memos.find((m) => m.id === a.id).text.length, 200, "updateMemo : texte borné à 200");
  const back = new Store(fakePersistence());
  back.hydrate(store.toJSON());
  eq(back.toJSON().memos, store.toJSON().memos, "round-trip JSON");
  const imp = new Store(fakePersistence());
  imp.hydrate({ version: 14, settings: {}, tasks: [], segments: [], memos: [{ id: "m1", text: "Seul", taskId: "tGone" }], meta: {} });
  eq(imp.memos[0].taskId, null, "import : un taskId inconnu est normalisé à null");
  store.deleteTask("tA");
  eq(store.memos.map((m) => m.text).sort(), ["Relancer Paul", "Vers nulle part"], "deleteTask emporte ses mémos");
  store.deleteMemo(g.id);
  eq(store.memos.length, 1, "deleteMemo");
  store.clearEntries();
  eq(store.memos, [], "clearEntries vide les mémos");
}

/* ---------------------------------------------------------------- §13 b */
section("mémos datés (v20)");
{
  const store = new Store(fakePersistence());
  store.hydrate({ version: 19, settings: {}, tasks: [], segments: [], memos: [{ id: "m1", text: "Ancien", taskId: null }], meta: {} });
  eq([store.memos[0].due, store.memos[0].at], [null, null], "v19 → v20 : un mémo d'avant n'a pas de date");
  eq(store.toJSON().version, 20, "version réécrite au format courant");
  const m = store.addMemo({ text: "Revue V2", due: "2026-12-23", at: "14:00" });
  eq([m.due, m.at], ["2026-12-23", "14:00"], "addMemo : jour et heure");
  eq(store.addMemo({ text: "Heure seule", at: "09:00" }).at, null, "une heure sans jour est retirée");
  const bad = store.addMemo({ text: "Mal formé", due: "23/12", at: "25:00" });
  eq([bad.due, bad.at], [null, null], "formats invalides → pas de date");
  store.updateMemo(m.id, { at: "9h" });
  eq(m.at, null, "updateMemo : heure mal formée → retirée");
  store.updateMemo(m.id, { at: "09:30" });
  store.updateMemo(m.id, { due: null });
  eq([m.due, m.at], [null, null], "retirer le jour retire l'heure");
  store.updateMemo(m.id, { due: "2026-12-23", at: "14:00" });
  const back = new Store(fakePersistence());
  back.hydrate(store.toJSON());
  eq(back.memos.find((x) => x.id === m.id).toJSON(), m.toJSON(), "round-trip JSON avec échéance");

  const now = new Date(2026, 11, 16, 10, 0);   // mercredi 16 déc. 2026, 10:00
  const mk = (id, due, at = null) => new Memo({ id, text: id, due, at });
  eq(memoBucket(mk("a", null), now), "none", "sans date");
  eq(memoBucket(mk("a", "2026-12-15"), now), "late", "jour passé → en retard");
  eq(memoBucket(mk("a", "2026-12-16"), now), "today", "jour seul aujourd'hui : pas en retard de la journée");
  eq(memoBucket(mk("a", "2026-12-16", "09:59"), now), "late", "heure du jour dépassée → en retard");
  eq(memoBucket(mk("a", "2026-12-16", "10:30"), now), "today", "heure à venir → aujourd'hui");
  eq(memoBucket(mk("a", "2026-12-17"), now), "later", "demain → à venir");
  const groups = groupMemos([mk("n", null), mk("t2", "2026-12-16", "15:00"), mk("l", "2026-12-10"),
    mk("t1", "2026-12-16"), mk("u", "2026-12-20"), mk("u0", "2026-12-17", "08:00")], now);
  eq(groups.map((g) => [g.key, g.memos.map((x) => x.id)]),
    [["late", ["l"]], ["today", ["t1", "t2"]], ["later", ["u0", "u"]], ["none", ["n"]]],
    "groupes dans l'ordre, échéances croissantes, jour seul avant les heures");
  store.addMemo({ text: "Hier", due: "2026-12-15" });
  eq(store.lateMemoCount(now), 1, "lateMemoCount : les ouverts en retard");
  store.toggleMemo(store.memos.at(-1).id);
  eq(store.lateMemoCount(now), 0, "un mémo fait n'est plus en retard");

  eq(formatDueDay("2026-12-16", now), "Aujourd'hui", "formatDueDay : aujourd'hui");
  eq(formatDueDay("2026-12-17", now), "Demain", "formatDueDay : demain");
  eq(formatDueDay("2026-12-21", now), "Lundi", "formatDueDay : jour de la semaine qui vient");
  eq(formatDueDay("2026-12-23", now), "23 déc.", "formatDueDay : au-delà, date courte");
  eq(formatDueDay("2027-01-05", now), "5 janv. 2027", "formatDueDay : autre année");

  // Rappels : à l'heure, ou à l'arrivée du jour (premier créneau résolu).
  const s = new Settings({ arrival: "08:30", departure: "17:00", lunch: true, lunchStart: "12:30", lunchEnd: "13:30" });
  const memos = [mk("seul", "2026-12-16"), mk("heure", "2026-12-16", "14:00"), mk("demain", "2026-12-17")];
  memos.push(new Memo({ id: "fait", text: "fait", due: "2026-12-16", done: true }));
  const rem = new Reminders({ store: { settings: s, memos }, calc: new TimeCalculator({ settings: s, segments: [], tasks: [] }) });
  const occ = rem.occurrencesFor(now).filter((o) => o.kind === "memo");
  eq(occ.map((o) => [o.id, fmtClockLocal(o.at), o.timed]), [["seul", "08:30", false], ["heure", "14:00", true]],
    "rappels de mémo : jour seul à l'arrivée, heure à l'heure ; ni demain ni les faits");
  const sat = new Date(2026, 11, 19, 10, 0);
  memos.push(mk("samedi", "2026-12-19"));
  eq(rem.occurrencesFor(sat).filter((o) => o.kind === "memo").map((o) => fmtClockLocal(o.at)), ["08:30"],
    "jour non travaillé : le jour seul sonne à l'arrivée de base");
}

/* ----------------------------------------------------------------- §14 */
section("Stats calendaires (période, historique, découpage)");
{
  const at = (y, m, d) => new Date(y, m, d);

  // --- bornes de période : que du calendrier, jamais d'arithmétique en ms ---
  eq(fmtDateInput(periodStart("week", at(2026, 8, 10))), "2026-09-07", "semaine : le lundi ISO");
  eq(fmtDateInput(periodStart("week", at(2026, 8, 7))), "2026-09-07", "un lundi est son propre début de semaine");
  eq(fmtDateInput(periodStart("week", at(2026, 8, 13))), "2026-09-07", "dimanche : toujours la même semaine");
  eq(fmtDateInput(periodStart("month", at(2026, 8, 10))), "2026-09-01", "mois");
  eq(fmtDateInput(periodStart("quarter", at(2026, 8, 10))), "2026-07-01", "trimestre : T3 commence en juillet");
  eq(fmtDateInput(periodStart("quarter", at(2026, 0, 31))), "2026-01-01", "trimestre : T1");
  eq(fmtDateInput(periodStart("year", at(2026, 11, 31))), "2026-01-01", "année");

  // Un pas de mois ne déborde jamais : on part du 1er, pas d'un 31.
  eq(fmtDateInput(stepPeriod("month", at(2026, 0, 1), 1)), "2026-02-01", "janvier + 1 mois = février");
  eq(fmtDateInput(stepPeriod("month", at(2024, 1, 1), 1)), "2024-03-01", "février bissextile + 1 mois = mars");
  eq(fmtDateInput(stepPeriod("month", at(2026, 0, 1), -1)), "2025-12-01", "janvier - 1 mois = décembre de l'an d'avant");
  eq(fmtDateInput(stepPeriod("quarter", at(2026, 9, 1), 1)), "2027-01-01", "T4 + 1 = T1 de l'année suivante");
  eq(fmtDateInput(stepPeriod("year", at(2026, 0, 1), -3)), "2023-01-01", "année - 3");

  // Passage à l'heure d'été (Europe) : une semaine fait 7 jours, pas 7×24 h.
  // Sous TZ=Europe/Paris, le 29 mars 2026 ne dure que 23 h : un `+= DAY_MS`
  // ferait dériver la borne. Cf. CLAUDE.md §11.
  eq(fmtDateInput(stepPeriod("week", at(2026, 2, 23), 1)), "2026-03-30", "semaine suivante à cheval sur le changement d'heure");
  eq(fmtDateInput(stepPeriod("month", at(2026, 2, 1), 1)), "2026-04-01", "mars + 1 mois, malgré ses 30 jours et 23 h");
  ok(stepPeriod("quarter", at(2026, 0, 1), 1).getHours() === 0, "un pas de période reste à minuit local");

  // --- agrégats sur un mois entièrement écoulé ---
  const store = new Store(fakePersistence());
  store.hydrate({
    version: 14,
    settings: {
      workDays: [1, 2, 3, 4, 5, 6, 7], arrival: "09:00", departure: "17:00", lunch: false,
      segments: { minMin: 0, mergeGapMin: 0 },
    },
    tasks: [
      { id: "tA", name: "MOD-1", type: "dev", color: "#000" },
      { id: "tB", name: "MOD-2", type: "support", color: "#111" },
    ],
    segments: [], meta: {},
  });
  const H = 3_600_000;
  const now = new Date();
  // Un mois franchement passé : tous ses jours sont écoulés, donc
  // `scheduledMs` y vaut la journée planifiée entière (8 h × nb de jours).
  const anchor = new Date(now.getFullYear(), now.getMonth() - 6, 1);
  const D = (day, h, mn = 0) => {
    const d = new Date(anchor); d.setDate(day); d.setHours(h, mn, 0, 0); return d;
  };
  store.addSegment({ taskId: "tA", start: D(2, 9), end: D(2, 12) });          // 3 h
  store.addOffSegment({ reason: "Réunion", start: D(2, 13), end: D(2, 14) }); // 1 h hors tâche
  store.addSegment({ taskId: "tB", start: D(3, 10), end: D(3, 16) });          // 6 h
  store.addSegment({ taskId: "tA", start: D(4, 8), end: D(4, 22), raw: true }); // brut, déborde

  const agg = new StatsAggregator(store, new TimeCalculator(store));
  const ref = anchor.getTime();
  const snap = agg.snapshot("month", ref);
  const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();

  eq(snap.days.length, daysInMonth, "une entrée par jour du mois");
  eq(snap.range.prevLabel, agg.range("month", stepPeriod("month", anchor, -1).getTime()).label,
     "la période précédente est de même nature (le mois d'avant)");
  ok(snap.range.current === false, "un mois passé n'est pas la période courante");

  // Additivité : c'est la propriété qui fonde l'agrégateur.
  eq(snap.days.reduce((a, d) => a + d.ms, 0), snap.kpi.total, "Σ days.ms = kpi.total");
  const subs = snap.subPeriods();
  eq(subs.reduce((a, s) => a + s.ms, 0), snap.kpi.total, "Σ subPeriods.ms = kpi.total");
  eq(subs.reduce((a, s) => a + s.offMs, 0), snap.kpi.offMs, "Σ subPeriods.offMs = kpi.offMs");
  ok(subs.every((s) => s.unit === "week"), "un mois se découpe en semaines");
  ok(subs.length >= 4 && subs.length <= 6, "4 à 6 semaines touchent un mois");
  eq(snap.byTask.reduce((a, r) => a + r.ms, 0), snap.kpi.total, "Σ byTask = kpi.total (le hors tâche en est exclu)");

  // Le temps NON TRACÉ : ce que ni une tâche ni un motif ne couvre.
  eq(snap.kpi.total, (3 + 6 + 14) * H, "kpi.total : 3 h + 6 h + 14 h de brut");
  eq(snap.kpi.offMs, 1 * H, "kpi.offMs : la réunion");
  eq(snap.kpi.scheduledMs, daysInMonth * 8 * H, "scheduledMs : 8 h par jour, tous écoulés");
  const d2 = snap.days.find((d) => d.date.getDate() === 2);
  const d4 = snap.days.find((d) => d.date.getDate() === 4);
  const d5 = snap.days.find((d) => d.date.getDate() === 5);
  eq(d2.untrackedMs, 4 * H, "jour tracé à moitié : 8 h - 3 h - 1 h = 4 h non tracées");
  eq(d5.untrackedMs, 8 * H, "jour vide : toute la journée est non tracée");
  eq(d4.untrackedMs, 0, "un segment brut qui déborde des horaires ne rend pas le non-tracé négatif");
  eq(snap.kpi.untrackedMs, snap.days.reduce((a, d) => a + d.untrackedMs, 0),
     "kpi.untrackedMs se somme par jour, jamais sur les totaux");
  eq(snap.kpi.untrackedMs, (daysInMonth - 3) * 8 * H + 4 * H + 2 * H,
     "non tracé : les jours vides, plus les restes des jours 2 et 3");

  // --- historique de contexte ---
  const hist = snap.history(12);
  eq(hist.length, 12, "history(12) rend 12 périodes");
  ok(hist[11].current === true && hist.slice(0, 11).every((h) => !h.current),
     "la période courante est la dernière, et la seule");
  eq(hist[11].ms, snap.kpi.total, "la dernière tranche de l'historique = la période affichée");
  ok(hist.every((h, i) => i === 0 || h.start === hist[i - 1].end), "les tranches sont contiguës");
  eq(fmtDateInput(new Date(hist[0].start)), fmtDateInput(stepPeriod("month", anchor, -11)),
     "la plus ancienne est 11 périodes en arrière");

  // --- grain semaine : le découpage suit ---
  const wsnap = agg.snapshot("week", D(2, 12).getTime());
  eq(wsnap.days.length, 7, "une semaine fait 7 jours");
  eq(wsnap.subPeriods().length, 7, "une semaine se découpe en jours");
  ok(wsnap.subPeriods().every((s) => s.unit === "day"), "…en jours, pas en semaines");
  eq(wsnap.subPeriods().reduce((a, s) => a + s.ms, 0), wsnap.kpi.total, "Σ jours = total de la semaine");

  // --- grain trimestre et année : découpage en mois ---
  const qsnap = agg.snapshot("quarter", ref);
  eq(qsnap.subPeriods().length, 3, "un trimestre se découpe en 3 mois");
  ok(qsnap.kpi.total >= snap.kpi.total, "le trimestre contient le mois");
  eq(agg.snapshot("year", ref).subPeriods().length, 12, "une année se découpe en 12 mois");

  // --- le manque se MESURE (géométrie), il ne se déduit pas ---
  {
    const g = new Store(fakePersistence());
    g.hydrate({ version: 14, settings: {
      workDays: [1, 2, 3, 4, 5, 6, 7], arrival: "09:00", departure: "17:00", lunch: false,
      segments: { minMin: 0, mergeGapMin: 0 },
    }, tasks: [{ id: "tA", name: "A", type: "dev", color: "#000" }], segments: [], meta: {} });
    const gd = (day, h, mn = 0) => { const d = new Date(anchor); d.setDate(day); d.setHours(h, mn, 0, 0); return d; };
    // Deux segments qui se CHEVAUCHENT : 4 h comptées, mais seulement 3 h couvertes.
    g.addSegment({ taskId: "tA", start: gd(10, 9), end: gd(10, 11) });
    g.addSegment({ taskId: "tA", start: gd(10, 10), end: gd(10, 12) });
    const gcalc = new TimeCalculator(g);
    const gagg = new StatsAggregator(g, gcalc);
    const gday = gagg.snapshot("month", anchor.getTime()).days.find((d) => d.date.getDate() === 10);
    eq(gday.ms, 4 * H, "chevauchement : le temps compté reste additif (4 h)");
    eq(gday.untrackedMs, 5 * H, "…mais le non-tracé est géométrique : 8 h - 3 h couvertes = 5 h");
    ok(gday.ms + gday.untrackedMs !== gday.scheduledMs,
       "une soustraction `horaire - compté` aurait menti ici — c'est pourquoi on mesure");

    // Pas de seuil de 5 min : ce que la timeline ignore, la couverture le compte.
    const t = new Store(fakePersistence());
    t.hydrate({ ...g.toJSON(), segments: [] });
    t.addSegment({ taskId: "tA", start: gd(11, 9), end: gd(11, 12, 58) });
    t.addSegment({ taskId: "tA", start: gd(11, 13), end: gd(11, 17) });
    const tday = new StatsAggregator(t, new TimeCalculator(t))
      .snapshot("month", anchor.getTime()).days.find((d) => d.date.getDate() === 11);
    eq(tday.untrackedMs, 2 * 60_000, "un trou de 2 min compte dans le non-tracé…");
    eq(new TimeCalculator(t).gapsForDay(gd(11, 12)).length, 0, "…alors que la timeline l'ignore (seuil 5 min)");
  }

  // --- bornes de jour : `addDays`, jamais `+ DAY_MS` ---
  {
    // Le 25 octobre 2026 dure 25 h en Europe : `dayStart + DAY_MS` y tombait à
    // 23:00 du MÊME jour, et la dernière heure n'appartenait plus à aucun jour.
    const dst = new Store(fakePersistence());
    dst.hydrate({ version: 14, settings: {
      workDays: [1, 2, 3, 4, 5, 6, 7], arrival: "09:00", departure: "17:00", lunch: false,
      segments: { minMin: 0, mergeGapMin: 0 },
    }, tasks: [{ id: "tA", name: "A", type: "dev", color: "#000" }], segments: [], meta: {} });
    const late = (h, mn) => { const d = new Date(2026, 9, 25); d.setHours(h, mn, 0, 0); return d; };
    dst.addSegment({ taskId: "tA", start: late(23, 0), end: late(23, 59), raw: true });
    const dcalc = new TimeCalculator(dst);
    const dsnap = new StatsAggregator(dst, dcalc).snapshot("month", new Date(2026, 9, 15).getTime());
    eq(dsnap.days.length, 31, "octobre 2026 : 31 jours, malgré ses 25 h le 25");
    eq(dsnap.days.reduce((a, d) => a + d.ms, 0), dcalc.segmentMs(dst.segments[0], -Infinity, Infinity),
       "un segment de la 25ᵉ heure n'est ni perdu ni compté deux fois");
  }

  // --- mémoïsation : deux appels au même (grain, ref, rev) rendent le même objet ---
  ok(agg.snapshot("month", ref) === agg.snapshot("month", ref), "snapshot mémoïsé");
  ok(agg.snapshot("month", ref).subPeriods() === agg.snapshot("month", ref).subPeriods(),
     "subPeriods mémoïsé sur le snapshot");
  // …et un ref ailleurs dans la même période tombe sur le même cache.
  ok(agg.snapshot("month", D(17, 11).getTime()) === agg.snapshot("month", ref),
     "la clé de cache est le début de période, pas la date pointée");
  store.addSegment({ taskId: "tA", start: D(6, 9), end: D(6, 10) });
  ok(agg.snapshot("month", ref).kpi.total === (3 + 6 + 14 + 1) * H, "une mutation invalide le cache");
}

/* ----------------------------------------------------------------- §15 */
section("saisie lissée : blocs par type, réserve, cases fixées (v15, v18)");
{
  // Semaine du lundi 21 au dimanche 27 septembre 2026. Horaires larges et
  // continus : on teste la saisie, pas le rognage.
  const D = (day, h, mn = 0) => new Date(2026, 8, day, h, mn, 0, 0);
  const mk = (extra = {}) => {
    const st = new Store(fakePersistence());
    st.hydrate({ version: 14, settings: {
      workDays: [1, 2, 3, 4, 5], arrival: "07:00", departure: "20:00", lunch: false,
      segments: { minMin: 0, mergeGapMin: 0 },
      jira: { auto: false, hoursPerDay: 7, daysPerWeek: 5 }, ...extra,
    }, tasks: [
      { id: "tA", name: "MOD-1", type: "dev", color: "#000" },
      { id: "tB", name: "MOD-2", type: "dev", color: "#000" },
      { id: "tS", name: "SUP-1", type: "support", color: "#000" },
      { id: "tR", name: "Réunion", type: "autre", color: "#000" },
    ], segments: [], meta: {} });
    return st;
  };
  const seg = (st, id, day, h, mn, dur) => {
    const a = D(day, h, mn);
    st.addSegment({ taskId: id, start: a, end: new Date(a.getTime() + dur * 60000) });
  };
  const SUN = D(27, 12).getTime();
  const plan = (st, now = SUN) => new Timesheet(st, new TimeCalculator(st)).week(D(23, 12).getTime(), now);
  const linesOf = (day) => day.lines.map((l) => [l.taskId, l.min]);
  // Le geste du soir : RÉDUIRE une case à la main (le reste part en réserve).
  const cut = (st, day, taskId, min) => st.setTimesheetDay(day.key, setLine(day.pins, taskId, min));

  // --- réglages : défauts, bornes, migration v14 ---
  const st0 = mk();
  eq(st0.settings.timesheet, { steps: { dev: 30, support: 15, autre: 15 } }, "v14 → défauts de la saisie");
  eq(new Settings({ timesheet: { dayMin: 480, steps: {} } }).toJSON().timesheet, { steps: { dev: 30, support: 15, autre: 15 } },
     "v15 → v16 : l'ancien dayMin n'est plus réécrit");

  // --- une seule journée : la cible de la saisie EST le « 1d » Jira ---
  {
    const manual = new Settings({ jira: { auto: false, hoursPerDay: 7, daysPerWeek: 5 } });
    eq(manual.jiraDayMinutes(), 420, "manuel : 1d = 7 h");
    eq(new Formatter({ settings: manual }).effHoursPerDay(), 7, "le Formatter lit la même source");
    eq(new Formatter({ settings: manual }).jira(420), "1d", "…donc 7 h déclarées se copient « 1d », comme dans Jira");
    const auto = new Settings(); // auto : la base 08:30–17:00 moins 1 h de pause
    eq(auto.jiraDayMinutes(), 450, "auto : 1d = la journée de base (7 h 30)");
    const st = new Store(fakePersistence());
    st.hydrate({ version: 15, settings: { timesheet: { dayMin: 480 } }, tasks: [], segments: [], meta: {} });
    eq(new Timesheet(st, new TimeCalculator(st)).dayTarget(), 450, "cible de la saisie = 1d, l'ancien dayMin est ignoré");
  }
  eq(new Settings({ timesheet: { steps: { dev: 7, support: 60 } } }).timesheet.steps,
     { dev: 30, support: 60, autre: 15 }, "bloc hors liste → défaut du type");
  eq(st0.version, SCHEMA_VERSION, "version réécrite au format courant");

  // --- l'exemple de l'utilisateur : 4 × 7 h 30 puis un vendredi de 4 h 10 ---
  {
    const st = mk();
    for (const d of [21, 22, 23, 24]) seg(st, "tA", d, 8, 0, 450);
    seg(st, "tA", 25, 8, 0, 250);
    const raw = plan(st);
    eq(raw.days.map((d) => d.declared).slice(0, 4), [450, 450, 450, 450], "rien n'est coupé d'office : 7 h 30 proposées…");
    eq(raw.days.map((d) => d.over).slice(0, 4), [30, 30, 30, 30], "…en dépassement de 30 min, à réduire à la main");
    eq(raw.totals.over, 120, "dépassement de la semaine");
    // Chaque soir, on ramène soi-même à 7 h : 30 min de A partent en réserve.
    for (let i = 0; i < 4; i++) cut(st, plan(st).days[i], "tA", 420);
    const w = plan(st);
    eq(w.label, "S39", "semaine ISO 39");
    eq(w.days.map((d) => d.declared), [420, 420, 420, 420, 360, 0, 0], "7 h par jour, le vendredi puise dans la réserve");
    eq(w.totals.over, 0, "plus de dépassement");
    eq(w.days.map((d) => d.gap).slice(0, 5), [0, 0, 0, 0, 60], "vendredi : 1 h reste à compléter à la main");
    eq(w.totals.target, 2100, "cible 35 h");
    eq(w.totals.real, 2040, "pointé 34 h 10, arrondi comme Journée : 34 h (vendredi 4 h 10 → 4 h)");
    eq(w.reserve, [], "10 min de miettes : pas un bloc, la réserve n'en dit rien");
    eq(w.days.slice(5).map((d) => d.visible), [false, false], "week-end vide masqué");
  }

  // --- blocs par type, arrondis vers le bas, ordre du jour puis réserve ---
  {
    const st = mk();
    seg(st, "tA", 21, 8, 0, 190);   // 3 h 10 dev
    seg(st, "tS", 21, 11, 10, 140); // 2 h 20 support
    seg(st, "tB", 21, 13, 30, 120); // 2 h dev
    seg(st, "tS", 22, 8, 0, 435);   // mardi : 7 h 15 de support
    eq(linesOf(plan(st).days[0]), [["tA", 180], ["tS", 135], ["tB", 120]], "lundi : blocs de 30 / 15, tout le pointé (7 h 15)");
    cut(st, plan(st).days[0], "tB", 90);   // lundi soir : on choisit de couper B
    cut(st, plan(st).days[1], "tS", 420);  // mardi soir : S ramené à 7 h
    const w = plan(st);
    eq(w.days[0].gap, 15, "lundi : un quart d'heure à compléter");
    eq(linesOf(w.days[1]), [["tS", 420]], "mardi : réduit à la main");
    // Mercredi, passé et vide, puise dans la réserve : le bloc entier de B et
    // un quart d'heure de S ; les miettes (A 10, S 5) ne font plus de bloc.
    // B attend depuis lundi, S depuis mardi : l'ancienneté décide.
    eq(linesOf(w.days[2]), [["tB", 30], ["tS", 15]], "mercredi vide : la réserve, par blocs entiers, la plus ancienne d'abord");
    eq(w.reserve, [], "restent des miettes (A 10, S 5) : sous le bloc, invisibles");
    const w2 = plan(st, D(22, 18).getTime());
    eq(w2.reserve, [{ taskId: "tB", min: 30 }, { taskId: "tS", min: 15 }],
       "réserve au mardi soir : des blocs entiers, par ancienneté (B lundi, S mardi)");
    ok(w.days.every((d) => d.lines.every((l) => l.min % (l.taskId === "tS" ? 15 : 30) === 0)),
       "toute ligne proposée est un multiple du bloc de son type");
  }

  // --- la réserve se déclare sur un jour qui manque ---
  {
    const st = mk();
    seg(st, "tA", 21, 8, 0, 480);  // lundi 8 h
    seg(st, "tS", 22, 8, 0, 360);  // mardi 6 h de support
    cut(st, plan(st).days[0], "tA", 420);
    const w = plan(st);
    eq(linesOf(w.days[1]), [["tS", 360], ["tA", 60]], "mardi : 6 h du jour + 1 h de réserve dev");
    eq(w.totals.reserve, 0, "réserve soldée");
  }

  // --- hors tâche exclu, congés, jours à venir ---
  {
    const st = mk({ dateHours: { "2026-09-23": [] } });
    seg(st, "tA", 21, 8, 0, 420);
    st.addOffSegment({ reason: "Pause", start: D(21, 15, 0), end: D(21, 16, 0) });
    const w = plan(st, D(22, 12).getTime());
    eq(w.days[0].real, 420, "le hors tâche ne compte pas dans le réel");
    ok(w.days[2].leave && w.days[2].target === 0, "mercredi en congé : cible 0");
    eq(w.totals.target, 4 * 420, "cible de la semaine : 28 h avec un jour de congé");
    ok(w.days[3].future && w.days[3].lines.length === 0, "jeudi à venir : aucune proposition");
    ok(w.days[1].today, "mardi est aujourd'hui");
  }

  // --- cases fixées : stockées, la réserve en tient compte ---
  {
    const st = mk();
    seg(st, "tA", 21, 8, 0, 450);
    seg(st, "tA", 22, 8, 0, 450);
    eq(st.setTimesheetDay("2026-09-21", [{ taskId: "tA", min: 480, done: true }]), "2026-09-21", "fixer une case");
    const w = plan(st);
    ok(w.days[0].touched && w.days[0].done === 480, "lundi retouché, saisi");
    eq(linesOf(w.days[1]), [["tA", 420]], "mardi : l'avance de lundi est reprise sur la cagnotte");
    eq(w.totals.reserve, 0, "plus rien en réserve");
    // Une case RETIRÉE (min 0) : la tâche n'est pas déclarée ce jour-là.
    st.setTimesheetDay("2026-09-22", setLine([], "tA", 0));
    eq(plan(st).days[1].declared, 0, "mardi : A retirée, rien de déclaré");
    eq(plan(st, D(22, 18).getTime()).reserve, [{ taskId: "tA", min: 420 }], "…et son réel attend en réserve");
    eq(linesOf(plan(st).days[2]), [["tA", 420]], "…que le mercredi reprend");
    st.clearTimesheetDay("2026-09-22");
    ok(!plan(st).days[1].touched, "oublier les retouches rend le jour à la proposition");
    st.setTimesheetDay("2026-09-22", []);
    eq(st.timesheetDay("2026-09-22"), null, "aucune case fixée : le jour n'est pas stocké");
    eq(st.setTimesheetDay("21/09", []), "invalid", "clé mal formée refusée");

    // Cascade et persistance.
    st.setTimesheetDay("2026-09-22", [{ taskId: "tA", min: 60 }, { taskId: "tS", min: 30 }, { taskId: "zz", min: 30 }]);
    eq(st.timesheetDay("2026-09-22").map((l) => l.taskId), ["tA", "tS"], "tâche inconnue écartée");
    st.deleteTask("tS");
    eq(st.timesheetDay("2026-09-22").map((l) => l.taskId), ["tA"], "supprimer une tâche emporte ses cases");
    const back = new Store(fakePersistence());
    back.hydrate(JSON.parse(JSON.stringify(st.toJSON())));
    eq(back.timesheet, st.timesheet, "aller-retour JSON");
    back.hydrate({ ...st.toJSON(), tasks: [] });
    eq(back.timesheet["2026-09-21"], undefined, "import sans la tâche : case écartée, jour libéré");
    st.clearEntries();
    eq(st.timesheet, {}, "clearEntries vide la saisie");
  }

  // --- LE BUG : retoucher une case à midi ne gèle plus la journée ---
  {
    const st = mk();
    const ts = new Timesheet(st, new TimeCalculator(st));
    const today = (h) => ts.week(D(23, 12).getTime(), D(23, h).getTime()).days[2];
    seg(st, "tA", 23, 8, 0, 180);  // mercredi matin : 3 h de A
    seg(st, "tS", 23, 11, 0, 60);  // 1 h de support
    const noon = today(12);
    eq(linesOf(noon), [["tA", 180], ["tS", 60]], "midi : la proposition suit le pointage");
    // À midi on coche A (déjà loggué) et on fixe S à 0:45.
    st.setTimesheetDay(noon.key, toggleLine(noon.pins, noon.lines, "tA"));
    const n2 = today(12);
    st.setTimesheetDay(n2.key, setLine(n2.pins, "tS", 45));
    // L'après-midi : 2 h de B, puis 30 min de plus sur A.
    seg(st, "tB", 23, 13, 0, 120);
    seg(st, "tA", 23, 15, 0, 30);
    const eve = ts.week(D(23, 12).getTime(), D(23, 18).getTime());
    eq(linesOf(eve.days[2]), [["tA", 180], ["tS", 45], ["tB", 120]],
       "le soir : B, pointé APRÈS les retouches, est déclaré le jour même");
    ok(eve.days[2].lines.find((l) => l.taskId === "tB").pinned === false, "…en case proposée");
    eq(eve.days[2].gap, 75, "il manque encore 1 h 15 : rien ne part en réserve pour rien");
    eq(eve.reserve, [{ taskId: "tA", min: 30 }, { taskId: "tS", min: 15 }],
       "seul part en réserve ce qui dépasse une case fixée (A cochée, S fixée)");
    // Décocher une case SEULEMENT cochée la rend à la proposition…
    const d = eve.days[2];
    const un = toggleLine(d.pins, d.lines, "tA");
    ok(!un.some((p) => p.taskId === "tA"), "décocher une case cochée : elle redevient proposée");
    // …décocher une case choisie à la main garde sa durée.
    const fixedDone = toggleLine(d.pins, d.lines, "tS");
    eq(toggleLine(fixedDone, d.lines, "tS").find((p) => p.taskId === "tS"),
       { taskId: "tS", min: 45, done: false, set: true }, "décocher une case fixée : sa durée reste");
    eq(releaseLine(d.pins, "tS").map((p) => p.taskId), ["tA"], "« Recalculer » une case la rend au pointage");
  }

  // --- v17 → v18 : un jour figé d'avant ne bouge pas ---
  {
    const st = new Store(fakePersistence());
    const iso = (day, h) => `2026-09-${day}T${String(h).padStart(2, "0")}:00:00`;
    st.hydrate({ version: 17, settings: {
      workDays: [1, 2, 3, 4, 5], arrival: "07:00", departure: "20:00", lunch: false,
      jira: { auto: false, hoursPerDay: 7, daysPerWeek: 5 },
    }, tasks: [
      { id: "tA", name: "MOD-1", type: "dev", color: "#000" },
      { id: "tB", name: "MOD-2", type: "dev", color: "#000" },
    ], segments: [
      { id: "s1", taskId: "tA", start: iso(21, 8), end: iso(21, 12) },
      { id: "s2", taskId: "tB", start: iso(21, 13), end: iso(21, 16) },
    ], timesheet: { "2026-09-21": [{ taskId: "tA", min: 240, done: true }] }, meta: {} });
    eq(st.timesheetDay("2026-09-21"), [
      { taskId: "tA", min: 240, done: true, set: true },
      { taskId: "tB", min: 0, done: false, set: true },
    ], "la tâche absente d'un ancien jour figé y devient retirée");
    eq(linesOf(new Timesheet(st, new TimeCalculator(st)).week(D(21, 12).getTime(), D(21, 18).getTime()).days[0]),
       [["tA", 240]], "…donc le lundi déclare exactement ce qu'il déclarait");
  }

  // --- la Saisie part du pointé ARRONDI de Journée : aucune miette cachée ---
  {
    const st = mk();
    seg(st, "tA", 21, 8, 0, 430);  // dev 7 h 10 → 7 h dans Journée
    seg(st, "tA", 22, 8, 0, 440);  // dev 7 h 20 → 7 h 30 dans Journée
    seg(st, "tR", 22, 16, 0, 28);  // autre 28 min → 0:30 (le GENERIC du mardi)
    const calc = new TimeCalculator(st);
    const ts = new Timesheet(st, calc);
    const at = (d) => ts.week(D(23, 12).getTime(), D(d, 18).getTime());
    eq(at(21).days[0].real, calc.totalsForDay(D(21, 12), true).total / 60000, "pointé du jour = total arrondi de Journée");
    eq(at(21).reserve, [], "lundi : 7 h 10 → 7 h, rien en réserve");
    eq(at(22).days[1].real, 450 + 30, "mardi : 7 h 30 + 0:30, comme Journée");
    eq(at(22).days[1].declared, 480, "…proposé en entier : 1 h de dépassement");
    const tue = at(22).days[1];
    st.setTimesheetDay(tue.key, setLine(setLine(tue.pins, "tA", 420), "tR", 0));
    eq(at(22).reserve, [{ taskId: "tA", min: 30 }, { taskId: "tR", min: 30 }],
       "mardi soir : 1 h en réserve, en blocs visibles — la tâche de 28 min n'a pas disparu");
    ok(at(22).reserve.every((r) => r.min % ts.stepFor(r.taskId) === 0), "toute réserve est un multiple du bloc");
  }

  // --- privilégier une tâche : fixer la durée d'une case ---
  {
    const st = mk();
    seg(st, "tA", 21, 8, 0, 300); // 5 h de A
    seg(st, "tB", 21, 13, 0, 180); // 3 h de B : 1 h déborde
    const ts = new Timesheet(st, new TimeCalculator(st));
    const mon = ts.week(D(21, 12).getTime(), D(21, 18).getTime()).days[0];
    eq(linesOf(mon), [["tA", 300], ["tB", 180]], "proposition : tout le pointé, 1 h de dépassement");
    ok(mon.over === 60, "…à réduire à la main");
    // On préfère déclarer toute la B aujourd'hui : A cède une heure.
    st.setTimesheetDay(mon.key, setLine(setLine(mon.pins, "tA", 240), "tB", 180));
    const w = ts.week(D(21, 12).getTime(), D(21, 18).getTime());
    eq(linesOf(w.days[0]), [["tA", 240], ["tB", 180]], "le choix est tenu (cases fixées)");
    eq(w.reserve, [{ taskId: "tA", min: 60 }], "c'est A qui attend en réserve");
  }

  // --- UN arrondi : Journée et Saisie lisent les mêmes blocs par type ---
  {
    const st = mk({ rounding: "1h" }); // l'ancien pas unique (≤ v16) : ignoré
    seg(st, "tA", 21, 8, 0, 70);   // dev 1 h 10 → 1 h (au plus proche, bloc 30)
    seg(st, "tS", 21, 10, 0, 50);  // support 50 → 0:45 (bloc 15)
    seg(st, "tR", 21, 11, 0, 8);   // autre 8 min → 0:15 (au plus proche : 8 ≥ 7,5)
    const r = new TimeCalculator(st).totalsForDay(D(21, 12), true);
    eq([r.byTask.get("tA"), r.byTask.get("tS"), r.byTask.get("tR")].map((ms) => ms / 60000), [60, 45, 15],
       "Journée arrondie : au bloc du type, au plus proche");
    eq(r.total / 60000, 120, "le total est la somme des tâches arrondies");
    ok(!("rounding" in st.settings.toJSON()), "v16 → v17 : l'ancien pas unique n'est plus réécrit");
    ok(!("bgDots" in new Settings({ bgDots: true }).toJSON()), "v18 → v19 : l'ancien fond réactif n'est plus réécrit");
    st.updateSettings((s) => { s.timesheet.steps.dev = 60; });
    eq(new TimeCalculator(st).totalsForDay(D(21, 12), true).byTask.get("tA") / 60000, 60,
       "changer le bloc dev dans les réglages change aussi Journée");
    eq(st.settings.roundTaskMinutes(95, "dev"), 120, "…au plus proche (1 h 35 → 2 h en blocs d'1 h)");
    // Un arrondi LOGIQUE, sans exception : sous la moitié d'un bloc, c'est 0.
    const s0 = new Settings();
    eq([14, 15, 44, 45].map((m) => s0.roundTaskMinutes(m, "dev")), [0, 30, 30, 60], "dev : < 15 min → 0, dès 15 → 30");
    eq([7, 8].map((m) => s0.roundTaskMinutes(m, "support")), [0, 15], "support : < 7,5 min → 0");
    const s1 = mk();
    seg(s1, "tA", 21, 8, 0, 420);
    seg(s1, "tB", 21, 15, 0, 10); // 10 min de dev : 0 dans Journée…
    const c1 = new TimeCalculator(s1);
    eq(c1.totalsForDay(D(21, 12), true).byTask.get("tB"), 0, "…0 dans Journée");
    const w1 = new Timesheet(s1, c1).week(D(21, 12).getTime(), D(21, 18).getTime());
    ok(!w1.days[0].lines.some((l) => l.taskId === "tB") && !w1.reserve.some((r) => r.taskId === "tB"),
       "…et 0 dans la Saisie : ni ligne, ni réserve — la même réponse des deux côtés");
  }

  // --- cases : fonctions pures ---
  {
    const P = [{ taskId: "a", min: 60, done: true, set: false }, { taskId: "b", min: 30, done: false, set: true }];
    const shown = [...P, { taskId: "c", min: 90, done: false }];
    eq(normalizeLines([{ taskId: "a", min: 30, done: true }, { taskId: "a", min: 15, done: false, set: true }, { taskId: "b", min: 0 }, { taskId: "d", min: -5 }]),
       [{ taskId: "a", min: 45, done: false, set: true }, { taskId: "b", min: 0, done: false, set: false }],
       "doublons fusionnés (saisi seulement si toutes les parts l'étaient), retrait gardé, négatif écarté");
    eq(toggleLine(P, shown, "c").at(-1), { taskId: "c", min: 90, done: true, set: false }, "cocher une case proposée la fixe à sa durée");
    eq(toggleLine(P, shown, "b")[1].done, true, "cocher une case fixée");
    eq(setAllDone(P, shown, true).map((p) => [p.taskId, p.done]), [["a", true], ["b", true], ["c", true]], "tout cocher");
    eq(setAllDone(P, shown, false), [{ taskId: "b", min: 30, done: false, set: true }], "tout décocher : seules les durées choisies restent");
    eq(setLine(P, "a", 0)[0], { taskId: "a", min: 0, done: false, set: true }, "0 retire la case (la tâche n'est pas déclarée ce jour-là)");
    eq(addToLine(P, shown, "a", 15)[0], { taskId: "a", min: 75, done: false, set: true }, "ajouter à une case saisie la repasse à saisir");
    eq(addToLine(P, shown, "c", 15).at(-1), { taskId: "c", min: 105, done: false, set: true }, "ajouter part de la durée proposée");
    eq(addToLine(P, shown, "z", 15).at(-1), { taskId: "z", min: 15, done: false, set: true }, "nouvelle case en fin");
    eq(setLine(P, "a", 30)[0], { taskId: "a", min: 30, done: false, set: true }, "changer une durée cochée la repasse à saisir");
    eq(setLine(P, "a", 60)[0].done, true, "…la même durée ne décoche pas");
    eq(P[0].min, 60, "aucune fonction ne mute son entrée");
  }

  // --- le vrai usage : une saisie CHAQUE SOIR, le vendredi boucle la semaine ---
  {
    const st = mk();
    const ts = new Timesheet(st, new TimeCalculator(st));
    // Lun → jeu : 7 h 30 réparties sur trois tâches ; ven : 4 h 10.
    for (const d of [21, 22, 23, 24]) { seg(st, "tA", d, 8, 0, 190); seg(st, "tS", d, 11, 10, 80); seg(st, "tB", d, 13, 0, 180); }
    seg(st, "tA", 25, 8, 0, 250);
    const evening = (d) => {
      let day = ts.week(D(23, 12).getTime(), D(d, 18).getTime()).days.find((x) => x.date.getDate() === d);
      // Le soir : on ramène à 7 h en réduisant la dernière tâche, puis on coche.
      if (day.over) {
        const last = day.lines.at(-1);
        st.setTimesheetDay(day.key, setLine(day.pins, last.taskId, last.min - day.over));
        day = ts.week(D(23, 12).getTime(), D(d, 18).getTime()).days.find((x) => x.date.getDate() === d);
      }
      st.setTimesheetDay(day.key, setAllDone(day.pins, day.lines, true)); // « tout cocher » le soir même
      return ts.week(D(23, 12).getTime(), D(d, 18).getTime()).days.find((x) => x.date.getDate() === d);
    };
    const mon = evening(21);
    eq([mon.declared, mon.gap, mon.over], [420, 0, 0], "lundi soir : ramené à 7 h, coché");
    for (const d of [22, 23, 24]) {
      const day = evening(d);
      if (day.gap) st.setTimesheetDay(day.key, addToLine(day.pins, day.lines, "tR", day.gap));
    }
    const fri = ts.week(D(23, 12).getTime(), D(25, 18).getTime()).days[4];
    ok(fri.declared <= 420 && fri.lines.some((l) => l.taskId === "tA"), "vendredi soir : son travail d'abord");
    ok(fri.lines.some((l) => l.taskId !== "tA"), "…puis la réserve de la semaine");
    st.setTimesheetDay(fri.key, addToLine(fri.pins, fri.lines, "tR", fri.gap));
    const w = ts.week(D(23, 12).getTime(), D(27, 12).getTime());
    eq(w.days.slice(0, 5).map((d) => d.declared), [420, 420, 420, 420, 420], "chaque soir 7 h, vendredi compris");
    eq([w.workedDays, w.totals.declared, w.totals.target], [5, 2100, 2100], "5 jours × 7 h = 35 h déclarées");

    // Un lundi COURT : on déclare 7 h quand même, en avance sur une tâche ; le
    // mardi la reprend sur son réel.
    const s2 = mk();
    const t2 = new Timesheet(s2, new TimeCalculator(s2));
    seg(s2, "tA", 21, 8, 0, 360);
    seg(s2, "tA", 22, 8, 0, 480);
    const m = t2.week(D(21, 12).getTime(), D(21, 18).getTime()).days[0];
    eq(m.gap, 60, "lundi de 6 h : 1 h à compléter");
    s2.setTimesheetDay(m.key, addToLine(m.pins, m.lines, "tA", 60));
    const tu = t2.week(D(21, 12).getTime(), D(22, 18).getTime());
    eq(linesOf(tu.days[1]), [["tA", 420]], "mardi de 8 h : 7 h, l'heure d'avance est reprise");
    eq(tu.reserve, [], "réserve à zéro");
  }

  // --- changement d'heure : la semaine a toujours 7 jours distincts ---
  {
    const st = mk();
    const ts = new Timesheet(st, new TimeCalculator(st));
    eq(ts.week(new Date(2026, 9, 25, 12).getTime(), SUN).days.map((d) => d.key),
       ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"],
       "semaine du 25 octobre (25 h)");
    eq(ts.week(new Date(2026, 2, 29, 12).getTime(), SUN).days.map((d) => d.key).at(-1), "2026-03-29",
       "semaine du 29 mars (23 h)");
  }
}

/* ------------------------------------------------------------------ §16 */
section("durée tapée : une grammaire pour la Saisie et le convertisseur (parseDuration)");
{
  const J = { hoursPerDay: 7, daysPerWeek: 5 };
  eq(parseDuration("1:30"), 90, "H:mm");
  eq(parseDuration("0:45"), 45, "0:mm");
  eq(parseDuration("1:30:30"), 90.5, "H:mm:ss");
  eq(parseDuration("1h30"), 90, "1h30");
  eq(parseDuration("1h 30m"), 90, "1h 30m (Jira)");
  eq(parseDuration("2 h"), 120, "2 h (espaces)");
  eq(parseDuration("1,5h"), 90, "1,5h (virgule décimale)");
  eq(parseDuration("45m"), 45, "45m");
  eq(parseDuration("90 min"), 90, "90 min");
  eq(parseDuration("1.5"), 90, "nombre seul = heures (le décimal que l'app copie)");
  eq(parseDuration("1,5"), 90, "…virgule comprise");
  eq(parseDuration("7"), 420, "« 7 » = une journée de 7 h");
  eq(parseDuration("2d 3h", J), 17 * 60, "jours Jira (1d = 7 h)");
  eq(parseDuration("1w", J), 35 * 60, "semaine Jira (5 × 7 h)");
  eq(parseDuration("1j", J), 420, "« j » = jour");
  eq(parseDuration("1d"), null, "un jour sans unités Jira ne se lit pas");
  eq(parseDuration("1:75"), null, "minutes ≥ 60 : illisible");
  eq(parseDuration("1:5"), null, "H:m sans zéro : illisible (ambigu)");
  eq(parseDuration("30 1h"), null, "un nombre sans unité ailleurs qu'après des heures");
  eq(parseDuration(""), null, "vide");
  eq(parseDuration("abc"), null, "texte");
}

/* ------------------------------------------------------------------ §17 */
section("Stats : écart d'arrondi (le même que Journée) et vue « Tout »");
{
  const M = 60_000;
  const store = new Store(fakePersistence());
  store.hydrate({
    version: 17,
    settings: {
      workDays: [1, 2, 3, 4, 5, 6, 7], arrival: "08:00", departure: "18:00", lunch: false,
      segments: { minMin: 0, mergeGapMin: 0 },
      timesheet: { steps: { dev: 30, support: 15, autre: 15 } },
    },
    tasks: [
      { id: "tA", name: "MOD-1", type: "dev", color: "#000" },
      { id: "tB", name: "MOD-2", type: "support", color: "#111" },
    ],
    segments: [], meta: {},
  });
  const now = new Date();
  const anchor = new Date(now.getFullYear(), now.getMonth() - 6, 1);
  const D = (day, h, mn = 0) => { const d = new Date(anchor); d.setDate(day); d.setHours(h, mn, 0, 0); return d; };
  const add = (taskId, day, h, mn, min) => {
    const start = D(day, h, mn);
    store.addSegment({ taskId, start, end: new Date(start.getTime() + min * M) });
  };
  add("tA", 2, 9, 0, 20);  // dev 20 → 30  (+10)
  add("tA", 3, 9, 0, 20);  // dev 20 → 30  (+10)
  add("tA", 4, 9, 0, 20);  // dev 20 → 30  (+10)
  add("tA", 5, 9, 0, 10);  // dev 10 → 0   (−10, effacée)
  add("tB", 5, 10, 0, 50); // support 50 → 45 (−5)
  add("tB", 6, 9, 0, 60);  // support 60 → 60 (juste)
  add("tA", 7, 9, 0, 10);  // dev : deux fois 10 min le même jour…
  add("tA", 7, 14, 0, 10); // …= 20 min pour la JOURNÉE → 30 (+10), pas 0 + 0
  store.addOffSegment({ reason: "Pause", start: D(7, 10), end: D(7, 10, 7) }); // jamais arrondi

  const calc = new TimeCalculator(store);
  const agg = new StatsAggregator(store, calc);
  const snap = agg.snapshot("month", anchor.getTime());
  const r = snap.rounding;

  eq(r.ms, 200 * M, "pointé : 200 min (le hors tâche exclu)");
  eq(r.roundedMs, 225 * M, "arrondi : 225 min");
  eq(r.diffMs, 25 * M, "écart net : +25 min");
  eq([r.upN, r.upMs / M], [4, 40], "4 lignes arrondies au-dessus, +40 min");
  eq([r.downN, r.downMs / M], [2, 15], "2 lignes en dessous, −15 min");
  eq([r.zeroN, r.zeroMs / M], [1, 10], "1 ligne effacée (10 min de dev)");
  eq(r.lines, 7, "7 lignes = 7 couples (tâche, jour)");
  eq(r.upMs - r.downMs, r.diffMs, "gagné − perdu = net");
  const a = r.tasks.find((t) => t.task?.id === "tA");
  eq([a.lines, a.ms / M, a.roundedMs / M], [5, 90, 120], "par tâche : dev sur 5 jours, 90 → 120 min");
  eq(r.tasks[0].task.id, "tA", "la tâche la plus déformée en tête");
  eq(r.byType.find((t) => t.type === "support").diffMs, -5 * M, "par type : support −5 min");

  // LE MÊME calcul que Journée, jour par jour — c'est toute la demande.
  let same = true, sumJournee = 0;
  for (const d of snap.days) {
    const j = calc.totalsForDay(d.date, true).total;
    sumJournee += j;
    if (j !== d.roundedMs) same = false;
  }
  ok(same, "chaque jour : l'arrondi des Stats = totalsForDay(jour, true) de Journée");
  eq(sumJournee, r.roundedMs, "Σ des journées arrondies de Journée = arrondi de la période");
  eq(snap.subPeriods().reduce((acc, sp) => acc + sp.roundedMs - sp.ms, 0), r.diffMs,
     "Σ des écarts des tranches = écart de la période (la dérive cumulée tombe juste)");

  // Les blocs sont des réglages : les changer change l'écart (le cache suit `rev`).
  store.updateSettings((s) => { s.timesheet.steps.dev = 15; });
  const r15 = agg.snapshot("month", anchor.getTime()).rounding;
  // dev au quart d'heure : 20 → 15 (×4 jours dont le 7), 10 → 15
  eq(r15.roundedMs, (4 * 15 + 15 + 45 + 60) * M, "bloc dev 15 min : l'arrondi se recalcule");
  store.updateSettings((s) => { s.timesheet.steps.dev = 30; });

  // --- vue « Tout » : du premier segment au dernier ---
  const all = agg.snapshot("all");
  eq(fmtDateInput(new Date(all.range.start)), fmtDateInput(D(2, 0)), "Tout commence le jour du premier segment");
  eq(fmtDateInput(new Date(all.range.end)), fmtDateInput(D(8, 0)), "…et finit au lendemain du dernier");
  ok(all.range.fixed === true && all.range.prevLabel === null, "Tout n'a pas de voisine");
  eq(all.kpi.prevTotal, 0, "pas de période précédente, donc pas d'écart de tête");
  eq(all.kpi.total, 200 * M, "Tout = tout le pointé");
  eq(all.rounding.diffMs, 25 * M, "Tout : même écart d'arrondi que le mois qui le contient");
  eq(all.range.unit, "week", "6 jours d'historique se découpent en semaines");
  eq(all.history().reduce((acc, b) => acc + b.ms, 0), all.kpi.total, "Σ colonnes de Tout = total");
  ok(all.history().every((b) => b.grain === "week" && !b.current), "les colonnes mènent à leur semaine");
  eq(all.subPeriods().reduce((acc, sp) => acc + sp.ms, 0), all.kpi.total, "Σ tranches de Tout = total");

  // Un segment un an plus tôt : Tout s'étend, l'unité passe au mois.
  store.addSegment({ taskId: "tB", start: new Date(anchor.getFullYear() - 1, anchor.getMonth(), 3, 9), end: new Date(anchor.getFullYear() - 1, anchor.getMonth(), 3, 10) });
  const all2 = agg.snapshot("all");
  eq(all2.range.unit, "month", "13 mois d'historique se découpent en mois");
  eq(all2.kpi.total, 260 * M, "Tout suit le nouveau segment");
  eq(all2.history().reduce((acc, b) => acc + b.ms, 0), all2.kpi.total, "Σ colonnes (mois) = total");
  eq(all2.subPeriods().reduce((acc, sp) => acc + sp.ms, 0), all2.kpi.total, "Σ tranches (mois) = total");

  // L'unité : la plus fine qui tienne en une vingtaine de colonnes.
  const at = (y, m, d) => new Date(y, m, d);
  eq(allUnit(at(2026, 0, 1), at(2026, 0, 20)), "week", "3 semaines → semaines");
  eq(allUnit(at(2025, 0, 1), at(2026, 6, 1)), "month", "18 mois → mois");
  eq(allUnit(at(2023, 0, 1), at(2026, 0, 1)), "quarter", "3 ans → trimestres");
  eq(allUnit(at(2019, 0, 1), at(2026, 0, 1)), "year", "7 ans → années");

  // Store vide : Tout = aujourd'hui, sans planter.
  const empty = new Store(fakePersistence());
  empty.hydrate({ version: 17, settings: {}, tasks: [], segments: [], meta: {} });
  const e = new StatsAggregator(empty, new TimeCalculator(empty)).snapshot("all");
  eq(e.days.length, 1, "Tout sur un store vide : un jour, aujourd'hui");
  eq(e.rounding.lines, 0, "…et aucune ligne arrondie");
}

/* ------------------------------------------------------------------ §18 */
section("recherche de tâche : une règle pour toutes les listes");
{
  eq(searchKey("  Réunion   Équipe "), "reunion equipe", "casse, accents et espaces normalisés");
  ok(matchesQuery("Réunion d'équipe", "reunion"), "« reunion » trouve « Réunion »");
  ok(matchesQuery("MOD-123 Support client", "client 12"), "les mots dans n'importe quel ordre");
  ok(!matchesQuery("MOD-123 Support client", "client 45"), "chaque mot doit apparaître");
  ok(matchesQuery("MOD-123", "   "), "une requête vide garde tout");
  ok(matchesQuery(searchKey("Été"), "ete"), "un texte déjà normalisé reste comparable");
}

/* ------------------------------------------------------------------ §19 */
section("suppression annulable : snapshot / restore du Store");
{
  const store = new Store(fakePersistence());
  store.hydrate({ version: SCHEMA_VERSION, settings: {}, tasks: [], segments: [], meta: {} });
  store.startNew({ name: "MOD-1", type: "dev" });
  const t = store.activeTask();
  store.pause();
  store.addSegment({ taskId: t.id, start: new Date(2026, 8, 21, 9), end: new Date(2026, 8, 21, 11) });
  store.addMemo({ text: "relire", taskId: t.id });
  store.setTimesheetDay("2026-09-21", [{ taskId: t.id, min: 120, done: true }]);
  const before = store.snapshot();
  store.deleteTask(t.id);
  eq([store.tasks.length, store.memos.length, store.timesheetDay("2026-09-21")?.length ?? 0], [0, 0, 0], "la cascade emporte tâche, mémos et saisie");
  const rev = store.rev;
  store.restore(before);
  ok(store.rev > rev, "restaurer est un commit (rendu + persistance)");
  eq(store.snapshot(), before, "restaurer rend l'état exact d'avant, cascade comprise");
}

console.log(`\n${total - failed}/${total} contrôles passés`);
if (failed) process.exitCode = 1;
