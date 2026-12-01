/**
 * Structure de l'app : calques d'ambiance (fond flouté, voile, cadre média, effets, grain),
 * puis les écrans. Les commandes globales (sections, retour depuis la fiche) sont gérées ici.
 */
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import { initAmbience } from "./ambience";
import { Legend } from "./components/Legend";
import { QuickMenu } from "./components/QuickMenu";
import { Splash } from "./components/Splash";
import { Toast } from "./components/Toast";
import { TopBar } from "./components/TopBar";
import { setFxEnabled, startFx } from "./fx";
import { onAction, onDevice, startInput } from "./input";
import { initMedia, refreshVolume } from "./media";
import { Home } from "./screens/Home";
import { Library } from "./screens/Library";
import { Page } from "./screens/Page";
import { SFX, unlockAudio } from "./sfx";
import { loadGames, useStore } from "./store";

// Jeux Epic & co : leur jaquette est cherchée sur le magasin Steam, par paquets, une seule fois
// (le résultat est gardé en base). La bibliothèque se recharge quand un paquet en trouve.
let artStarted = false; // StrictMode lance l'effet deux fois : une seule boucle
const findArt = async () => {
  if (artStarted) return;
  artStarted = true;
  try {
    for (let left = 1; left > 0; ) {
      const [found, rest] = await invoke<[number, number]>("art_batch");
      if (found) await loadGames();
      left = rest;
    }
  } catch (e) {
    console.warn("Jaquettes :", e); // hors ligne : on retentera au prochain démarrage
  }
};

export default function App() {
  const screen = useStore((s) => s.screen);
  const settings = useStore((s) => s.settings);
  const bgRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);

  // Démarrage : calques, manette/clavier, effets, puis la bibliothèque.
  useEffect(() => {
    const { setDevice, showToast } = useStore.getState();
    initAmbience([...bgRef.current!.children] as HTMLElement[], [...frameRef.current!.querySelectorAll<HTMLElement>(".fimg")], fxRef.current!);
    initMedia(frameRef.current!);
    const stopFx = startFx(fxRef.current!);
    const stopInput = startInput();
    const offDevice = onDevice(setDevice);
    // Premier lancement : le pseudo par défaut est celui du compte Steam du PC.
    if (!useStore.getState().settings.name) {
      invoke<string | null>("steam_persona").then((n) => { if (n) useStore.getState().setProfile({ name: n.slice(0, 20) }); }, () => {});
    }
    loadGames().then(
      // en arrière-plan : liste complète Steam (si une clé est enregistrée), puis les jaquettes
      () => invoke<number | null>("steam_sync")
        .then((n) => { if (n !== null) void loadGames(); }, (e: unknown) => console.warn("Steam :", e))
        .then(findArt),
      () => showToast("Impossible de lire la bibliothèque"),
    );
    // Le son d'interface a besoin d'une première action de l'utilisateur.
    addEventListener("keydown", unlockAudio, true);
    addEventListener("pointerdown", unlockAudio, true);
    return () => { stopFx(); stopInput(); offDevice(); };
  }, []);

  // Le placement du cadre média dépend de l'écran (docs/DA.md, « Cadre média »).
  useEffect(() => {
    document.body.classList.remove("s-home", "s-lib", "s-page");
    document.body.classList.add("s-" + screen);
  }, [screen]);

  // Réglages du menu rapide : effets et volume suivent tout de suite.
  useEffect(() => { setFxEnabled(settings.fx, fxRef.current); refreshVolume(); }, [settings]);

  // Commandes globales. Cet écouteur passe après ceux des écrans et du menu (ordre de montage).
  useEffect(() => onAction((a) => {
    unlockAudio();
    const s = useStore.getState();
    if (a === "sound") {
      SFX.toggle();
      s.toggleSetting("music");
      const on = useStore.getState().settings.music;
      return s.showToast(on ? "Son des bandes-annonces activé" : "Son des bandes-annonces coupé", on ? "vol" : "mute");
    }
    if (a === "menu") { s.qmOpen ? SFX.back() : SFX.ok(); return s.setQm(!s.qmOpen); }
    if (s.qmOpen) { if (a === "b") { SFX.back(); s.qmSub ? s.setQmSub(null) : s.setQm(false); } return; }
    if (a === "x") return s.showToast("La recherche arrive bientôt");
    if ((a === "lb" || a === "rb") && s.screen !== "page") {
      const next = a === "lb" ? "home" : "lib";
      if (next === s.screen) return SFX.edge();
      SFX.rail();
      s.setScreen(next);
    }
    if (a === "b" && s.screen === "page") { SFX.back(); s.closePage(); }
  }), []);

  return (
    <>
      <div id="bg" ref={bgRef}><div /><div /></div>
      <div id="veil" />
      <div id="frame" ref={frameRef}>
        <div className="fimg" /><div className="fimg" />
        <video playsInline loop /><video playsInline loop />
        <div id="shot" />
      </div>
      <canvas id="fx" ref={fxRef} />
      <div id="grain" />
      <TopBar />
      <main id="app">
        <Home />
        <Library />
        <Page />
      </main>
      <QuickMenu />
      <Legend />
      <Toast />
      <Splash />
    </>
  );
}
