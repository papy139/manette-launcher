import { highlights, UpdatePrompt } from "./components/UpdatePrompt";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { setTheme } from "./accent";
import { getLang, t } from "./i18n";
import { initAmbience } from "./ambience";
import { Legend } from "./components/Legend";
import { Confirm } from "./components/Confirm";
import { startRgb } from "./rgb";
import { FONTS } from "./components/Settings";
import { QuickMenu } from "./components/QuickMenu";
import { Roulette } from "./components/Roulette";
import { Search } from "./components/Search";
import { landDice } from "./dice";
import { Splash } from "./components/Splash";
import { Welcome } from "./components/Welcome";
import { PadKeyboard } from "./components/PadKeyboard";
import { Toast } from "./components/Toast";
import { TopBar } from "./components/TopBar";
import { setFxEnabled, setFxQuality, sleepFx, startFx } from "./fx";
import { detectGfx, watchFps } from "./gfx";
import { onAction, onDevice, startInput } from "./input";
import { initMedia, refreshVolume, sleepMedia } from "./media";
import { Home } from "./screens/Home";
import { Library } from "./screens/Library";
import { Random } from "./screens/Random";
import { Page } from "./screens/Page";
import { startMusic } from "./music";
import { SFX, unlockAudio } from "./sfx";
import { loadGames, QM_PARENT, useStore } from "./store";

let artStarted = false;
let infoStarted = false;
const findInfo = async () => {
  if (infoStarted) return;
  infoStarted = true;
  try {
    for (let n = 1, k = 0; n > 0; k++) {
      n = await invoke<number>("steam_info_batch");
      if (n && k % 10 === 9) await loadGames();
    }
    for (let n = 1; n > 0;) n = await invoke<number>("est_size_batch");
    await loadGames();
  } catch (e) {
    console.warn("Infos Steam :", e);
  } finally {
    infoStarted = false;
  }
};

export const findArt = async () => {
  if (artStarted) return;
  artStarted = true;
  try {
    let any = false;
    for (let left = 1; left > 0; ) {
      const [found, rest] = await invoke<[number, number]>("art_batch");
      if (found) await loadGames();
      any ||= found > 0;
      left = rest;
    }
    if (any) void findInfo();
  } catch (e) {
    console.warn("Jaquettes :", e);
  } finally {
    artStarted = false;
  }
};

const findXbox = () => invoke<number>("xbox_meta_batch", { lang: getLang() }).then((n) => { if (n) void loadGames(); }, (e: unknown) => console.warn("Xbox :", e));
const findSizes = () => invoke<number>("sizes_batch").then((n) => { if (n) void loadGames(); }, (e: unknown) => console.warn("Tailles :", e));

let lastScan = Date.now();
const rescan = async () => {
  if (Date.now() - lastScan < 30_000) return;
  lastScan = Date.now();
  const changed = await invoke<boolean>("rescan").catch(() => false);
  const owned = await invoke<number | null>("steam_sync").catch(() => null);
  if (changed || owned) {
    await loadGames();
    void findSizes();
    void findXbox();
    void findInfo().then(findArt);
  }
};

export default function App() {
  const screen = useStore((s) => s.screen);
  const settings = useStore((s) => s.settings);
  const wheel = useStore((s) => s.wheel);
  const rgb = useStore((s) => s.settings.theme === "rgb");
  const gfx = useStore((s) => (s.settings.gfx === "auto" ? s.autoGfx : s.settings.gfx));
  useEffect(() => { useStore.setState({ autoGfx: detectGfx() }); return watchFps(); }, []);
  const asleep = useStore((s) => s.asleep);
  useEffect(() => {
    const upd = () => useStore.setState({ asleep: document.hidden || !document.hasFocus() });
    addEventListener("blur", upd);
    addEventListener("focus", upd);
    document.addEventListener("visibilitychange", upd);
    upd();
    return () => { removeEventListener("blur", upd); removeEventListener("focus", upd); document.removeEventListener("visibilitychange", upd); };
  }, []);
  useEffect(() => {
    document.body.classList.toggle("asleep", asleep);
    sleepFx(asleep);
    sleepMedia(asleep);
  }, [asleep]);
  useEffect(() => {
    document.body.classList.remove("gfx-eco", "gfx-mid", "gfx-ultra");
    document.body.classList.add("gfx-" + gfx);
    setFxQuality(gfx);
  }, [gfx]);
  useEffect(() => {
    document.body.classList.toggle("rgb", rgb);
    return rgb ? startRgb() : undefined;
  }, [rgb]);
  const bgRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const { setDevice, showToast } = useStore.getState();
    initAmbience([...bgRef.current!.children] as HTMLElement[], [...frameRef.current!.querySelectorAll<HTMLElement>(".fimg")]);
    initMedia(frameRef.current!);
    const stopFx = startFx(fxRef.current!);
    startMusic();
    const offGames = listen("games-changed", () => { void loadGames(); });
    const stopInput = startInput();
    const offDevice = onDevice(setDevice);
    if (!useStore.getState().settings.name) {
      invoke<string | null>("steam_persona").then((n) => { if (n) useStore.getState().setProfile({ name: n.slice(0, 20) }); }, () => {});
    }
    loadGames().then(
      () => invoke<number | null>("steam_sync")
        .then((n) => { if (n !== null) void loadGames(); }, (e: unknown) => console.warn("Steam :", e))
        .then(() => { void findSizes(); void findXbox(); })
        .then(findInfo)
        .then(findArt),
      () => showToast(t("Impossible de lire la bibliothèque")),
    );
    window.setTimeout(() => {
      invoke<{ version: string; notes: unknown } | null>("check_update").then((u) => {
        if (u) useStore.setState({ update: u.version, updNotes: highlights(u.notes), updOpen: true });
      }, () => {});
    }, 4000);
    addEventListener("focus", rescan);
    addEventListener("keydown", unlockAudio, true);
    addEventListener("pointerdown", unlockAudio, true);
    return () => { removeEventListener("focus", rescan); stopFx(); stopInput(); offDevice(); void offGames.then((off) => off()); };
  }, []);

  useEffect(() => {
    document.body.classList.remove("s-home", "s-lib", "s-page");
    document.body.classList.add(screen === "fav" || screen === "rand" ? "s-lib" : "s-" + screen);
  }, [screen]);

  useEffect(() => { setFxEnabled(settings.fx, fxRef.current); refreshVolume(); }, [settings]);
  useEffect(() => setTheme(settings.theme), [settings.theme]);
  useEffect(() => {
    const f = FONTS[settings.font] ?? FONTS.neon;
    document.documentElement.style.setProperty("--f-display", f.display);
    document.documentElement.style.setProperty("--f-text", f.text);
  }, [settings.font]);

  useEffect(() => onAction((a) => {
    unlockAudio();
    const s = useStore.getState();
    if (a === "sound") {
      SFX.toggle();
      s.toggleSetting("music");
      const on = useStore.getState().settings.music;
      return s.showToast(t(on ? "Son des bandes-annonces activé" : "Son des bandes-annonces coupé"), on ? "vol" : "mute");
    }
    if (s.wheel) return;
    if (s.reader) { if (a === "b") { SFX.back(); s.setReader(false); } return; }
    if (s.search) { if (a === "b") { SFX.back(); s.setSearch(false); } return; }
    if (s.updOpen) return;
    if (s.confirm) { if (a === "b") { SFX.back(); s.setConfirm(null); } return; }
    if (a === "menu") { s.qmOpen ? SFX.back() : SFX.ok(); return s.setQm(!s.qmOpen); }
    if (s.qmOpen) { if (a === "b") { SFX.back(); s.qmSub ? s.setQmSub(QM_PARENT[s.qmSub] ?? null) : s.setQm(false); } return; }
    if (a === "x") { SFX.ok(); return s.setSearch(true); }
    if ((a === "lb" || a === "rb") && s.screen !== "page") {
      const order = ["home", "lib", "fav", "rand"] as const;
      const next = order[order.indexOf(s.screen as (typeof order)[number]) + (a === "lb" ? -1 : 1)];
      if (!next) return SFX.edge();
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
        <Library fav />
        <Random />
        <Page />
      </main>
      <QuickMenu />
      <Legend />
      {wheel && <Roulette strip={wheel.strip} win={wheel.win} total={wheel.total} gold={wheel.gold} golden={wheel.golden} onDone={landDice} />}
      <Search />
      <Confirm />
      <UpdatePrompt />
      <Welcome />
      <PadKeyboard />
      <Toast />
      <Splash />
    </>
  );
}
