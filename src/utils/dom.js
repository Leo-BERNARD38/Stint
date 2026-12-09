/** Petites aides DOM partagées par les vues. */

/** L'élément d'identifiant `id` (tout `el("x")` est vérifié par checks/statique.mjs). */
export const el = (id) => document.getElementById(id);
/** `querySelectorAll` rendu en tableau. */
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Échappe un texte pour l'injecter dans du HTML : TOUT texte saisi passe par là avant un `innerHTML`. */
export function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

/** Crée un élément avec classe/attributs/contenu. */
export function createEl(tag, { className, html, text, attrs, on } = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html != null) node.innerHTML = html;
  if (text != null) node.textContent = text;
  if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (on) for (const [evt, fn] of Object.entries(on)) node.addEventListener(evt, fn);
  return node;
}

/**
 * Fait grandir un `<textarea>` avec son texte (une ligne au repos, jamais de
 * défilement horizontal ni d'ascenseur) : la hauteur suit `scrollHeight` à
 * chaque frappe. Renvoie la fonction de recalcul, à rappeler après avoir vidé
 * le champ par programme.
 */
export function autoGrow(area) {
  const fit = () => {
    area.style.height = "auto";
    // Masqué (panneau fermé), scrollHeight vaut 0 : on rend la main à `rows`.
    area.style.height = area.scrollHeight ? area.scrollHeight + "px" : "";
  };
  area.addEventListener("input", fit);
  fit();
  return fit;
}
