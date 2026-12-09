/**
 * Mouvement : les quelques gestes animés que toute l'app partage, pour qu'une
 * même intention bouge partout de la même façon (règles : DESIGN_SYSTEM §5).
 *
 * - Un RESSORT amorti (`--spring`, une courbe `linear()` calculée) pour tout ce
 *   qui apparaît ou se déplace : il arrive vite, dépasse à peine (≈ 3 %) et se
 *   pose — c'est ce qui rend le mouvement organique plutôt que mécanique.
 * - Ce qui s'ouvre NAÎT DE SON DÉCLENCHEUR (`emerge`) et y retourne (`recede`) :
 *   une modale part du bouton cliqué, elle ne tombe pas du ciel.
 * - Les sorties sont plus courtes que les entrées, sans ressort.
 * - `prefers-reduced-motion` : rien ne se déplace, tout se résout sur place.
 *
 * WAAPI (`element.animate`) plutôt que des classes : les durées et les points
 * d'origine dépendent de la géométrie du moment.
 */

const RM = window.matchMedia?.("(prefers-reduced-motion: reduce)");

/** L'utilisateur a-t-il demandé moins de mouvement ? */
export function reduced() { return !!RM?.matches; }

/** La courbe ressort des jetons (`--spring` / `--spring-pop`), lue une fois. */
let curves = null;
export function curve(name = "spring") {
  if (!curves) {
    const cs = getComputedStyle(document.documentElement);
    const read = (v, fb) => {
      const c = cs.getPropertyValue(v).trim();
      return c && CSS.supports?.("transition-timing-function", c) ? c : fb;
    };
    curves = {
      spring: read("--spring", "cubic-bezier(.16, 1, .3, 1)"),
      pop: read("--spring-pop", "cubic-bezier(.34, 1.4, .64, 1)"),
      out: "cubic-bezier(.16, 1, .3, 1)",
      exit: "cubic-bezier(.4, 0, .6, 1)",
    };
  }
  return curves[name] ?? curves.spring;
}

/* Le dernier pointeur posé : c'est de là que naît ce qu'il a ouvert. Un clavier
   n'a pas de point, on prend alors le centre de l'élément focalisé. */
let lastDown = { x: 0, y: 0, t: 0 };
document.addEventListener("pointerdown", (e) => { lastDown = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);

/** Point d'origine d'une ouverture : le dernier clic récent, sinon l'élément focalisé, sinon rien. */
export function originPoint() {
  if (performance.now() - lastDown.t < 800) return { x: lastDown.x, y: lastDown.y };
  const a = document.activeElement;
  if (a && a !== document.body && a.getBoundingClientRect) {
    const r = a.getBoundingClientRect();
    if (r.width || r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return null;
}

/**
 * Fait NAÎTRE `el` (déjà visible, à sa place) depuis le point `from` : il part
 * réduit et décalé vers ce point, et s'y déploie sur le ressort. Le contenu
 * n'est pas déformé (échelle uniforme, ≥ .5) — c'est un geste, pas un zoom.
 */
export function emerge(el, from = originPoint(), { scale = 0.6, duration = 480 } = {}) {
  if (reduced()) return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 }).finished.catch(() => {});
  const r = el.getBoundingClientRect();
  const dx = from ? (from.x - (r.left + r.width / 2)) * 0.55 : 0;
  const dy = from ? (from.y - (r.top + r.height / 2)) * 0.55 : 12;
  const move = el.animate(
    [{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: "none" }],
    { duration, easing: curve("spring") });
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
  return move.finished.catch(() => {});
}

/** L'inverse d'`emerge`, plus court et sans ressort : `el` rentre vers `to`. */
export function recede(el, to = null, { scale = 0.8, duration = 170 } = {}) {
  if (reduced()) return el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, fill: "forwards" }).finished.catch(() => {});
  const r = el.getBoundingClientRect();
  const dx = to ? (to.x - (r.left + r.width / 2)) * 0.3 : 0;
  const dy = to ? (to.y - (r.top + r.height / 2)) * 0.3 : 8;
  return el.animate(
    [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(${scale})` }],
    { duration, easing: curve("exit"), fill: "forwards" }).finished.catch(() => {});
}

/** Fondu d'un voile (fond de modale, feuille basse). */
export function fade(el, inOut, duration = inOut ? 200 : 150) {
  const k = inOut ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }];
  return el.animate(k, { duration: reduced() ? 1 : duration, easing: "ease-out", fill: inOut ? "none" : "forwards" })
    .finished.catch(() => {});
}

/**
 * Déplie `el` (masqué par `hidden`) en animant sa hauteur — l'accordéon est le
 * seul cas où l'on anime `height` : il n'a pas d'équivalent en transform.
 */
export function expand(el) {
  const token = el._fold = (el._fold ?? 0) + 1;   // un repli en cours ne masquera plus rien
  el.getAnimations().forEach((a) => a.cancel());
  el.hidden = false;
  if (reduced()) return Promise.resolve();
  const h = el.scrollHeight;
  el.style.overflow = "hidden";
  const a = el.animate(
    [{ height: "0px", opacity: 0 }, { height: h + "px", opacity: 1 }],
    { duration: 380, easing: curve("spring") });
  return a.finished.catch(() => {}).then(() => { if (el._fold === token) el.style.overflow = ""; });
}

/** Replie `el` puis le masque (`hidden`), plus vite qu'il ne s'est déplié. */
export function collapse(el) {
  const token = el._fold = (el._fold ?? 0) + 1;
  el.getAnimations().forEach((a) => a.cancel());
  if (reduced() || el.hidden) { el.hidden = true; return Promise.resolve(); }
  const h = el.scrollHeight;
  el.style.overflow = "hidden";
  const a = el.animate(
    [{ height: h + "px", opacity: 1 }, { height: "0px", opacity: 0 }],
    { duration: 200, easing: curve("exit"), fill: "forwards" });
  return a.finished.catch(() => {}).then(() => {
    if (el._fold !== token) return;   // rouvert entre-temps : on ne touche à rien
    el.hidden = true; el.style.overflow = ""; a.cancel();
  });
}

/**
 * Transition de vue (View Transitions API) : l'ancien état et le nouveau se
 * MORPHENT — les éléments nommés (`view-transition-name`) glissent d'une
 * géométrie à l'autre, le reste se fond. Sans API ou en mouvement réduit,
 * `update` s'applique simplement.
 */
export function viewTransition(update, { type = null } = {}) {
  if (!document.startViewTransition || reduced() || document.hidden) { update(); return null; }
  const root = document.documentElement;
  if (type) root.dataset.vt = type;
  const vt = document.startViewTransition(update);
  vt.finished.finally(() => { if (root.dataset.vt === type) delete root.dataset.vt; });
  return vt;
}

/**
 * Curseur glissant d'un groupe de choix unique (`.chip-group` segmenté) : la
 * pastille active n'est pas repeinte d'un bouton à l'autre, elle GLISSE et
 * prend la largeur de sa nouvelle place. Pose `--sl-x`, `--sl-w` sur le
 * groupe et suit les changements de `.active` (MutationObserver) : les vues
 * n'ont rien à appeler.
 */
export function slidingIndicator(group) {
  if (!group || group.dataset.slide) return;
  group.dataset.slide = "1";
  const place = () => {
    const act = group.querySelector(".active");
    if (!act || !group.offsetParent) return;
    group.style.setProperty("--sl-x", act.offsetLeft + "px");
    group.style.setProperty("--sl-y", act.offsetTop + "px");
    group.style.setProperty("--sl-w", act.offsetWidth + "px");
    group.style.setProperty("--sl-h", act.offsetHeight + "px");
    if (!group.classList.contains("has-slide")) {
      group.classList.add("has-slide");
      requestAnimationFrame(() => requestAnimationFrame(() => group.classList.add("slide-ready")));
    }
  };
  new MutationObserver(place).observe(group, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  new ResizeObserver(place).observe(group);
  place();
}
