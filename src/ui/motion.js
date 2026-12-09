/**
 * Mouvement : les quelques gestes animés que toute l'app partage, pour qu'une
 * même intention bouge partout de la même façon (règles : DESIGN_SYSTEM §5).
 *
 * La règle : **2D, court, et le clic est une source.**
 * - Rien ne grossit ni ne rétrécit : on glisse de quelques pixels, on fond,
 *   on se colore. Pas de ressort, pas de zoom — ils faisaient lent et mou.
 * - Le POINT DE CLIC compte : une tache de l'encre du bouton s'étale depuis le
 *   doigt (`pressRipples`), et une carte ouverte d'un clic se dévoile en
 *   cercle depuis ce point (`reveal`) — le même geste que le changement de
 *   thème. Au clavier, sans point, elle monte simplement de 6 px.
 * - Durées : 120 ms (sortie), 180-260 ms (cartes, plis), 360 ms (thème).
 *   Une sortie est toujours plus courte qu'une entrée.
 * - Ce qui se répète des dizaines de fois par jour (onglets, jour) ne s'anime
 *   pas, ou presque : un onglet change sur place, seul son trait glisse.
 * - `prefers-reduced-motion` : tout se résout sur place.
 */

const RM = window.matchMedia?.("(prefers-reduced-motion: reduce)");

/** L'utilisateur a-t-il demandé moins de mouvement ? */
export function reduced() { return !!RM?.matches; }

/** Les deux courbes de l'app : une arrivée franche (`out`) et un départ sec (`exit`). */
export const EASE = { out: "cubic-bezier(.23, 1, .32, 1)", exit: "cubic-bezier(.3, 0, .8, .15)" };

/* Le dernier pointeur posé : c'est de là que se dévoile ce qu'il a ouvert. */
let lastDown = { x: 0, y: 0, t: -1e9 };
document.addEventListener("pointerdown", (e) => { lastDown = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);

/** Le point du dernier clic s'il date de moins de 800 ms, sinon `null` (ouverture au clavier). */
export function clickPoint() {
  return performance.now() - lastDown.t < 800 ? { x: lastDown.x, y: lastDown.y } : null;
}

const done = (a) => a.finished.catch(() => {});

/**
 * Fait APPARAÎTRE `el` (déjà visible, à sa place). Ouvert d'un clic : un cercle
 * part du point de `el` le plus proche du clic et le découvre tout entier.
 * Sans point (clavier) : il monte de 6 px en fondu. `composite: "add"` : le
 * décalage s'ajoute au `transform` propre de l'élément (un popover centré).
 */
export function reveal(el, from = clickPoint(), { duration = 260 } = {}) {
  if (reduced()) return done(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100 }));
  if (!from) {
    return done(el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 180, easing: EASE.out, composite: "add" }));
  }
  const r = el.getBoundingClientRect();
  // Le cercle naît SUR la carte (le point le plus proche du clic) : il se voit
  // dès la première image, au lieu de croître dans le vide jusqu'à elle.
  const x = Math.min(Math.max(from.x, r.left), r.right) - r.left;
  const y = Math.min(Math.max(from.y, r.top), r.bottom) - r.top;
  const end = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y)) + 48; // + l'ombre
  // Pas de fondu en plus : une carte translucide laisse lire ce qu'elle couvre
  // pendant qu'elle s'ouvre. Le cercle est net, la carte est opaque.
  return done(el.animate(
    { clipPath: [`circle(12px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
    { duration, easing: EASE.out }));
}

/** Fait partir `el` : fondu et 4 px vers le bas, en 120 ms. Il reste figé invisible (`fill`). */
export function dismiss(el, { duration = 120 } = {}) {
  return done(el.animate([{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(4px)" }],
    { duration: reduced() ? 1 : duration, easing: EASE.exit, fill: "forwards", composite: "add" }));
}

/**
 * Voile d'une modale. À l'entrée, seule sa TEINTE monte (160 ms) : un fondu
 * d'opacité rendrait translucide la carte qu'il porte. À la sortie, tout
 * part ensemble (120 ms).
 */
export function veil(el, inOut) {
  if (!inOut) return fade(el, false);
  if (reduced()) return Promise.resolve();
  return done(el.animate([{ backgroundColor: "transparent", backdropFilter: "blur(0px)", offset: 0 }],
    { duration: 160, easing: "ease-out" }));
}

/** Fondu d'un élément : 160 ms à l'entrée, 120 à la sortie (figé invisible). */
export function fade(el, inOut, duration = inOut ? 160 : 120) {
  const k = inOut ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }];
  return done(el.animate(k, { duration: reduced() ? 1 : duration, easing: "ease-out", fill: inOut ? "none" : "forwards" }));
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
  const a = el.animate([{ height: "0px", opacity: 0 }, { height: h + "px", opacity: 1 }], { duration: 180, easing: EASE.out });
  return done(a).then(() => { if (el._fold === token) el.style.overflow = ""; });
}

/** Replie `el` puis le masque (`hidden`), plus vite qu'il ne s'est déplié. */
export function collapse(el) {
  const token = el._fold = (el._fold ?? 0) + 1;
  el.getAnimations().forEach((a) => a.cancel());
  if (reduced() || el.hidden) { el.hidden = true; return Promise.resolve(); }
  const h = el.scrollHeight;
  el.style.overflow = "hidden";
  const a = el.animate([{ height: h + "px", opacity: 1 }, { height: "0px", opacity: 0 }],
    { duration: 130, easing: EASE.out, fill: "forwards" });
  return done(a).then(() => {
    if (el._fold !== token) return;   // rouvert entre-temps : on ne touche à rien
    el.hidden = true; el.style.overflow = ""; a.cancel();
  });
}

/**
 * Transition de vue (View Transitions API), réservée au THÈME : un seul
 * changement qui touche toute la page, dévoilé en cercle depuis le bouton.
 * Les onglets et les écrans n'en ont plus — l'ancienne vue s'effaçait vers le
 * fond pendant que la nouvelle jouait son propre fondu : ça clignotait.
 */
export function viewTransition(update) {
  if (!document.startViewTransition || reduced() || document.hidden) { update(); return null; }
  return document.startViewTransition(update);
}

/** Ce qui réagit au doigt : tout ce qui a une forme (fond ou pilule) et se clique. */
const PRESSABLE = ".btn, .mini-btn, .ctl-btn, .ctl-main, .chip, .icon-btn, .fill-opt, .fill-reason, " +
  ".daynav button, .btn-ghost, .eye-btn, .empty-act, .tf-trigger, .backup-pill, .seg-control button, " +
  ".modal-close, .fill-x, .weekdays button";

/**
 * Le POINT DE CLIC : une tache de l'encre du bouton (`currentColor`, à 16 %)
 * s'étale depuis le doigt et s'efface au relâché. Elle remplace l'ancien
 * enfoncement (`scale(.92)`) : la couleur répond là où l'on a touché, rien ne
 * change de taille. Un seul écouteur délégué, posé une fois au démarrage.
 */
export function pressRipples(selector = PRESSABLE) {
  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || reduced()) return;
    const b = e.target.closest?.(selector);
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const d = 2 * Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
    const host = document.createElement("span");
    host.className = "press";
    host.setAttribute("aria-hidden", "true");
    const dot = document.createElement("i");
    dot.style.cssText = `left:${x}px;top:${y}px;width:${d}px;height:${d}px`;
    host.append(dot);
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.append(host);
    const grow = dot.animate([{ transform: "translate(-50%, -50%) scale(.1)" }, { transform: "translate(-50%, -50%) scale(1)" }],
      { duration: 320, easing: EASE.out, fill: "forwards" });
    const release = () => {
      removeEventListener("pointerup", release); removeEventListener("pointercancel", release);
      done(grow).then(() => done(dot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" })))
        .then(() => host.remove());
    };
    addEventListener("pointerup", release); addEventListener("pointercancel", release);
  }, true);
}

/**
 * Curseur glissant d'un groupe de choix unique (`.chip-group` segmenté) : la
 * pastille active n'est pas repeinte d'un bouton à l'autre, elle GLISSE et
 * prend la largeur de sa nouvelle place. Pose `--sl-x`, `--sl-w` sur le
 * groupe et suit les changements de `.active` (MutationObserver) : les vues
 * n'ont rien à appeler. `place` est idempotent : la tache du point de clic,
 * ajoutée puis retirée d'une chip, ne fait que le rappeler pour rien.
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
