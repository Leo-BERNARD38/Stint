import { createEl } from "../../utils/dom.js";
import { icon } from "../icons.js";

/**
 * Bouton « copier » avec icône + libellé et retour visuel. Délègue la copie
 * à `app.copy`, qui gère le presse-papier et le toast.
 */
export function createCopyButton(app, value, label) {
  // Un modèle par libellé, cloné : pas de SVG réanalysé à chaque bouton.
  let proto = PROTOS.get(label);
  if (!proto) {
    proto = createEl("button", { className: "mini-btn", html: icon("copy", { size: 14 }) + " " + label });
    PROTOS.set(label, proto);
  }
  const b = proto.cloneNode(true);
  b.title = "Copier « " + value + " »";
  b.addEventListener("click", (e) => app.copy(value, e.currentTarget));
  return b;
}

const PROTOS = new Map();
