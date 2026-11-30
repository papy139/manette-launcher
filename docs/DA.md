# Direction artistique : Néon arcade

Choisie le 30/11/2026 (style 2 des maquettes, avec le logo du style 1 et le halo du style 3).
Tout écran de l'app suit ces règles. Si un besoin n'est pas couvert, on complète ce
document avant de coder, on n'improvise pas un style à côté.

## Principes

1. **Le jeu est la star.** L'interface est noire et neutre ; la couleur, l'image, la vidéo
   et la typo (via le logo officiel) viennent du jeu sélectionné. Changer de jeu change l'écran.
2. **Une seule couleur vive : l'accent**, extraite de la jaquette. Tout le reste est blanc cassé ou gris.
3. **Des angles, pas de rondeurs.** Formes droites ou à coin coupé. Aucune pilule, aucun
   bouton arrondi. Seule exception : les glyphes des boutons de la manette, qui copient la vraie manette.
4. **Lisible à 3 mètres.** Corps de texte ≥ 18 px en 1080p, libellés en capitales, contraste fort.
5. **Mouvement net.** Rapide, jamais mou, jamais de rebond. Le mouvement sert à montrer où on est.

## Couleurs

| Jeton | Valeur | Usage |
|---|---|---|
| `--bg` | `#060608` | fond de base |
| `--surface` | `rgba(12,12,16,.62)` + flou 18 px | panneaux (verre dépoli) |
| `--line` / `--line-2` | blanc 10 % / 18 % | filets, contours d'étiquettes |
| `--ink` | `#F2EFE8` | texte principal |
| `--ink-2` / `--ink-3` | `--ink` à 62 % / 34 % | texte secondaire / inactif |
| `--accent` | dynamique | sélection, bouton principal, halo, filets actifs |
| `--on-accent` | `#0A0A0A` | texte posé sur l'accent |

**Accent** : teinte dominante la plus saturée de la jaquette, puis saturation ≥ 72 % et
luminosité bornée entre 50 et 62 % pour rester lisible sur noir. Repli : `#E8E2D6`.

## Typographie

| Rôle | Police | Graisse | Règle |
|---|---|---|---|
| Titres, menus, chiffres | **Unbounded** | 700 / 900 | capitales |
| Texte, boutons, étiquettes | **Chakra Petch** | 500 / 600 / 700 | étiquettes en capitales, interlettrage .06em |
| Nom d'un jeu | **son logo officiel** | – | logo sombre → passé en blanc ; pas de logo → Unbounded 900 |

Échelle (en `rem`, la base suit la taille d'écran : `clamp(13px, 1.05vw, 30px)`) :
`0.8` légende · `0.95` étiquettes · `1.1` texte · `1.5` sous-titres · `2.6` chiffres.
Les deux polices sont libres (SIL OFL) et seront embarquées dans l'app, pas chargées depuis Internet.

## Formes

- **Coin coupé** (`--cut: .7rem`, en bas à droite) : boutons, panneaux.
- **Filet d'accent** de 3 à 4 px à gauche : ce qui est actif (panneau d'infos, onglet du menu).
- **Étiquettes** : rectangle, contour 1 px `--line-2`, texte en capitales.
- **Carte de jeu** : format 2:3, angles droits.

## Effets

- **Halo de sélection** : `0 0 0 2px accent, 0 0 2.4rem -.2rem accent, 0 1.6rem 3rem -1rem accent`.
- **Fond** : image « hero » floutée (48 px), saturée ×1,5, assombrie, halo d'accent au centre.
  Après 1,8 s sur un jeu, la bande-annonce (muette) prend le relais en fond.
- **Texture** : lignes de balayage de 3 px (14 %) et grain léger, sur tout l'écran.
- **Particules d'ambiance** à la couleur de l'accent. Certains jeux ont leur effet
  (neige, braises, bulles, feuilles), qui peut avoir sa propre couleur (feuilles vertes) :
  c'est l'endroit prévu pour les clins d'œil propres à un jeu.

## Son

- La bande-annonce du jeu sélectionné joue en fond : **35 %** du volume sur l'accueil, **85 %** dans la fiche.
- **Jamais de coupure sèche** : quand on change de jeu, l'ancien son descend en 1,2 s, le nouveau monte en 0,8 s.
  En ouvrant la fiche, c'est la même vidéo qui continue et le son qui monte (0,6 s).
- **Couper / remettre le son** : bouton View de la manette (les deux carrés), touche **S** au clavier.
  Le choix est mémorisé. Une icône haut-parleur en haut à droite montre l'état, un message confirme le changement.

## Mouvement

| Jeton | Durée | Usage |
|---|---|---|
| `--t-press` | 120 ms | appui sur un bouton |
| `--t` | 200 ms | sélection, carrousel, changement de rail |
| `--t-bg` | 250 ms | fondu du fond et de l'accent |
| vidéo | 300 ms | apparition de la bande-annonce |
| son | 600 à 1 200 ms | fondus sonores (voir Son) |

Courbe unique : `cubic-bezier(.2,.8,.2,1)`. Les entrées en cascade décalent chaque élément de 40 à 50 ms.
Si Windows demande de réduire les animations : pas de particules ni de vidéo automatique.

## Composants

- **Carrousel** : la carte sélectionnée est **au centre de l'écran**, agrandie, avec halo. Les autres
  sont plus petites, inclinées de 32° vers le centre, désaturées et à 45 % d'opacité.
- **Menu des rails** (à gauche) : Unbounded en capitales. Inactif en `--ink-3` ; actif en accent,
  avec une barre de 1,6 rem et son sous-titre.
- **Panneau d'infos** : verre dépoli, filet d'accent à gauche, coin coupé. Il contient le compteur
  (Unbounded), le logo, les étiquettes et les boutons.
- **Bouton** : rectangle à coin coupé, Chakra Petch 700 en capitales, glyphe manette à gauche.
  Principal = fond accent ; secondaire = fond blanc à 8 %. Dans une rangée de boutons qu'on parcourt
  à la manette, c'est le bouton **sélectionné** qui prend l'accent et le glyphe A.
- **Message** (toast) : en haut à droite, verre dépoli, filet d'accent à gauche, capitales, disparaît après 1,6 s.
- **Fiche jeu** : l'accueil s'efface, le fond devient net, puis la bande-annonce prend le relais.
  - À gauche : logo, développeur et année, puis « Pourquoi y jouer » (ton accroche), la description Steam, les étiquettes et les boutons Jouer / Marquer fini / Page du magasin.
  - À droite : un panneau de chiffres (temps joué, dernière partie, durée, Metacritic).
  - En bas : les captures d'écran ; en sélectionner une la montre en fond, et le son continue.
- **Glyphes manette** : A, B, X, Y = cercles ; LB, RB = rectangles à coin coupé.
- **Niveau manette** : icône de manette suivie d'un libellé en clair (« Fait pour la manette »,
  « Bien à la manette », « Jouable à la manette », « Plutôt clavier »). Pas de barres à décoder.

## À ne pas faire

Pilules et coins arrondis, dégradés violets, plus d'une couleur vive à l'écran, polices génériques
(Inter, Roboto, polices système), ombres molles et grises, animations de plus de 300 ms
(sauf la vidéo et les fondus sonores), et du texte descriptif sur l'accueil : les détails vont dans la fiche du jeu.
