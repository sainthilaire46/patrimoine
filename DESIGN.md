# DESIGN.md — Saint-Hilaire (Lot 46) · Revue du Patrimoine

Référence permanente de l’identité visuelle et des règles front-end de **sainthilaire46.fr** (`sainthilaire46/patrimoine`, GitHub Pages).

> **Source de vérité CSS** : [`css/patrimoine-theme.css`](css/patrimoine-theme.css) (partagé sur `index.html`, `moulin_prat.html`, `moulin_ressegue.html`, `bernadette_benne.html`).

---

## 1. Direction artistique

**« Revue du Patrimoine »** : sobre, éditoriale, chaleureuse et intemporelle — évoquant le papier lin, la pierre calcaire du Lot, l’ardoise et la végétation du Ségala.

- **À privilégier** : grands espaces respirants, hiérarchie typographique claire, fonds mats/opaques, filets fins (`hairline`), photographies mises en valeur sans surcharge.
- **À éviter** : glassmorphism lourd sur du texte dense, néons/dégradés criards, cartes empilées sans hiérarchie, animations brusques.

---

## 2. Palette canonique (`--sh-*`)

| Rôle | Variable CSS | Valeur hex / rgba | Usage |
| :--- | :--- | :--- | :--- |
| Fond principal (Lin) | `--sh-parchment` | `#F6F3EC` | Arrière-plan général, barre de navigation |
| Fond secondaire (Pierre calcaire) | `--sh-stone` | `#ECE6DA` | Bandes alternées, encadrés doux |
| Surface (Papier) | `--sh-paper` | `#FBF9F5` | Cartes, fiches, blocs de lecture |
| Encre principale (Ardoise) | `--sh-ink` | `#1C211D` | Titres et texte courant |
| Encre secondaire | `--sh-ink-muted` | `#4E5650` | Légendes, métadonnées, sous-titres |
| Vert Ségala | `--sh-forest` | `#1F352B` | Boutons principaux, accents forts, sections sombres |
| Vert Ségala profond | `--sh-forest-deep` | `#15241D` | Pied de page, fonds contrastés |
| Laiton (accent) | `--sh-brass` | `#9A7440` | Liens accentués, repères typographiques |
| Laiton clair | `--sh-brass-light` | `#C6A46E` | Filets, bordures fines, accents sur fond sombre |
| Filet sombre | `--sh-hairline` | `rgba(28, 33, 29, 0.14)` | Séparateurs sur fond clair |
| Filet clair | `--sh-hairline-light` | `rgba(246, 243, 236, 0.18)` | Séparateurs sur fond sombre |

### Correspondance classes Tailwind (`index.html`)
Dans `css/patrimoine-theme.css`, certaines classes Tailwind sont volontairement remappées vers la palette canonique :
- `.bg-alabaster-50`, `.bg-stone-50` → `--sh-parchment`
- `.bg-alabaster-100`, `.bg-alabaster-200` → `--sh-stone`
- `.bg-emerald-950` → `--sh-forest-deep`
- `.bg-emerald-900` → `--sh-forest`
- `.text-emerald-950`, `.text-emerald-900` → `--sh-ink`
- `.text-bronze-500`, `.text-bronze-600` → `--sh-brass`
- `.text-bronze-400` → `--sh-brass-light`

---

## 3. Typographie

| Rôle | Variable CSS | Police | Graisses |
| :--- | :--- | :--- | :--- |
| Titres / Éditorial (`h1`–`h4`, `.font-serif`) | `--sh-serif` | `'Cormorant Garamond', Georgia, 'Times New Roman', serif` | 400, 500, 600, 700 (italique 400/500) |
| Corps de texte / UI (`.font-sans`) | `--sh-sans` | `'Source Sans 3', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` | 300, 400, 500, 600 |

- Interlignage courant : `1.65`
- Crénage titres : `letter-spacing: -0.01em`
- Courbe de transition : `--sh-ease: cubic-bezier(0.22, 1, 0.36, 1)`

---

## 4. Navigation & mise en page

- Barre de navigation (`#navbar`, `.glass-nav`) : **opaque**, sobre, **une seule ligne**, hauteur `78px`, fond `--sh-parchment`, bordure inférieure `1px solid var(--sh-hairline)`.
- Menu mobile (`#mobile-menu`) : hauteur `auto`, défilement interne `max-height: calc(100vh - 78px)`.
- Respecter un seul `<h1>` principal par page pour une hiérarchie sémantique propre.

---

## 5. Règles d’accessibilité & HTML moderne (obligatoires pour tout ajout)

1. **Images (`<img>`)** :
   - Attribut `alt` descriptif obligatoire (ou `alt=""` uniquement si purement décorative).
   - Ajouter `loading="lazy"` sur les images situées sous la ligne de flottaison (important vu le volume de médias du site).
   - Privilégier `width` et `height` explicites quand connus pour éviter les sauts de mise en page (CLS).
2. **Liens externes (`target="_blank"`)** :
   - Toujours accompagner de `rel="noopener noreferrer"`.
3. **Interactions clavier & focus** :
   - Conserver les styles `button:focus-visible` / `a:focus-visible` définis dans `css/patrimoine-theme.css`.
   - Pour les nouveaux éléments cliquables, utiliser `<button type="button">` ou `<a>` plutôt que `<div onclick="...">`.
   - Pour les nouvelles modales/visionneuses, privilégier l’élément natif `<dialog>`.
4. **Animations** :
   - Respecter `@media (prefers-reduced-motion: reduce)` déjà présent dans `css/patrimoine-theme.css`.
5. **Contraste** :
   - Éviter les gris trop clairs (`text-gray-300`/`400`, `text-slate-400`) sur fond `--sh-parchment` ou `--sh-paper` ; préférer `--sh-ink-muted` (`#4E5650`).

---

## 6. Note de cohérence sur `genealogie.css`

La page `genealogie.html` utilise actuellement une feuille dédiée (`genealogie.css`) avec des jetons distincts :
- Palette ambre/sépia (`#f9f7f2`, `#b45309`, `#7c2d12`, `#1e293b`)
- Polices `Playfair Display`, `Cinzel`, `Plus Jakarta Sans`

**Règle** : pour toute *nouvelle* page ou refonte, utiliser en priorité `css/patrimoine-theme.css` et les variables `--sh-*` afin de converger vers une identité unique. Ne pas écraser `genealogie.css` sans validation visuelle dédiée.

---

## 7. Architecture du site

- `index.html` : accueil et navigation multi-sections du village (~580 Ko)
- `moulin_prat.html`, `moulin_ressegue.html`, `bernadette_benne.html` : pages patrimoine thématiques
- `genealogie.html`, `genealogie.css`, `genealogie.js` : rubrique généalogie
- `arbre/` : application d’arbre généalogique et atlas (publiée via pipeline dédié — ne pas retoucher les médias générés à la main)
- `atelier/` : module atelier
- `bulletin_adhesion.html`, `flyer_genealogie_2027.*` : supports associatifs et impression
