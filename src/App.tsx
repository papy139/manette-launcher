import { UpdatePrompt } from "./components/UpdatePrompt";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Fragment, useEffect, useRef } from "react";
import { setTheme } from "./accent";
import { syncAchievements } from "./achievements";
import { t } from "./i18n";
import { initAmbience } from "./ambience";
import { Legend } from "./components/Legend";
import { Confirm } from "./components/Confirm";
import { Ask } from "./components/Ask";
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
import { calmFx, setFxEnabled, setFxQuality, setPrism, sleepFx, startFx } from "./fx";
import { detectGfx, watchFps } from "./gfx";
import { getVersion } from "@tauri-apps/api/app";
import { getInputScope, idleFor, onAction, onDevice, setInputScope, startInput } from "./input";
import { setUsageEnabled, track } from "./telemetry";
import { logError, sendReports } from "./usageSync";
import { markLibLoad } from "./perf";
import { findArt, findInfo, findSizes, findXbox } from "./art";
import { initMedia, refreshVolume, sleepMedia } from "./media";
import { Home } from "./screens/Home";
import { Library } from "./screens/Library";
import { Random } from "./screens/Random";
import { Stats } from "./screens/Stats";
import { Page } from "./screens/Page";
import { startMusic } from "./music";
import { SFX, unlockAudio } from "./sfx";
import { loadGames, overlayOpen, QM_PARENT, reloadGamesLater, useStore } from "./store";
import { scanIssues, sourceLabel } from "./scan";
import type { ScanOutcome } from "./types";

let lastScan = Date.now();
// Signatures du dernier bilan annoncé : le même rapport peut arriver par deux chemins
// (recherche au montage puis `games-changed`, par exemple) sans être répété.
let scanNotice = "";
let scanWarnings = "";

/** Annonce un rapport de scan : avertissements en console, toast si la détection est incomplète. */
const announceScan = (report: ScanOutcome | null): void => {
  if (!report) return;
  const issues = scanIssues(report);
  const warnings = report.warnings.join("\n");
  if (warnings !== scanWarnings) {
    scanWarnings = warnings;
    if (report.warnings.length) console.warn("Détection :", ...report.warnings);
  }
  const message = issues.error
    ? t("La détection de la bibliothèque a échoué")
    : issues.sources.length
      ? t("Détection partielle : {list}", { list: issues.sources.map(sourceLabel).join(", ") })
      : null;
  if (!message) {
    // Rapport sain : un problème ultérieur devra de nouveau être signalé.
    scanNotice = "";
    return;
  }
  if (message === scanNotice) return;
  scanNotice = message;
  useStore.getState().showToast(message);
};

/** Récupère le dernier rapport de scan s'il est prêt, puis l'annonce. Un rejet reste silencieux. */
const reportScan = async (outcome: ScanOutcome | null = null): Promise<void> => {
  let report = outcome;
  if (!report) {
    report = await invoke<ScanOutcome | null>("scan_last").catch((e: unknown) => {
      console.warn("Détection :", e);
      return null;
    });
  }
  announceScan(report);
};

const rescan = async () => {
  if (Date.now() - lastScan < 30_000) return;
  lastScan = Date.now();
  const report = await invoke<ScanOutcome>("rescan").catch(() => null);
  if (!report) {
    // Échec critique de la commande : aucun rapport à détailler.
    scanNotice = "";
    useStore.getState().showToast(t("La détection de la bibliothèque a échoué"));
  } else {
    await reportScan(report);
  }
  const owned = await invoke<number | null>("steam_sync").catch(() => null);
  if (report?.changed || owned) {
    await loadGames();
    void findSizes();
    void findXbox();
    void findInfo().then(findArt);
  }
};

export default function App() {
  const screen = useStore((s) => s.screen);
  const fx = useStore((s) => s.settings.fx);
  const theme = useStore((s) => s.settings.theme);
  const font = useStore((s) => s.settings.font);
  const volKey = useStore((s) => `${s.settings.music}|${s.settings.volume}|${s.settings.volTrailer}|${s.settings.onboarded}`);
  const wheel = useStore((s) => s.wheel);
  const rgb = useStore((s) => s.settings.theme === "rgb");
  const lang = useStore((s) => s.settings.lang);
  const gfx = useStore((s) => (s.settings.gfx === "auto" ? s.autoGfx : s.settings.gfx));
  useEffect(() => {
    useStore.setState({ autoGfx: detectGfx() });
  }, []);
  const watching = useStore((s) => s.settings.gfx === "auto" && s.autoGfx !== "eco");
  useEffect(() => (watching ? watchFps() : undefined), [watching]);
  const asleep = useStore((s) => s.asleep);
  useEffect(() => {
    const upd = () => useStore.setState({ asleep: document.hidden || !document.hasFocus() });
    addEventListener("blur", upd);
    addEventListener("focus", upd);
    document.addEventListener("visibilitychange", upd);
    upd();
    return () => {
      removeEventListener("blur", upd);
      removeEventListener("focus", upd);
      document.removeEventListener("visibilitychange", upd);
    };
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
    setPrism(rgb);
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
    const offGames = listen("games-changed", () => {
      void loadGames().then(markLibLoad);
      void findSizes();
      // Fin du scan de démarrage ou rescan externe : le rapport est prêt (ou pas encore).
      void reportScan();
    });
    const stopInput = startInput();
    const offDevice = onDevice(setDevice);
    if (!useStore.getState().settings.name) {
      invoke<string | null>("steam_persona").then(
        (n) => {
          if (n) useStore.getState().setProfile({ name: n.slice(0, 20) });
        },
        () => {},
      );
    }
    loadGames().then(
      () => {
        // Le scan de démarrage peut encore tourner : on lit son rapport sans bloquer.
        void reportScan();
        // Succès Steam : synchro d'arrière-plan lancée tout de suite, indépendamment des
        // mises à jour de métadonnées et d'images qui peuvent durer plusieurs minutes.
        void syncAchievements();
        // Bibliothèque itch.io : synchronisation silencieuse si une clé est enregistrée.
        void invoke<number>("itch_sync")
          .then((n) => {
            if (n) reloadGamesLater();
          })
          .catch(() => {});
        return invoke<number | null>("steam_sync")
          .then(
            (n) => {
              if (n !== null) reloadGamesLater();
            },
            (e: unknown) => console.warn("Steam :", e),
          )
          .then(() => {
            void findSizes();
            void findXbox();
          })
          .then(findInfo)
          .then(findArt);
      },
      () => showToast(t("Impossible de lire la bibliothèque")),
    );
    window.setTimeout(() => {
      invoke<{ version: string; notes: unknown } | null>("check_update").then(
        (u) => {
          if (!u) return;
          useStore.setState({ update: u.version, updNotes: u.notes });
          const offer = () => {
            const s = useStore.getState();
            if (overlayOpen(s) || !s.settings.onboarded || s.screen === "page") return false;
            useStore.setState({ updOpen: true });
            return true;
          };
          if (!offer()) {
            const off = useStore.subscribe(() => {
              if (offer()) off();
            });
          }
        },
        () => {},
      );
    }, 4000);
    addEventListener("focus", rescan);
    addEventListener("keydown", unlockAudio, true);
    addEventListener("pointerdown", unlockAudio, true);
    return () => {
      removeEventListener("focus", rescan);
      stopFx();
      stopInput();
      offDevice();
      void offGames.then((off) => off());
    };
  }, []);

  const uiScale = useStore((s) => s.settings.uiScale);
  useEffect(() => {
    document.documentElement.style.setProperty("--ui", String(uiScale || 1));
  }, [uiScale]);

  const reduceMotion = useStore((s) => s.settings.reduceMotion);
  useEffect(() => {
    document.body.classList.toggle("reduce-motion", !!reduceMotion);
  }, [reduceMotion]);

  const tabsFocus = useStore((s) => s.tabsFocus);
  useEffect(() => {
    if (tabsFocus) return;
    // Ne libère que le scope des onglets : au premier lancement, Welcome a posé « welcome »
    // dans son propre effet (exécuté avant celui-ci) et ne doit pas être écrasé.
    if (getInputScope() === "tabs") setInputScope(null);
  }, [tabsFocus]);
  const usageOn = useStore((s) => s.settings.telemetry);
  useEffect(() => {
    setUsageEnabled(!!usageOn);
  }, [usageOn]);

  useEffect(() => {
    track("session");
    track("screen", "home");
    const ping = () =>
      void getVersion()
        .then((v) => sendReports(v))
        .catch(() => {});
    const first = window.setTimeout(ping, 20000);
    const every = window.setInterval(ping, 6 * 3600 * 1000);
    const onErr = (e: Event) => {
      track("error");
      const err = e as ErrorEvent;
      const reason = (e as PromiseRejectionEvent).reason as { message?: string } | string | undefined;
      logError(err.message || (typeof reason === "string" ? reason : (reason?.message ?? "")));
    };
    addEventListener("error", onErr);
    addEventListener("unhandledrejection", onErr);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      removeEventListener("error", onErr);
      removeEventListener("unhandledrejection", onErr);
    };
  }, []);
  useEffect(() => {
    document.body.classList.remove("s-home", "s-lib", "s-page");
    document.body.classList.add(screen === "fav" || screen === "rand" ? "s-lib" : "s-" + screen);
  }, [screen]);

  useEffect(() => setFxEnabled(fx, fxRef.current), [fx]);
  useEffect(() => {
    const id = setInterval(() => calmFx(idleFor() > 20000), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const poll = () =>
      invoke<number[]>("running_games").then(
        (ids) => {
          const s = useStore.getState(),
            now = Date.now();
          const launchedAt = Object.fromEntries(Object.entries(s.launchedAt).filter(([id, at]) => now - at < 30000 && !ids.includes(Number(id))));
          const running = [...new Set([...ids, ...Object.keys(launchedAt).map(Number)])].sort((a, b) => a - b);
          useStore.setState({ launchedAt, ...(running.join() !== s.running.join() ? { running } : {}) });
        },
        () => {},
      );
    const id = setInterval(poll, 4000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => refreshVolume(), [volKey]);
  useEffect(() => setTheme(theme), [theme]);
  useEffect(() => {
    const f = FONTS[font] ?? FONTS.neon;
    document.documentElement.style.setProperty("--f-display", f.display);
    document.documentElement.style.setProperty("--f-text", f.text);
  }, [font]);

  useEffect(
    () =>
      onAction((a) => {
        unlockAudio();
        const s = useStore.getState();
        if (a === "sound") {
          SFX.toggle();
          s.toggleSetting("music");
          const on = useStore.getState().settings.music;
          return s.showToast(t(on ? "Son des bandes-annonces activé" : "Son des bandes-annonces coupé"), on ? "vol" : "mute");
        }
        if (s.wheel) return;
        if (s.reader) {
          if (a === "b") {
            SFX.back();
            s.setReader(false);
          }
          return;
        }
        if (s.search) {
          if (a === "b") {
            SFX.back();
            s.setSearch(false);
          }
          return;
        }
        if (s.updOpen) return;
        if (s.confirm) {
          if (a === "b") {
            SFX.back();
            s.setConfirm(null);
          }
          return;
        }
        if (a === "menu") {
          s.qmOpen ? SFX.back() : SFX.ok();
          return s.setQm(!s.qmOpen);
        }
        if (s.qmOpen) {
          if (a === "b") {
            SFX.back();
            s.qmSub ? s.setQmSub(QM_PARENT[s.qmSub] ?? null) : s.setQm(false);
          }
          return;
        }
        if (a === "x") {
          SFX.ok();
          return s.setSearch(true);
        }
        if ((a === "lb" || a === "rb") && s.screen !== "page") {
          const order = ["home", "lib", "fav", "rand", "stats"] as const;
          const next = order[order.indexOf(s.screen as (typeof order)[number]) + (a === "lb" ? -1 : 1)];
          if (!next) return SFX.edge();
          SFX.rail();
          s.setScreen(next);
        }
        if (a === "b" && s.screen === "page") {
          SFX.back();
          s.closePage();
        }
      }),
    [lang],
  );

  return (
    <>
      <div id="bg" ref={bgRef}>
        <div />
        <div />
      </div>
      <div id="veil" />
      <div id="frame" ref={frameRef}>
        <div className="fimg" />
        <div className="fimg" />
        <video playsInline />
        <video playsInline />
        <div className="shot2" />
        <div className="shot2" />
      </div>
      <canvas id="fx" ref={fxRef} />
      <div id="grain" />
      <Fragment key={lang}>
        <TopBar />
        <main id="app">
          <Home />
          <Library />
          <Library fav />
          <Random />
          <Stats />
          <Page />
        </main>
        <QuickMenu />
        <Legend />
        {wheel && <Roulette strip={wheel.strip} win={wheel.win} total={wheel.total} gold={wheel.gold} golden={wheel.golden} onDone={landDice} />}
        <Search />
        <Confirm />
        <Ask />
        <UpdatePrompt />
        <Welcome />
        <PadKeyboard />
        <Toast />
      </Fragment>
      <Splash />
    </>
  );
}
