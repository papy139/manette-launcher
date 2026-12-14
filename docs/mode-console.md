# Mode console : l'app arrive quand on prend la manette

But : l'app tourne discrètement, et prendre la manette suffit pour arriver dessus en plein écran.
Sans manette, c'est une appli de bureau normale à la souris. Pas besoin de Steam Big Picture.

## Comportement visé

| Situation | Ce qui se passe |
|---|---|
| Démarrage de Windows | L'app se lance cachée (icône dans la zone de notification) |
| Une manette s'allume ou se branche | La fenêtre passe au premier plan, **en plein écran** |
| Clic sur l'icône ou le raccourci du bureau | Fenêtre classique, utilisable à la souris et au clavier |
| Un jeu est lancé | L'app ne lit plus la manette (pas de navigation fantôme pendant qu'on joue) |
| On quitte le jeu | Retour sur l'app, sur le jeu qu'on vient de quitter |
| Deuxième lancement de l'app | L'instance déjà ouverte revient au premier plan (pas de doublon) |

## État au 14/12/2026

Ce qui existe aujourd'hui :

- **Démarrage avec Windows** : l'option « Démarrer avec Windows » (Paramètres › Avancé) appelle
  `set_autostart` (`src-tauri/src/commands/play.rs`) et écrit l'exécutable dans
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. Le lancement est **normal** (fenêtre
  visible), sans argument `--hidden` ni icône de notification.
- **Instance unique** : `tauri-plugin-single-instance` est enregistré **uniquement en release**
  (`src-tauri/src/lib.rs`) ; un deuxième lancement remet la fenêtre existante au premier plan. En
  développement, l'instance unique n'est pas active.
- **Manette** : elle est lue par la WebView (`navigator.getGamepads()`, `src/input.ts`), pas par Rust,
  et seulement quand la fenêtre a le focus (donc pas pendant qu'un jeu est au premier plan). Rien ne
  réagit à la connexion d'une manette.
- **Jeux en cours** : `running_games` (registre Steam + suivi des processus) sert à afficher
  « En cours » et à prévenir des doublons ; l'app ne change pas de fenêtre pour autant.

Pas encore fait : lancement caché et icône de notification (`--hidden`, `tray-icon`), détection de la
manette côté Rust (`gilrs`), passage au premier plan et plein écran à la connexion, retour sur le jeu
quitté.

## Comment (pistes techniques, non implémentées)

- **Détecter la manette côté Rust** : crate `gilrs` 0.11 (backend Windows Gaming Input par défaut,
  événements `Connected` / `Disconnected`, lus en boucle). Alternative : `windows` (événement
  `Gamepad.GamepadAdded`).
- **Lancement au démarrage** : `tauri-plugin-autostart` avec un argument `--hidden`, puis la fenêtre est
  masquée au démarrage.
- **Une seule instance** : `tauri-plugin-single-instance` ; sa fonction de rappel remet la fenêtre au premier plan.
- **Icône de notification** : fonction `tray-icon` de Tauri (pas de plugin).
- **Plein écran et premier plan** : `show()`, `set_fullscreen(true)`, `set_focus()` du cœur de Tauri.

## Limites connues

- **Bouton central (Guide)** : ni XInput ni Windows Gaming Input ne le donnent officiellement, et la
  Game Bar le capte (réglage Windows « Ouvrir la Game Bar avec ce bouton »). Il existe une fonction
  XInput non documentée (`XInputGetStateEx`) que Chromium et Firefox utilisent, mais elle peut casser.
  C'est donc une option pour plus tard, pas le déclencheur principal.
- **Passer au premier plan** : Windows limite `SetForegroundWindow` pour une app en arrière-plan, et un appui
  sur la manette ne compte pas comme une action clavier ou souris. Si Windows refuse, la barre des
  tâches clignote au lieu d'afficher l'app. À tester tel quel avant d'envisager une astuce.

## Sources

- gilrs : https://docs.rs/crate/gilrs/latest
- Windows.Gaming.Input.Gamepad : https://learn.microsoft.com/en-us/uwp/api/windows.gaming.input.gamepad
- Autostart : https://v2.tauri.app/plugin/autostart/
- Single instance : https://v2.tauri.app/plugin/single-instance/
- Zone de notification : https://v2.tauri.app/learn/system-tray/
- SetForegroundWindow : https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow
- Bouton Guide (Mozilla) : https://bugzilla.mozilla.org/show_bug.cgi?id=1647504
