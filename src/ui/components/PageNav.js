// Sommaire collant d'une page pleine (Réglages, Guide).
import { reduced, slidingIndicator } from "../motion.js";

/**
 * Câble un sommaire de page : la section lue s'allume (trait d'accent qui
 * glisse, comme celui des onglets) et un clic y descend en douceur.
 *
 * Les deux pages avaient chacune leur sommaire : celui du Guide ne disait
 * jamais où l'on était. Pendant la descente, le repère reste sur la section
 * cliquée — sans ce verrou, il défilerait sur toutes celles qu'on traverse.
 */
export function bindPageNav(nav) {
  if (!nav) return;
  const links = [...nav.querySelectorAll('a[href^="#"]')];
  const ids = links.map((a) => a.getAttribute("href").slice(1));
  const seen = new Set();
  let lockUntil = 0;
  const mark = (id) => links.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + id));

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.isIntersecting ? seen.add(e.target.id) : seen.delete(e.target.id);
    if (Date.now() < lockUntil) return;
    // La première section visible dans l'ordre du document fait foi.
    const id = ids.find((i) => seen.has(i));
    if (id) mark(id);
  }, { rootMargin: "-90px 0px -55% 0px" });
  for (const id of ids) { const n = document.getElementById(id); if (n) io.observe(n); }

  nav.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    const target = a && document.getElementById(a.getAttribute("href").slice(1));
    if (!target) return;
    e.preventDefault();
    mark(target.id);
    lockUntil = Date.now() + 900;
    target.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
  });

  slidingIndicator(nav);
}
