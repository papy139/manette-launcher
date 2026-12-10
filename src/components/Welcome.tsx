import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { gameArt } from "../art";
import { currentDevice, onAction, setInputScope } from "../input";
import { refreshVolume } from "../media";
import { moveInRow } from "../nav";
import { buildRows, daySeed } from "../rails";
import { SFX } from "../sfx";
import { useStore } from "../store";
import { loopOn } from "../loop";
import { Avatar, squarePhoto } from "./Profile";
import { SteamKey } from "./SteamKey";
import { locale, t } from "../i18n";

const SCOPE = "welcome";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Welcome() {
  const onboarded = useStore((s) => s.settings.onboarded);
  const [step, setStep] = useState<"name" | "load" | "steam">("name");

  useEffect(() => {
    if (onboarded) return;
    setInputScope(SCOPE);
    document.body.classList.add("welcome");
    return () => {
      setInputScope(null);
      document.body.classList.remove("welcome");
    };
  }, [onboarded]);

  if (onboarded) return null;
  const done = () => {
    useStore.getState().setOpt({ onboarded: true });
    refreshVolume();
  };
  return (
    <div id="welcome">
      {step === "name" && <NameStep next={() => setStep("load")} />}
      {step === "load" && <LoadStep next={(needKey) => (needKey ? setStep("steam") : done())} />}
      {step === "steam" && (
        <div className="wBox wSteam">
          <h1>{t("Tous tes jeux Steam ne sont pas encore là")}</h1>
          <SteamKey
            hasKey={false}
            scope={SCOPE}
            onLater={done}
            onKeyChange={(has) => {
              if (has) setTimeout(done, 2200);
            }}
          />
        </div>
      )}
    </div>
  );
}

function NameStep({ next }: { next: () => void }) {
  const games = useStore((s) => s.games);
  const { name, avatar, photo } = useStore((s) => s.settings);
  const choices = useMemo(() => {
    const top = games
      .filter((g) => g.steamAppId && g.playtime > 0)
      .sort((a, b) => b.playtime - a.playtime)
      .slice(0, 12)
      .map((g) => g.steamAppId!);
    return [null, ...(photo ? ["photo"] : []), ...top, "import"];
  }, [games, photo]);
  const [sel, setSel] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const cur = Math.max(0, choices.indexOf(avatar));
  const latest = useRef({ sel, choices, cur });
  latest.current = { sel, choices, cur };

  const cycle = (d: -1 | 1) => {
    const { choices, cur } = latest.current;
    const n = (cur + d + choices.length) % choices.length;
    SFX.toggle();
    if (choices[n] !== "import") useStore.getState().setProfile({ avatar: choices[n] ?? null });
    else useStore.getState().setProfile({ avatar: choices[(n + d + choices.length) % choices.length] ?? null });
  };
  const act = (i: number) => {
    setSel(i);
    if (i === 0 && currentDevice() === "pad") {
      SFX.ok();
      useStore
        .getState()
        .openKbd({ title: t("Ton pseudo"), value: useStore.getState().settings.name, max: 20, onChange: (v) => useStore.getState().setProfile({ name: v }) });
    } else if (i === 0) {
      SFX.ok();
      if (document.activeElement === field.current) field.current?.blur();
      else field.current?.focus();
    }
    if (i === 1) {
      SFX.ok();
      file.current?.click();
    }
    if (i === 2) {
      SFX.ok();
      field.current?.blur();
      next();
    }
  };
  const onFile = (f: File | undefined) => {
    if (!f) return;
    squarePhoto(f).then(
      (data) => {
        SFX.win();
        useStore.getState().setProfile({ photo: data, avatar: "photo" });
      },
      () => {
        SFX.edge();
        useStore.getState().showToast(t("Cette image est illisible"));
      },
    );
  };

  useEffect(() => {
    if (sel !== 0) field.current?.blur();
  }, [sel]);
  useEffect(
    () =>
      onAction((a) => {
        const { sel } = latest.current;
        if (a === "up" || a === "down") {
          const n = moveInRow(sel, 3, a === "up" ? -1 : 1, loopOn());
          if (n === null) return SFX.edge();
          SFX.move();
          setSel(n);
        } else if ((a === "left" || a === "right") && sel === 1) cycle(a === "left" ? -1 : 1);
        else if (a === "a") act(sel);
      }, SCOPE),
    [],
  );

  const hover = (i: number) => () => {
    if (currentDevice() === "mouse" && sel !== i) {
      SFX.move();
      setSel(i);
    }
  };
  return (
    <div className="wBox">
      <div className="label">{t("Bienvenue")}</div>
      <h1>{t("Comment veux-tu qu'on t'appelle ?")}</h1>
      <div className={`wItem${sel === 0 ? " sel" : ""}`} onMouseEnter={hover(0)} onClick={() => act(0)}>
        <input
          ref={field}
          className="wField"
          type="text"
          spellCheck={false}
          autoComplete="off"
          maxLength={20}
          placeholder={t("Ton pseudo")}
          value={name}
          onFocus={() => setSel(0)}
          onChange={(e) => useStore.getState().setProfile({ name: e.target.value })}
        />
      </div>
      <div className={`wItem wAvatar${sel === 1 ? " sel" : ""}`} onMouseEnter={hover(1)}>
        <span
          className="wArrow"
          onClick={() => {
            setSel(1);
            cycle(-1);
          }}
        >
          ‹
        </span>
        <Avatar appid={avatar} name={name || t("Joueur")} className="big" />
        <span
          className="wArrow"
          onClick={() => {
            setSel(1);
            cycle(1);
          }}
        >
          ›
        </span>
        <span className="wAvLabel" onClick={() => act(1)}>
          {t(sel === 1 && currentDevice() !== "mouse" ? "‹ › pour changer · A pour ta photo" : "Choisis ta photo de profil · clique pour importer la tienne")}
        </span>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <div className={`wItem wGo${sel === 2 ? " sel" : ""}`} onMouseEnter={hover(2)} onClick={() => act(2)}>
        {t("Continuer")}
      </div>
      <p className="wNote">{t("Tu pourras changer ça plus tard. D'autres options de personnalisation t'attendent dans les Paramètres.")}</p>
    </div>
  );
}

function LoadStep({ next }: { next: (needKey: boolean) => void }) {
  const games = useStore((s) => s.games);
  const [doneCount, setDoneCount] = useState(0);
  const latest = useRef(games);
  latest.current = games;
  const on = (store: string) => games.filter((g) => g.stores.split(",").includes(store)).length;
  const others = games.filter((g) => !g.stores.split(",").some((s) => s === "Steam" || s === "Epic")).length;
  const steps = [
    ["Bibliothèque Steam", on("Steam")],
    ["Epic Games", on("Epic")],
    ["Autres magasins", others],
    ["Images", null],
  ] as const;

  useEffect(() => {
    let alive = true;
    void (async () => {
      const t0 = Date.now();
      while (alive && !latest.current.length && Date.now() - t0 < 8000) await wait(200);
      for (let i = 1; i <= 3 && alive; i++) {
        await wait(650);
        setDoneCount(i);
        SFX.move();
      }
      const urls = buildRows(latest.current, daySeed(new Date()))
        .flatMap((r) => r.items.slice(0, 7))
        .map((it) => gameArt(it.game!, "header"))
        .filter((u): u is string => !!u);
      await Promise.race([
        Promise.all(
          urls.map((u) => {
            const img = new Image();
            img.src = u;
            return img.decode().catch(() => {});
          }),
        ),
        wait(5000),
      ]);
      if (!alive) return;
      setDoneCount(4);
      SFX.ok();
      const hasSteam = latest.current.some((g) => g.stores.split(",").includes("Steam"));
      const hasKey = await invoke<boolean>("steam_key_status").catch(() => true);
      await wait(700);
      if (alive) next(hasSteam && !hasKey);
    })();
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="wBox">
      <div className="label">{t("Démarrage")}</div>
      <h1>
        {t("On prépare ta bibliothèque")}
        <span className="wDots">
          <i>.</i>
          <i>.</i>
          <i>.</i>
        </span>
      </h1>
      <ul className="wSteps">
        {steps.map(([label, n], i) => (
          <li key={label} className={i < doneCount ? "ok" : i === doneCount ? "now" : ""}>
            <b>{i < doneCount ? "✓" : ""}</b>
            <span>{t(label)}</span>
            <em>{i < doneCount && n !== null ? (n > 1 ? t("{n} jeux", { n: n.toLocaleString(locale()) }) : n ? t("1 jeu") : t("aucun")) : ""}</em>
          </li>
        ))}
      </ul>
    </div>
  );
}
