# Direction artistique : Néon arcade 2

Version 2 (30/11/2026), faits révisés le 14/12/2026. Elle reprend ce qui a été validé en v1 : noir profond, couleur tirée de la
jaquette, logo officiel, halo de sélection, carrousel centré avec le menu des rubriques à gauche,
Unbounded + Chakra Petch, infos en icônes, bandes-annonces avec le son en fond, particules et
clins d'œil par jeu, roulette. Elle s'appuie aussi sur ce qui marche ailleurs
(Apple TV, Android TV, Xbox, PS5, Switch, Steam Deck, Netflix, Material 3, Fluent), sources en bas.

Tout écran de l'app suit ces règles. Ce document décrit le socle visuel et les écrans ci-dessous ;
Favoris (même grille que la bibliothèque), Random (le dé et la roulette) et Stats (chiffres et
activité) réutilisent les mêmes règles. Si un besoin n'est pas couvert, on complète ce document
avant de coder.

## Principes

1. **Instantané.** La navigation ne fait jamais attendre : 100 à 200 ms par mouvement, aucune
   animation bloquante. La Switch est la référence sur ce point.
2. **Le jeu est la star.** L'interface est noire et neutre. La couleur, l'image, la vidéo, la typo
   (via le logo) et l'ambiance viennent du jeu sélectionné, et toutes les surfaces en prennent une teinte.
3. **Un seul focus, impossible à rater**, à 3 mètres comme à 50 cm.
4. **Des mots clairs plutôt que des icônes à deviner.** Une icône est toujours accompagnée d'un mot.
5. **Une seule interface pour la manette, le clavier et la souris.** Elle s'adapte au dernier appareil
   utilisé, sans changer de mode à la main.
6. **Rien que des jeux.** Pas de publicités, d'actualités ou de tâches annexes entre l'utilisateur et ses jeux.
7. **Le son se respecte.** Volume bas par défaut, fondus, et on le coupe à tout moment d'une touche.

## Mise en page

- **Zone de sécurité : 5 %** de la largeur sur les côtés et de la hauteur en haut et en bas, comme
  sur Android TV et Xbox. Rien d'important n'en sort. Les fonds, eux, vont jusqu'au bord.
- **Barre du haut** : avatar et pseudo à gauche (un clic ouvre les paramètres sur le profil) ; au
  centre, les cinq sections (Accueil, Bibliothèque, Favoris, Random, Stats) qu'on change avec LB / RB ;
  à droite, la manette (allumée si une est branchée), la date et l'heure.
- **Accueil** : un **jeu en vedette** en haut (logo, infos, Jouer ou Installer / Fiche) et jusqu'à
  **six rangées** :
  - « Reprendre » : le dernier lancé d'abord ;
  - « Ajoutés récemment » : achetés ou installés ces deux dernières semaines (réglage « Jeux récents ») ;
  - « Installés » : prêts à lancer, seulement quand « Reprendre » est vide ;
  - « Jeux gratuits » : les offres en cours sur Epic Games et Steam (réglage « Jeux gratuits ») ;
  - « Pour ce soir » : le tirage du jour, où chaque vignette dit pourquoi elle est là (« Un de tes
    favoris », « Installé, jamais lancé », « Pas joué depuis N mois », « Valeur sûre », « Mieux à la
    manette », « À deux sur le canapé », « Une soirée suffit ») ;
  - « Pépites » : très bien notés par les joueurs, jamais lancés ; si plus de 12 candidates, la
    rangée se termine par la carte **« Relancer »** qui relance le tirage des pépites.

  Le **dé** est sur l'écran Random : « Lancer le dé » fait défiler une roulette, puis ouvre la fiche
  du jeu tiré. Les vignettes de l'accueil sont en paysage (image « header » de Steam). Les jaquettes
  verticales sont pour la bibliothèque.
- **Cadre média** : l'image nette du jeu, puis sa bande-annonce, ne s'affichent **que dans un cadre**,
  jamais en plein écran.
  - Sur l'accueil : une fenêtre en haut à droite aux bords fondus.
  - Dans la fiche : un cadre 16:9 net, qui accueille aussi les captures.
  - Le cadre glisse d'une place à l'autre (250 ms) en ouvrant la fiche.
  - Le reste du fond garde l'image floutée et teintée.
- **Bibliothèque** : grille de jaquettes (avec une carte « Ajoute-le » en fin de grille), filtres en
  onglets texte sur une ligne (Ma collection, Installés, Tout) et bouton « Trier et filtrer »
  (tri, ordre, magasin, genre, mode de jeu, durée, manette, réinitialisation) ; infos du jeu
  sélectionné en bas. La rangée sélectionnée
  reste en deuxième position à l'écran.
- **Fiche** : à gauche le logo, le développeur et l'année, « Ma note » (note personnelle, si elle
  existe), la description (tronquée selon la place, avec « Lire la suite »), les infos et les
  boutons ; à droite les chiffres, sans cadre, alignés sur un filet ; en bas les captures.
- **Paramètres** (touche M / bouton Start, ou clic sur le profil en haut à gauche) : panneau qui
  glisse depuis la droite. On y règle le profil, le son et les vibrations, l'affichage (effets
  d'ambiance, qualité graphique, thème, police, taille d'interface), la langue et la région, les
  clés API, le plein écran, la mise à jour, la veille et l'arrêt du PC.

## Couleurs

| Jeton | Valeur | Usage |
|---|---|---|
| `--bg` | `#060608` | fond de base |
| `--tint` | accent à 10 % dans `#07070A` (mélange OKLab) | voiles, panneaux, messages : la teinte du jeu partout |
| `--ink` / `--ink-2` / `--ink-3` | `#F2EFE8` / 64 % / 36 % | texte principal / secondaire / inactif |
| `--line` / `--line-2` | blanc 10 % / 18 % | filets |
| `--accent` | dynamique | focus, éléments actifs, bouton principal |
| `--on-accent` | noir ou blanc, calculé | texte posé sur l'accent |

**Accent** : teinte dominante la plus saturée de la jaquette, saturation ≥ 72 %, luminosité
50 à 62 %. Elle est ensuite **éclaircie jusqu'à un contraste ≥ 4,5:1** sur le fond (bleus et
violets foncés). Le texte posé dessus est noir ou blanc, selon ce qui contraste le plus.

## Typographie

| Rôle | Police | Règle |
|---|---|---|
| Titres, menus, chiffres | **Unbounded** 700 / 900 | capitales |
| Texte, boutons, infos | **Chakra Petch** 500 / 600 / 700 | infos en capitales, interlettrage .06em |
| Nom d'un jeu | **son logo officiel** | logo sombre → blanc ; pas de logo → Unbounded 900 |

**Taille de base : 1,2 % de la largeur de l'écran** (environ 23 px en 1080p, 46 px en 4K), sans plafond.
Aucun texte sous 0,78 rem. Ces valeurs suivent les minimums TV de Microsoft : 24 px en 1080p pour le texte secondaire.
Polices libres (SIL OFL), embarquées dans l'app.

## Effets d'ambiance

Chaque jeu a **son** effet, choisi par règles (appid, nom, tags, genre, description) et fixé à la
main pour certains jeux (`FX_BY_APPID`), dans une bibliothèque d'effets (palette, quantité, direction).
Neige, cendres, pluie, brume, braises, lucioles, feuilles (vertes ou
d'automne), pétales, papillons, bulles, ronds dans l'eau, traînées de vitesse, étincelles de combat,
confettis, symboles de cartes, pixels, bug d'image, étoiles, poussière.

Exemples :
- Left 4 Dead 2 → pluie (la campagne « Hard Rain ») ;
- Counter-Strike 2 → sable (Dust2) ;
- House of Ashes → cendres ;
- Balatro → symboles de cartes ;
- Portal → étincelles bleues et orange ;
- Life is Strange → papillons bleus.

**Quand les effets d'ambiance sont coupés** (ou sans jeu sélectionné), le fond reste calme, sans
particules. Les effets restent discrets (opacité faible), passent derrière le texte et se coupent
dans les paramètres.

## Formes et icônes

- **Coin coupé** (`--cut: .7rem`) sur les boutons. **Pas de pilule, pas de case** autour des infos.
- **Filet d'accent** (3-4 px) pour ce qui est actif : rubrique, section, paramètres, message.
- **Icônes au trait** 24×24, trait 1,8, bouts arrondis (style Lucide ou Tabler, licences libres),
  toujours avec un mot. Le positif (fait pour la manette, installé) prend l'accent, l'absent est grisé.
- **Glyphes de commande** : ils suivent le **dernier appareil utilisé**.
  - Manette : A, B, X, Y en cercles ; LB, RB, View, Menu en rectangles. Libellés officiels Xbox,
    **sans les couleurs Xbox**, pour garder une seule couleur vive à l'écran.
  - Clavier : touches dessinées (Entrée, Échap, F, M, S, Q, E).
  - Souris : « Clic », « Clic droit ».
  - Dans l'app : le jeu de glyphes Kenney Input Prompts (CC0, SVG).

## Focus (états)

| État | Rendu |
|---|---|
| Normal | 45 à 62 % d'opacité, désaturé |
| Sélectionné | ×1,06 (×1,08 pour les captures), anneau 2 px + halo d'accent, **reflet qui balaie la carte** (450 ms) ; à la souris, la carte s'incline légèrement en suivant le curseur |
| Appuyé | ×0,97 pendant 100 ms |
| Actif (onglet, rubrique, filtre) | texte en accent ou blanc + filet |
| Bord atteint | petit rebond de 160 ms + son grave : on comprend qu'on ne peut pas aller plus loin |

Le focus n'est jamais perdu : chaque rubrique garde sa position, un filtre vide renvoie le focus vers les filtres.

## Mouvement

| Jeton | Durée | Usage |
|---|---|---|
| `--t-press` | 100 ms | appui |
| `--t-focus` | 160 ms | sélection (proche du « fast » de Fluent, 167 ms) |
| `--t` | 200 ms | écrans, panneaux, rubriques |
| `--t-bg` | 250 ms | fond, accent |
| vidéo | 300 ms | apparition de la bande-annonce |

Deux courbes : standard `cubic-bezier(.2,0,0,1)`, et `cubic-bezier(.05,.7,.1,1)` pour ce qui arrive à
l'écran (valeurs Material 3). Jamais de rebond. L'entrée de l'app dure moins de 0,4 s.
Si Windows demande de réduire les animations (ou avec le réglage « Réduire les animations ») : les
transitions et animations CSS sont coupées. Les particules du canvas, les bandes-annonces et le
diaporama de captures ne suivent pas encore ce réglage (voir ROADMAP).

## Son

- **Sons d'interface générés** (aucun fichier) :
  - un tic aigu de 30 ms à chaque déplacement, plus grave en changeant de rubrique ;
  - deux notes montantes pour valider, descendantes pour revenir ;
  - un son sourd au bord ;
  - un cliquetis pour la roulette et un petit arpège quand elle s'arrête.

  Volume bas, réglable, désactivable.
- **Bandes-annonces** : elles démarrent **muettes** 1,2 s après l'arrêt sur un jeu.
  - Le son monte ensuite à 35 % sur l'accueil, 85 % dans la fiche, et 20 % sur les captures.
  - Fondus : 0,8 s à l'arrivée, 1,2 s au départ.
  - **View / S** coupe le son à tout moment.

## Souris et clavier

- **Souris** :
  - dans la grille et les rangées, le survol sélectionne et un clic ouvre la fiche ;
  - le clic droit revient en arrière ;
  - la molette fait défiler ;
  - le curseur se cache après 2,5 s d'inactivité, ou dès qu'on touche la manette.
- **Clavier** : flèches, Entrée, Échap ou Retour arrière, F (fiche), Q / E (sections), M (menu), S (son).
- On ne bascule les indications que sur une **vraie** action de l'appareil (les micro-mouvements de souris sont ignorés).

## À ne pas faire

Cases et étiquettes encadrées, pilules, coins arrondis, dégradés violets, plus d'une couleur vive,
polices génériques, ombres grises molles, animations de plus de 300 ms (sauf vidéo, reflet et fondus
sonores), son qui démarre fort, texte descriptif sur l'accueil, rails de publicités.

## Sources

- Apple, focus et mise en page tvOS : https://developer.apple.com/design/human-interface-guidelines/focus-and-selection
- Android TV, zones et focus : https://developer.android.com/design/ui/tv/guides/styles/layouts et https://developer.android.com/design/ui/tv/guides/styles/focus-system
- Microsoft, concevoir pour Xbox et la TV : https://learn.microsoft.com/en-us/previous-versions/windows/uwp/xbox-apps/designing-for-tv
- Microsoft, manette et télécommande : https://learn.microsoft.com/en-us/windows/apps/develop/input/gamepad-and-remote-interactions
- Nomenclature des boutons Xbox (XR-022) : https://devdocs.xbox.com/publishing/certification/xr/xr-022
- Switch, conception du menu (CEDEC 2018) : https://nintendowire.com/news/2018/08/22/nintendo-talks-about-the-design-of-the-switchs-os-at-cedec-2018/
- Netflix, aperçus vidéo et réglage de l'autoplay : https://about.netflix.com/en/news/new-netflix-tv-experience-includes-video-previews-that-speed-your-next-selection
- Material 3, mouvement : https://m3.material.io/styles/motion/easing-and-duration
- Fluent, durées et courbes : https://learn.microsoft.com/en-us/windows/apps/design/motion/timing-and-easing
- APCA / contraste : https://github.com/Myndex/SAPC-APCA
- Glyphes Kenney Input Prompts (CC0) : https://www.kenney.nl/assets/input-prompts
