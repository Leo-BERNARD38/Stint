# Stint — Design System

> **Refonte « instrument sobre » (déc. 2026).** Une police (Plex Sans), aucun
> ornement, chrono dans l'en-tête collant. Les sections qui décrivaient Bitcount,
> la perforation, le grain, les glyphes à points et la scène du total du jour ont
> été réécrites ; si un passage plus bas les mentionne encore, il est périmé.

> Chronomètre de tâches local-first, prêt pour Jira.
> Système **plat, hiérarchisé, pointilliste** : papier chaud le jour, **Ardoise** la nuit.
> Chaque jeton est défini **une seule fois** via `light-dark()` ; `[data-theme]`
> (`light` | `dark` | `system`) ne pilote que `color-scheme`.

Ce document est la **source de vérité écrite**. `assets/styles/variables.css` en est
l'implémentation ; tout écart entre les deux est un bug de l'un ou de l'autre.

---

## 0 · Principes

1. **Une couleur = une information.** C'est LA règle. L'interface tient sur quatre niveaux
   (§1) et rien d'autre ne porte de couleur. Une teinte qui sert à deux choses ne signale
   plus rien.
2. **Le contraste d'échelle hiérarchise, pas la décoration.** Étiquettes minuscules en
   capitales, chiffres énormes. Le rapport va de 1 à 8 sur une même page — c'est ce qui rend
   l'information immédiate.
3. **Pas de bordures structurelles.** La hiérarchie naît des **surfaces** et de l'**espace**.
   Seuls survivent les filets pointillés (séparateurs) et l'anneau de focus.
4. **Une police, IBM Plex Sans** (§2) : la hiérarchie se fait à la taille et à la graisse.
5. **Le temps est tabulaire.** Toute durée en `tabular-nums`, sans exception.
6. **Local-first.** Données dans le navigateur, export JSON/CSV. Installable, hors-ligne,
   sans build ni dépendance.

---

## 1 · Couleurs

### Encre sur papier, un accent, un tampon

C'est le cœur du système, et il tient en une phrase : **l'app est une pointeuse —
de l'encre sur du papier, et un tampon rouge.**

| Niveau | Rôle | Couleur | Où, et **nulle part ailleurs** |
|---|---|---|---|
| **N1** | le tampon | **minium** `--stop` | le nombre qui tourne, le repère « maintenant », l'action irréversible, le focus |
| **N2** | le registre | **contraste inversé** `--inverse-bg` / `--inverse-fg` | total du jour, tête des Stats, sélecteur de jour |
| **N3** | l'accent | **bleu de Prusse** `--accent` | tout ce qui se clique **et** tout ce qui se mesure |
| **N4** | le reste | `--text` / `--text-soft` / `--text-faint` | tout le contenu |

> **Deux ancres inversées, pas trois.** Le total du jour et la tête des Stats. Au-delà,
> l'inversion cesse de hiérarchiser quoi que ce soit.

> **Un seul aplat d'accent plein : la barre d'onglets.** Tout ce qui se sélectionne
> en dessous se marque en **lavis + anneau**. Sans cette distinction, les Stats
> alignaient quatre pilules bleues pleines dans leurs 400 premiers pixels —
> onglet, période, granularité, mode — quatre fois le même signal maximal pour
> quatre niveaux de décision différents.

> **Il n'y a pas d'autre teinte.** L'ambre et le vert ont été retirés (§ *Le
> tampon*). Deux raisons, l'une esthétique et l'autre logique : bleu + orange est
> une paire complémentaire, elle vibre, et une interface qui vibre a l'air d'un
> jouet ; et à sept directions sur une page dont le sujet est un nombre, la
> couleur ne hiérarchise plus rien.

**Deux erreurs à ne pas refaire**, parce qu'elles ont chacune coûté une passe :

- **Un liseré latéral n'est pas un signal.** Trois filets minium de 3 px ont
  marqué un temps « ce qui tourne » (carte du chrono, bouton Pause, ligne
  active). C'est un ornement de bord : il ne dit rien que le contenu ne dise, et
  il casse la silhouette de l'objet. Le minium marque **le nombre qui bouge**,
  pas l'objet qui le contient.
- **Une teinte de tâche ne doit jamais pouvoir passer pour le tampon.** La
  famille « support » était faite d'oranges et de rouges vifs : une tâche de
  support ressemblait à une alarme. Elle est passée en argile, brique et prune.

### Surfaces

| Jeton | Jour | Nuit (Ardoise) | Usage |
|---|---|---|---|
| `--bg` | `#e8e5dc` | `#131211` | fond de page (papier chaud / charbon chaud — jamais du blanc ni du noir purs) |
| `--surface` | `#f7f5f0` | `#1d1b19` | cartes, blocs, champs |
| `--surface-2` | `#eeeade` | `#262320` | zones enfoncées : pistes, sous-blocs |
| `--surface-hover` | `#e2ddcf` | `#302c28` | survol |
| `--skeleton` | `#dcd7c8` | `#2c2825` | placeholder de chargement |
| `--ctl` / `--ctl-hover` | 7 % / 13 % d'encre | idem | fond des contrôles **translucide** |

**Trois niveaux, jamais quatre** : page (`--bg`) → panneau (`--surface`) → creux
(`--surface-2` : pistes, tuiles, champs, sous-blocs). Une carte est une carte —
pas un filet pointillé sur le fond de page.

Corollaire : un contrôle qui vaut `--surface` **disparaît** dans un panneau
`--surface`. Les pilules, mini-boutons, selects et champs de recherche ne
nomment donc pas de surface — ils **teintent leur hôte** (`--ctl`). Une valeur,
aucun cas particulier, et rien à réécrire quand une carte change de fond.
C'est le même piège que la modale avait révélé une première fois.

### Texte, accent, inversion

| Jeton | Jour | Nuit | Usage |
|---|---|---|---|
| `--text` | `#131a20` | `#f2eee3` | texte primaire, afficheurs |
| `--text-soft` | `#475159` | `#aea699` | corps secondaire (≥ 6,4:1) |
| `--text-faint` | `#60666d` | `#948a7e` | légendes, surtitres, axes (≥ 4,6:1) |
| `--accent` | `#1e5273` | `#74b6d9` | **N3** — la seule couleur de ce qui se clique |
| `--accent-text` | `#ffffff` | `#06121c` | texte sur accent |
| `--accent-wash` | `#d9e3e9` | `#1a2c36` | **sa seule variante** (lavis) |
| `--inverse-bg` / `--inverse-fg` | `#131a20` / `#f2efe6` | `#f2eee3` / `#131211` | **N2** |

**Les trois encres passent toutes le seuil AA sur les trois surfaces.** Elles se
ressemblent donc plus qu'avant, et c'est le point : la hiérarchie se joue sur la
**taille et la casse** — un surtitre de 9,5 px en capitales espacées ne se
confond pas avec un nom de tâche de 15 px, même à contraste égal. Elle ne peut
pas se jouer sur la pâleur, parce qu'un texte pâle ne se lit pas, il se devine.
Ne jamais rabaisser `--text-faint` « pour faire discret » : pour faire discret,
on réduit la taille ou on met des capitales, pas le contraste.

**Ne jamais atténuer du texte à l'opacité** non plus : `opacity: .62` sur une
ligne de la pile de précédence la faisait tomber à 2,5:1. Pour reculer un
élément, on lui retire son fond ou on descend d'un cran d'encre.

### Le tampon — et rien d'autre

**L'ambre et le vert ont été retirés.** Bleu + orange est une paire
complémentaire : elle vibre, et une interface qui vibre a l'air d'un jouet. Il ne
reste qu'une teinte hors accent, le minium, et elle n'a que **quatre emplois** :

1. **le nombre qui tourne, quand il faut le DÉSIGNER parmi d'autres** — la durée
   de la ligne en cours dans une liste de tâches, l'« en cours » du tableau des
   segments, la durée dans la liste de reprise, le décompte des secondes de repos ;
2. le repère **« maintenant »** de la timeline ;
3. l'**action irréversible** (purge, suppression) ;
4. l'**anneau de focus**.

Le minium ne marque jamais un objet, il marque **le nombre qui bouge**. C'est
vrai partout, donc ça se reconnaît partout — et aucun liseré de bord n'est
nécessaire pour dire « c'est celle-là qui tourne ».

**Mais pas le chrono du héros.** Il l'a été, et c'était une faute d'échelle : le
tampon désigne *un* élément parmi plusieurs, or dans le héros il n'y en a qu'un.
Un nombre de 54 px repeint en rouge et redessiné chaque seconde ne hiérarchise
plus rien — il crie, et il rend agressive la première chose qu'on regarde en
ouvrant l'app. Il reste en **encre**. « Ça tourne » se lit à la **pastille qui
bat** juste à côté, et une seule fois suffit. Corollaire général : plus le nombre
est gros, moins il a besoin du tampon.

| Jeton | Jour | Nuit | Emploi |
|---|---|---|---|
| `--stop` | `#cc3823` | `#ff6a4a` | l'aplat, et les grands nombres (≥ 24 px) |
| `--stop-ink` | `#b93320` | `#ff6a4a` | **tout minium de moins de 24 px** |
| `--stop-wash` | `#f6dfd8` | `#3b1d15` | survol d'une action irréversible, uniquement |
| `--on-signal` | `#ffffff` | `#131211` | texte posé sur un aplat de minium |

`--ring` (focus) est un minium à 45 % : le focus se voit, toujours.

### Ce que l'ambre et le vert disaient

**Le manque se dessine en hachures** (`--hatch-img`, 45°). Un trou dans le
registre n'est pas une alerte, c'est une **absence** — et une absence se dessine,
elle ne se peint pas en jaune. Une seule trame pour une seule idée : les trous de
la timeline, la carte « temps non tracé », le hors-horaires du calcul brut/net.

**L'acquis se dit en encre, ou par la disparition du manque.** Journée bouclée =
la carte perd sa trame. Pas besoin de vert pour féliciter : le registre est
plein, ça se voit.

### Types de tâche

**Purement typographiques** : `--type-badge-bg` (encre à 8 %) et
`--type-badge-text` (`--text-soft`), identiques pour les trois. Le mot dit déjà
« dev » ou « support » — lui donner en plus une teinte, c'était trois pastilles
de couleur de plus par ligne pour zéro information supplémentaire.

### Les trois séries de données

`--dot-dev` (l'accent) · `--dot-support` (**une ocre**) · `--dot-autre` (neutre).

La première version était une **rampe** : une seule teinte, trois valeurs — dev /
support / autre n'étant pas des natures opposées mais des **parts d'un même
total**. Le raisonnement tient tant qu'on **empile** : dans une barre ou une aire
cumulée, les bandes se touchent, et deux valeurs voisines se distinguent par leur
frontière. Il tombe dès qu'on **superpose**. En mode « séparé », trois courbes qui
se croisent au milieu d'un cadre ne sont plus séparées par rien : deux valeurs
d'un même bleu deviennent la même ligne, et la lecture qui justifiait le mode
(« le support monte-t-il pendant que le dev descend ? ») devient impossible.

Le support prend donc sa propre teinte. **C'est la seule dérogation à « un
accent, un tampon », et elle est bornée** : une *teinte de données* ne vit que
dans un graphique légendé — jamais sur un contrôle, jamais sur un état. L'ocre
est choisie **loin du minium en teinte** (31° contre 7°, et nettement moins
saturée) : le tampon reste le seul rouge de l'app, et rien de ce qui se lit dans
une rétrospective ne peut passer pour un « maintenant ».

La troisième série reste **neutre** : trois teintes franches feraient trois
sujets sans rapport là où il n'y a qu'un total et ses parts. Elle est dérivée vers
la **surface**, jamais vers l'encre — vers l'encre, elle s'inverserait en thème
sombre.

### Intensité (rythme de Stats)

Cinq paliers `--heat-0..4` **dérivés de `--accent`**, du vide au plein. Jamais de gradient
arc-en-ciel : l'intensité est une seule dimension, elle se lit en une seule teinte.

### La marque — « le repère »

Deux formes, un accent : **une barre souple** (le temps tracé) et **un trait
minium à angles vifs** (l'arrêt). C'est la thèse de l'app en deux rectangles —
un intervalle, et le moment où il s'arrête.

```
 ▭▬▬▬▬▬▬▬▬▬▬▭ ▮      barre : x 5,8 → 21 · h 7,6 · rx 3,8 (pilule pleine)
                     arrêt : x 23 → 26,2 · h 7,6 · rx 1,2 (angles vifs)
```

Ce qui a été écarté, et pourquoi — c'est le plus utile à savoir :

| Piste | Écartée parce que |
|---|---|
| une rangée de trous (la perforation) | se lit comme des **points de suspension** |
| une piste + un segment + un repère | **trois** éléments : illisible à 16 px |
| un intervalle borné à deux caps | dessine un **H**, et l'app commence par un S |
| des colonnes qui montent | se lit comme un **graphique**, pas comme un chrono |
| l'arrêt en pilule, collé à la barre | se lit comme un **interrupteur** |

Les règles qui restent : **deux éléments au maximum** (à 16 px on distingue une
silhouette et un accent, pas davantage) ; **marges gauche et droite égales**
(5,8) pour que la marque ne penche d'aucun côté ; et **aucune lettre**, le
wordmark dit déjà le nom juste à côté.

La marque existe en trois exemplaires qu'il faut garder synchrones :

- `index.html` (en-tête) — SVG inline peint avec les **jetons**
  (`var(--text)` / `var(--bg)` / `var(--stop)`) : elle bascule avec le thème
  sans qu'aucune valeur ne soit recopiée ;
- `assets/icon.svg` (favicon) — **couleurs en dur** et `prefers-color-scheme` :
  un favicon n'a pas accès au CSS de la page ;
- `assets/icon-{192,512}.png` + `apple-touch-icon.png` — **plein cadre** sur
  l'encre, contenu à 94 % (rayon maximal 10,2 pour les 12,8 de la zone sûre
  *maskable*).

### Couleur de tâche (libre)

Chaque tâche porte sa couleur (pastille + segment de timeline), attribuée cycliquement
**par catégorie** (`PALETTES` dans `core/constants.js`) et modifiable librement :
dev = froides (bleu de Prusse, sarcelle), support = chaudes (minium, terre, ambre),
autre = neutres chauds. Les teintes sont **rabattues** : saturées, elles cassaient le
papier et arrivaient plus fort que le chrono, qui doit rester le point le plus vif.

Un libellé posé **sur** une couleur de tâche ne peut pas choisir sa couleur en CSS (la
palette est libre) : `utils/color.js` calcule la luminance et la vue pose `on-dark` /
`on-light`. Le seuil (0,198) est le point d'équilibre des contrastes WCAG entre un texte
blanc et un texte encre — calculé, pas tâtonné.

Au point d'équilibre, les deux choix valent ~4,15:1 : il existe donc une bande de
luminance où **aucun** texte ne passe le seuil. Les teintes de `PALETTES` sont
choisies hors de cette bande (cinq d'entre elles ont été décalées de quelques
points pour cela). Une couleur saisie à la main par l'utilisateur peut toujours y
tomber — c'est le prix d'une palette libre, et `color.js` prend alors le meilleur
des deux.

---

## 2 · Typographie

**Une seule famille : IBM Plex Sans** (variable 400-700), chiffres **tabulaires** posés
sur `<body>`. Jusqu'en décembre 2026 l'app en parlait quatre — Bitcount (police à points)
pour les chiffres, Archivo pour les titres, Plex Sans pour le corps, Plex Mono pour les
libellés — et c'était la première raison pour laquelle elle avait l'air d'un gadget.

| Jeton | Vaut | Emploi |
|---|---|---|
| `--font-display` | Plex Sans | les nombres (600, interlettrage `-.01em`) |
| `--font-head` | Plex Sans | titres de page et de bloc (600) |
| `--font-body` | Plex Sans | corps, UI, noms de tâche |
| `--font-data` | Plex Sans | libellés, axes, plages horaires |

Les quatre jetons restent pour nommer l'**emploi** : changer la voix d'un emploi se fait
en un endroit.

### Échelle de texte

La hiérarchie se fait à la **taille et à la graisse**. Plancher : **11 px**.

| Usage | Taille | Graisse |
|---|---|---|
| Nombre de tête (Stats, Saisie) | ~40–56 | 600 |
| Titre de page | 28–38 | 600 |
| Total du jour (rail), durée d'une tâche | 20–26 | 600 |
| Chrono de l'en-tête | 19 | 600 |
| Titre de bloc (`.block-title`) | 15, en **phrase** | 600 |
| Corps, noms | 14 | 400 / 600 |
| Aide (`.hint`), sous-titres | 12–12,5, `--text-faint` | 400 |
| Micro-libellé (en-têtes de colonnes, type) | 11, capitales, `.06em` | 500–600 |

Les capitales espacées sont **rares** : en-têtes de colonnes, étiquettes de type. Un titre
de bloc, une aide, un libellé de carte s'écrivent en phrase.

---

## 3 · Espacement & rythme

Échelle en **multiples de 4** (`--sp-1` 4 → `--sp-7` 48) ; l'espace fait le travail des
bordures. Gouttière de page `--sp-5`, respiration entre sections `--sp-7`. La gouttière de
scroll est réservée en permanence (`scrollbar-gutter: stable`) : pas de saut entre onglets.
Largeur de contenu **1180 px** (1320 au-delà de 1500 px), Réglages **1000 px**.

---

## 4 · Rayons & élévation

Resserrés par rapport aux « pilules » d'origine : l'app se lit comme un **instrument de
mesure**, pas comme un widget. Les pilules restent pour ce qui se clique.

| Jeton | px | Usage |
|---|---|---|
| `--radius-lg` | 16 | cartes héros, modales, panneau des mémos |
| `--radius` | 12 | cartes, blocs, gros boutons |
| `--radius-sm` | 9 | sous-blocs, segments de timeline, champs |
| `--radius-xs` | 7 | éléments fins |
| `--radius-pill` | 999 | onglets, chips, nav de jour, boutons ronds |

**Élévation — trois niveaux, en couches, jamais une ombre écrite sur place.** Chaque niveau
cumule un **liseré** d'un pixel (`--edge` : le bord net, et le seul repère en sombre, où une
ombre noire ne se voit pas sur l'ardoise), une ombre de **contact** serrée et une ou deux
ombres **larges et pâles** (la hauteur). Une ombre unique et floue bave ; des couches
dessinent. Toutes les teintes viennent de `--edge` et `--shade-1..3`.

| Niveau | Jeton | Couches | Emplois |
|---|---|---|---|
| 1 · posé | `--shadow-card` | liseré · 1/2 · 2/6 | cartes, pilules papier, bulle de l'œil |
| 2 · flottant | `--shadow-pop` | liseré · 1/2 · 4/10 · 14/28 | popovers, infobulles, toast |
| 3 · recouvrant | `--shadow-modal` | liseré · 2/4 · 10/20 · 28/56 | modales **et** panneau des mémos |

La modale et le panneau des mémos sont la même espèce (ils recouvrent l'app) : même
ombre, même rayon (`--radius-lg`), même titre (18 px / 600), même bouton de fermeture.

---

## 5 · Textures & mouvement

**Aucun ornement.** Grain de fond, perforations, trames de points des pistes, glyphes
dot-matrix et scène « moment de la journée » ont été retirés à la refonte. Restent :

- **Hachures** (`--hatch-img`, 8 % d'encre) : le **manque** — trous de la timeline, repère
  d'un trou dans « Temps non tracé », « à compléter » de la Saisie.
- **Graduation horaire** : `--rule-hour` (12 %) toutes les heures, `--rule-hour-maj` (24 %)
  toutes les deux.
- **Filet de liste** (séparateurs de lignes) : `1px solid var(--hairline)` (8 % d'encre).
  Le pointillé d'avant était un ornement.
- **Plus de fond réactif au curseur** (`BgDots`, retiré en v19) : un effet qui suit la
  souris décore, il ne mesure rien.

### Mouvement
**2D, court, et le clic est une source — pour les boutons.** Rien ne grossit ni ne rétrécit : on glisse de
quelques pixels, on fond, on se colore. Les ressorts et les zooms (déc. 2026) ont été
retirés : jugés lents et mous. Une valeur qui change toute seule (le chrono) ne s'anime
pas. Tout le JS d'animation est dans `ui/motion.js` (WAAPI).

| Où | Ce qui bouge | Durée | Pourquoi |
|---|---|---|---|
| Appui sur un bouton | **point de clic** : une tache de l'encre du bouton (`currentColor`, 16 %) part au tiers de sa taille et s'étale depuis le doigt, s'efface au relâché ; un état changé par le clic est instantané (`:active` sans transition) | .22 s + .18 s | la couleur répond là où l'on touche, dès la première image |
| Modale | voile : sa teinte monte ; carte : 8 px de glissé, l'encre en 120 ms | .2 s · sortie .12 s | simple : le cercle depuis le clic faisait effet |
| Popover (timeline, Saisie) | 6 px de glissé depuis ce qu'on a cliqué ; feuille basse sur téléphone | .2 s · sortie .12 s | même geste que la modale |
| Thème | cercle depuis le bouton (View Transition) | .36 s | le seul changement qui touche toute la page |
| Onglets | le trait glisse ; le contenu glisse de 8 px depuis l'onglet quitté (`nudge`), **sans opacité** ; la timeline commune ne bouge pas | .18 s | lisible dès la première image : un fondu faisait « chargement », donc lent |
| Écrans (réglages, guide, outils) | glissé de 8 px (`nudge`) : depuis la droite à l'ouverture, la gauche au retour | .18 s | à pleine encre : un fondu partiel se lisait comme une latence |
| Sommaire d'une page (`PageNav`) | trait d'accent vertical qui glisse ; clic = défilement doux | .18 s | le trait des onglets, à la verticale |
| Changement de jour | même `nudge` : la veille arrive de la gauche, le lendemain de la droite | .18 s | l'œil voit que la page a changé, sans attendre |
| Plis (terminées, « Créer un segment », champ Tâche, faits) | hauteur + opacité | .18 s · repli .13 s | le contenu pousse, il ne saute pas |
| Choix d'un `.chip-group` | la pastille active glisse | .2 s | la sélection se déplace |
| Panneau des mémos | 16 px depuis la droite | .2 s · sortie .12 s | il vient de son bord |
| Toast | monte de 12 px (transition : un second message ne rejoue rien) | .22 s · sortie .14 s | — |
| Ligne qui apparaît (tâche, mémo) | `rowIn` (opacité + 6 px) | .2 s | seule la NOUVELLE ligne entre |
| Démarrer ↔ Pause, icône du thème | `glyphSwap` (icône seule : échelle .25 → 1, flou 4 px) | .2 s | la seule échelle de l'app, sur un glyphe de 16 px |
| Pastille de la tâche en cours | `liveWake` puis `livePulse` | .9 s, puis 1,9 s | « ça tourne » — le seul mouvement permanent |

Courbes : `--ease` (couleurs, survols), `--ease-out` = `EASE.out` (`cubic-bezier(.23, 1, .32, 1)` :
toute arrivée), `EASE.exit` (départs), `--ease-swap` (permutation d'icône). Une sortie est
toujours plus courte que l'entrée. **Réactivité d'abord** : rien de ce qui répond à un clic ne
part pâle ni n'attend — un fondu sur du contenu se lit comme de la latence. Sur une carte qui s'ouvre, l'opacité arrive **avant** le
glissé (120 contre 200 ms) : translucide un instant seulement.

`prefers-reduced-motion` neutralise l'ensemble.

---

## 6 · Composants

### En-tête collant et instrument
Une bande collante : **marque · instrument · total du jour · outils**. L'instrument
(`.control`) est la seule carte de l'en-tête, une pilule de 46 px : pastille de la tâche
(clic = éditer), nom, type et « depuis HH:MM », **chrono** (19 px, encre), puis quatre
actions — **Démarrer** (aplat d'accent, le seul de l'app ; « Pause » en encre inversée
quand ça tourne), Terminer, Nouvelle, Reprise (ronds, icônes Lucide, raccourci dans
l'infobulle). Le total du **jour réel** suit, décimal et Jira dans son infobulle. Les
outils sont des icônes nues ; la sauvegarde ne parle que par une pastille minium quand il
est temps.

Le **chrono dit le temps de la tâche aujourd'hui** (c'est ce qu'on reporte le soir) ;
le cumul de tous les jours est dans son infobulle. Quand ça tourne, le **titre du
document** devient « 1:12 · MOD-140 » — l'onglet et la barre des tâches montrent le
chrono quand on travaille ailleurs.

Quand ça tourne : **la pastille bat** (`livePulse`), et c'est tout. Pas de chrono en
minium. En pause, « En pause » apparaît et le nom passe en encre douce.

**Une grille à trois colonnes** : marque · instrument · bord droit (total + outils).
Dès 1500 px, la colonne de gauche réserve la largeur du bord droit (304 px mesurés,
340 avec le bouton du repos des yeux) : l'instrument tombe au centre de la page.
Quand l'instrument rétrécit, « depuis 13:34 » puis le type s'effacent (container
query) : le nom, qui porte la clé Jira, garde la place ; son infobulle dit le reste.

Sous 960 px, l'instrument passe sur sa propre rangée, pleine largeur ; sous 520 px,
Démarrer perd son mot et le nom de l'app disparaît.

### Repos des yeux : une bulle à anneau
Une **bulle ronde de 46 px à gauche de l'instrument**, à sa hauteur, pas une bande ni
un outil : elle n'est ni un réglage ni un fichier, elle ne vit donc pas avec eux. Sous
960 px elle remonte sur la rangée de la marque. La bande pleine largeur sous
l'en-tête qui l'a précédé a été jugée trop grosse pour une fonction d'appoint, et
son « 1:08 d'écran continu » faisait doublon avec le chrono. Le détail (temps
restant, écran continu) vit dans l'infobulle.

| | Fond | Contenu | Anneau |
|---|---|---|---|
| Chrono à l'arrêt | `--surface` | œil pâle, inerte | vide |
| En attente | `--surface` (teinté au survol) | œil | `--accent`, ce qui reste avant le repos |
| Le repos | `--stop-wash` | le décompte des secondes, à la place de l'œil | `--stop`, ce qui reste du repos |

- **L'anneau se vide**, avant le repos comme pendant : la couleur dit ce qui reste,
  comme toutes les jauges de l'app.
- **Le tampon pour les secondes du repos seulement**, le seul moment où l'app demande
  quelque chose *maintenant*.
- **Taille figée** : le décompte prend la place de l'œil, rien ne bouge.
- **Cliquable dans les deux états**, même geste : *prendre* le repos, ou l'*achever*.
  La phrase « Regardez au loin, à 6 mètres » est annoncée (`aria-live`) et dans
  l'infobulle.

### Lignes de listes (tâches du jour, onglet Tâches, table Segments)
Grille, jamais flex, et **la durée en dernière piste** — collée au bord droit, à la même
abscisse sur toutes les lignes, quel que soit le nombre d'actions (une tâche avec lien en
a une de plus) et quel que soit l'état de survol. C'est la colonne du nom, la seule
élastique, qui absorbe les variations. Des chiffres tabulaires qui ne s'alignent pas, dans
un compteur de temps, c'est le détail qui trahit tout le reste.

Ne restent visibles que les **contrôles de cycle de vie** ; copie, lien et édition se
révèlent au survol — retirés du flux (`display:none`), pas rendus transparents : masqués
mais présents, ils réservaient 200 px de vide au bout de chaque ligne. Sans survol
possible (tactile), tout reste visible.

La ligne en cours : son fond recule d'un cran et **sa durée passe en `--stop-ink`**.

### Onglets · nav de jour · chips

**Onglets** : du texte (14 px), l'actif en encre 600 avec un **trait d'accent** de 2 px
dessous, le tout sur un filet d'un pixel. Alignés à gauche, au-dessus du contenu. Le
trait est **unique** et glisse d'un onglet à l'autre (`TabsView` pose `--ind-x` /
`--ind-w`) ; chaque onglet porte son libellé en `data-text`, doublé invisible en 600,
pour que le passage en gras ne pousse pas les voisins.

**Interrupteur compact** (`.switch-mini` + `input.sw.sw-sm`) : le libellé puis un petit
interrupteur, à droite d'un titre de bloc (« Arrondi »). Plus de case dans une pilule :
elle se lisait comme une case à cocher de liste.

| Étage | Rendu | Où |
|---|---|---|
| action principale | aplat `--accent` + `--accent-text` | le bouton Démarrer, et rien d'autre |
| sélection secondaire | **lavis** `--accent-wash` + `--accent` + anneau 1,5 px | chips, jours travaillés, contrôle segmenté, sous-nav des Réglages, interrupteur en pilule |

L'anneau est réservé au choix **unique** — pour une sélection multiple (les jours
travaillés), cinq pilules cerclées côte à côte font un feston : le lavis seul suffit.

**Nav de jour / semaine** (`.daynav`) : une pilule de papier `‹ date ›`, date en 600 ; à
sa droite « Aujourd'hui », puis, poussé à droite, ce que la journée **prévoit** (durée
planifiée + créneaux).

Exception : dans la légende du graphe d'évolution, « actif » veut dire « série
affichée », pas « option choisie » — ni lavis ni anneau, l'opacité des séries masquées
suffit.

### Réglages
Grille à deux colonnes : **sous-nav collante** (la section visible s'allume) + contenu.
**Une ligne = un réglage** (`.set-row`) : libellé et explication à gauche, contrôle aligné
à droite. C'est cette colonne de droite qui rend la page lisible. Interrupteurs dessinés
sur l'`input` lui-même (`appearance:none` + `::after`) — le JS ne connaît que `.checked`.
**Un groupe = une carte** : à nu sur le fond de page, les cinq groupes se suivaient sans
frontière, et seuls les titres minuscules disaient qu'on avait changé de sujet.

### Exceptions de date
Une ligne = **une période**, pas une date : les dates consécutives au même planning sont
regroupées (« du lun. 10 au ven. 21 août »), et le « × » retire la période entière. Le
libellé étant une phrase, `.ov-item.rng` annule le `text-transform: capitalize` de
`.ov-name` (qui frappe chaque mot) ; la capitale initiale est posée en JS.

### Pile de précédence des horaires
Les trois niveaux (base, jour de semaine, date) affichés **pour une date de référence**, le
gagnant cerclé d'encre, plus un **ruban** dessinant le planning retenu à l'échelle. Lecture
pure de `Settings.blocksFor()` : aucune règle n'est réimplémentée dans la vue.

### Outils
**Un outil = une carte.** La saisie du convertisseur **est** l’afficheur (chiffres forts). Les
quatre formats sont des cartes copiables, Jira devant sur `--accent-wash`. Le calcul
brut/net **se dessine** : un ruban montre l'intervalle en hachures et, par-dessus, les
portions comptées en encre (`TimeCalculator.workRangesBetween`).

### Stats
**Trois blocs, deux commutés.** Une tête de période, un graphique, un détail. L'onglet
en comptait sept, empilés : `byType` y était dit quatre fois (légende du bandeau, chips
du graphique, graphique lui-même, bloc « Par type »), le total trois fois, et le récap
hebdomadaire redisait trait pour trait ce que le graphique montrait déjà à son grain par
défaut. Commuter n'est pas une économie de place : deux découpages du même total, l'un
sous l'autre, se lisent comme deux mesures différentes.

**Une tête de période, pas deux rangées** : navigation, bandeau inversé et couverture
vivent dans une seule carte. Le bandeau porte le nom de la période (« S37 ») et ses
bornes (« 7 – 13 sept 2026 ») — l'un ne se lit pas sans l'autre — le total en chiffres forts
jusqu'à **78 px**, puis l'écart et la composition à droite. Sur fond inversé la barre se
nuance en `currentColor` : les couleurs de type y seraient illisibles.

Sous le chiffre, **une seule note, et c'est une part** : la couverture. Les cinq tuiles
d'avant avaient toutes le même poids, aucune ne répondait à « ai-je fait mes heures ? »,
et « Série » ne suivait même pas la période affichée. Elle gagne une **troisième part**,
le temps non tracé, en **hachures** — le manque se dessine, il ne se peint pas. Deux
réglages en découlent : la piste passe à 12 px et la trame se resserre, parce que
`--hatch-img` est calibrée pour de grandes surfaces (les trous de la timeline, 18 px) et
ne rendait ici que 7 % d'amplitude, c'est-à-dire une piste vide.

**Le graphique est en barres, pas en courbe.** Douze périodes nommées et discrètes ne
forment pas un continuum, et une courbe lissée entre deux semaines invente des valeurs
qui n'existent pas. Deux repères seulement — le plafond (l'échelle) et la moyenne (le
niveau) —, pas de grille. La période affichée se marque à l'**anneau** sur lavis, comme
tout choix unique ; elle est toujours la colonne de droite, d'où l'étiquette de moyenne
calée à gauche.

**Une ligne dépliée est un tiroir ouvert, pas une sélection** : elle recule en
`--surface-2`, jamais en lavis d'accent — le lavis est réservé au choix unique, et il
coûtait cher (`--text-faint` n'y passe qu'à 4,45:1, sous le seuil). Une tranche vide se
dit en **encre**, jamais en `opacity`, et son bouton de copie n'est pas grisé : il
n'existe pas — un contrôle désactivé n'a rien à copier et son texte tombe sous le seuil.

### Rail Totaux (Journée)
Une réponse lue de haut en bas : **le chiffre** (34 px, « sur 7:30 »), **sa mesure**
(« 32 % de la journée tracée », puis la barre), **la légende** de la barre (une ligne
par type, puis « Hors tâche » et ses motifs en petit), et **ce qui manque** (creux « Non
tracé », un trou par ligne avec « Combler »). Journée sans trou : une ligne « Journée
entièrement tracée », sans creux.

### État vide de la journée
« Rien de pointé aujourd'hui » et les actions possibles en pilules **cliquables** qui
portent leur touche (`kbd` sur papier) : Espace (reprendre la dernière tâche, si elle
existe), N, R. Le matin, c'est là qu'on apprend les raccourcis.

### Panneau des mémos
Trois registres : le titre et le nombre de mémos ouverts ; **un** bloc de saisie en creux
(le texte, puis son rattachement en petit — « Sans tâche ▾ » — et la touche Entrée) dont
le focus est un liseré d'**accent** (comme le convertisseur des Outils : le champ prend le
focus à l'ouverture, un anneau minium s'y lisait comme une erreur) ; la liste. Pas de
carte par mémo : des lignes séparées par un filet, une **case ronde** (anneau d'encre ;
cochée, disque d'accent et sa coche), la croix révélée au survol à sa place. Les faits
sous un pli « Faits · n », replié par défaut. Même composant dans la modale de tâche.
Le texte se corrige sur place : un clic le change en champ creux à liseré d'accent.
**Échéance** : à côté de « Sans tâche ▾ », un « Date » (icône agenda) de même taille, qui passe à
l'encre une fois daté et déplie en place trois raccourcis (Aujourd'hui, Demain, lundi
prochain), « retirer » en icône, puis jour et heure. Sur une ligne, l'échéance se lit
sous le texte, en 12 px (« Demain · 14:00 »), et se règle par le même choix déplié sous
la ligne. Dès qu'un mémo ouvert est daté, la liste se range en groupes à micro-titre
(En retard · Aujourd'hui · À venir · Sans date). **Le minium n'y marque que le retard** :
le micro-titre « En retard », l'échéance dépassée, et le compteur de l'en-tête qui passe
de l'accent au tampon — rien d'autre ne crie.

### Cohérence des petits contrôles
- **Cocher un élément d'une liste** (mémo fait, case saisie dans Jira) : la case ronde
  `input.check`, partout. **Oui / non** : l'interrupteur `input.sw` (`sw-sm` en petit,
  ex. « Garder dans la liste »). Plus aucune case native.
- **Étiquettes** (type, terminé, brut, hors tâche) : une seule pilule, capitales 11 px.
- **Choix unique d'une vue** (grain, mode, regroupement) : le `.chip-group` segmenté, actif
  en lavis + anneau. **Filtre multiple** (types de l'onglet Tâches) : lavis sans anneau,
  l'exclu redevient neutre — jamais estompé par l'opacité.
- **Types** écrits « Dev / Support / Autre » en prose et légende, « DEV » en étiquette.
- **Pastilles de couleur** : carré arrondi partout (instrument, Saisie, infobulles, filtres).
- **Titres de carte en phrase** : les groupes de l'onglet Tâches (« Dimanche 6 décembre »)
  comme les autres, plus en capitales espacées.
- **« sur »** : une cible se dit « / 7:30 », dans Totaux comme dans la Saisie.
- **« Aujourd'hui »** recule de la même façon sur les trois navigateurs.
- **Indisponible** : un bouton désactivé s'efface par l'encre (`--text-faint`), garde son
  fond et sa place. Plus d'opacité, plus de contour.
- **Le ton** : l'interface **vouvoie** (modales, aides, réglages), le Guide **tutoie**.

### Barres de part
Une seule grammaire pour toute proportion, quel que soit l'écran : piste en encre à 8-10 %,
remplissage plein, coins en pilule. Emplois : part d'une tâche dans la journée, composition
et couverture du jour (une seule barre dans le rail Totaux : une part par type, puis le
hors tâche, sur la piste de l'horaire), semaines des Stats, jauge de couverture,
composition de la période, occupation du stockage.

### Champs de formulaire
Pas de bordure : le fond enfoncé suffit. Focus d'un **champ** = un filet d'accent intérieur
(`--field-focus`) : on y écrit, ce n'est pas une alerte. L'anneau minium reste celui des
**boutons** au clavier. Select au chevron maison.
Saisie de données (`.tinput`). Jours travaillés = pilules.

---

## 7 · Timeline & temps (RÈGLES MÉTIER)

### 7.1 Fenêtre & modèle horaire
- **Fenêtre d'affichage** : calculée par `TimeCalculator.timelineWindow(day)` — les plages
  ouvrées du jour, **élargies** aux segments qui débordent (nuit, heures sup). Pas de
  bornes fixes.
- **Horaires ouvrés** sur **3 niveaux** (§ Réglages) : base (`arrival` / `departure` +
  `lunch` et sa fenêtre `lunchStart` / `lunchEnd` + `workDays`) < `weekdayHours[isoDow]` <
  `dateHours["YYYY-MM-DD"]`. Le plus spécifique **défini** l'emporte ; `[]` = jour non
  travaillé. Les trois niveaux se **saisissent de la même façon** : arrivée, départ, pause
  ou non. Une **période** de dates n'est pas un quatrième niveau : elle s'écrit expansée
  dans `dateHours` et se regroupe à l'affichage.
- **Bande déjeuner** : superposition `--lunch-overlay` sur l'intervalle entre deux plages,
  nommée « pause » quand elle est assez large. Elle n'existe donc qu'à partir
  de **deux créneaux** — c'est-à-dire seulement quand il y a une vraie pause : une journée
  continue n'en rend aucune.
- **Graduation** : un filet par heure dans la piste, et une **règle graduée sous la piste**
  (un trait par heure, plus haut toutes les deux). La règle est *sous* la piste parce que
  les blocs couvrent tout dès qu'une journée est bien remplie.
- **Repère « maintenant »** : trait 2 px `--stop` + pastille d'heure, recalée sur le bord
  quand elle s'en approche (la piste est en `overflow:hidden`).

### 7.2 Temps « ouvré » vs « brut »
- Par défaut, Stint ne compte que le temps **dans les horaires** (pause comprise) → temps
  **ouvré**. Un chrono oublié du vendredi au lundi ignore le week-end.
- La case **`brut`** d'un segment **désactive le rognage** → temps réel écoulé.
- `workRangesBetween(s, e)` rend les portions comptées ; `workedMs()` en est la somme. Le
  ruban des Outils et le calcul partagent donc exactement la même règle.

### 7.2 bis Un segment ne grossit jamais ce qu'il montre
Sur une piste d'un millier de pixels pour huit à treize heures, **un pixel vaut une
demi-minute**. Un bloc dessiné plus large que sa durée fait mentir la piste — et,
quand le segment est en cours, le fait **dépasser le repère « maintenant »**, ce qui
est proprement impossible et se voit tout de suite.

Le plancher est donc en **pixels, en CSS** (`.tl-seg { min-width: 3px }`, de quoi
ne pas disparaître) ; le garde-fou JS ne sert qu'à ne jamais écrire `width: 0%` et
doit rester **sous** ce plancher. Et surtout : **aucun padding horizontal sur
`.tl-seg`** — avec `box-sizing: border-box`, le padding impose un plancher de
largeur qui ignore `min-width` (cf. CLAUDE.md §11). L'inset qui dégage le texte
des poignées vit sur les libellés, en marge.

### 7.3 Segments — édition directe sur la timeline
- Un **segment** = `{ taskId, start, end, raw }` ; `end:null` = en cours.
- Chaque segment porte **son nom et sa durée à l'intérieur** dès qu'il est assez large
  (7,5 % de la piste pour le nom, 12 % pour la durée). En dessous, rien : un texte rogné au
  milieu d'un mot ne vaut pas mieux que pas de texte.
- **Poignées** sur chaque bord (15 px, `touch-action:none`) ; le segment en cours n'a que
  la poignée gauche. **Snap à 5 min**, contraint par les voisins et les bornes d'horaires.
- Pendant un glisser, `render()` est court-circuité : un seul rebuild propre au relâchement.

### 7.4 Temps non tracé (les « trous »)
**Calcul —** tout intervalle libre **≥ 5 min** dans les plages ouvrées, borné à *maintenant*
pour le jour courant (`gapsForDay`).

**Sur la timeline —** zone cliquable **ambre dès le repos** (`--pause-wash` + filet), label
`+ durée` si large. C'est une invitation, pas un détail à découvrir au survol.

**Popover de remplissage** (clic sur un trou) : prolonger le segment de gauche, prolonger
celui de droite, ou créer un segment qui remplit exactement le trou. Chaque action ferme le
popover et confirme par un toast.

**Bloc latéral « Temps non tracé » —** carte **ambre** à gros chiffre, liste des trous avec
bouton `Combler`, et passage au **vert** quand il n'y a plus rien à combler.

**Couverture —** juste en dessous : la part de la journée **planifiée** effectivement
tracée (`plannedMsForDay`). Pourcentage en chiffres forts, piste, et les deux termes du rapport
en clair. Masquée les jours non travaillés (sans dénominateur, une barre vide raconterait
un retard imaginaire) ; la piste plafonne à 100 %, le pourcentage dit la vérité.

---

## 8 · Copie & format Jira (RÈGLES)

Partout, **deux formats copiables** (toast de confirmation) :
- **Décimal** — heures à 2 décimales (`1.5`).
- **Jira** — unités `w / d / h / m`. En mode auto, `1d` = durée ouvrée de la journée de
  base et `1w` = nombre de jours travaillés ; sinon, les valeurs saisies.

L'**affichage** des durées est en `H:mm` (`Formatter.clock`) ; la **copie** reste en décimal
et en Jira. Ne pas confondre les deux.

Points de copie : par tâche, par segment, par groupe (récap Jira `nom — durée`), par
semaine, dans le convertisseur et dans le calcul brut/net.

---

## 9 · Navigation & écrans

- **Onglets de contenu** : Journée · Segments · Tâches · Stats.
- **Écrans plein** : App, **Réglages**, **Guide**, **Outils** — ouverts depuis le header.
- **Header collant** translucide, wordmark, instrument (chrono), total du jour, icônes
  Thème / Outils / Guide / Réglages.
- **Stats** : rétrospective pilotée par une **fenêtre d'analyse** unique (4 semaines ·
  3 mois · 12 mois · Tout) que tous les blocs suivent — bandeau de tête, cartes, évolution
  (aires empilées ou courbes séparées, lissage monotone), rythme (pastilles, 5 paliers),
  semaine par semaine (dépliable), répartition, top tâches, historique.

---

## 10 · Accessibilité & garde-fous

- **Contraste ≥ 4,5:1 pour tout texte** (≥ 3:1 au-delà de 24 px), vérifié sur le DOM
  **rendu** et non sur les jetons : le fond effectif se calcule en remontant les surfaces,
  opacités d'ancêtres et pseudo-éléments compris (cf. CLAUDE.md §9). Zéro défaut sur les
  six écrans, dans les deux thèmes — c'est un état à maintenir, pas un objectif atteint
  une fois.
- Ne jamais atténuer du texte à l'`opacity`, ni rabaisser `--text-faint` « pour faire
  discret » : pour reculer un élément, on réduit sa taille, on passe en capitales, ou on
  lui retire son fond.
- Anneau de focus minium visible partout ; cibles tactiles ≥ 30 px, ≥ 44 px pour les
  actions principales.
- `prefers-reduced-motion` coupe l'ensemble des animations.
- `tabular-nums` obligatoire sur toute durée.
- Texte sur couleur de tâche : classe `on-dark` / `on-light` calculée (§1).
- `[hidden]` est neutralisé globalement (`base.css`) : un élément `hidden` avec un
  `display:flex` resterait visible sinon.
- `color-scheme` suit `[data-theme]`, y compris forcé en inline pour la PWA installée.
