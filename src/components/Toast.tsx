/** Message court en haut à droite, qui disparaît après 1,6 s (le texte est toujours affiché comme du texte). */
import { useEffect, useState } from "react";
import { ICONS, type IconName } from "../icons";
import { useStore } from "../store";

export function Toast() {
  const toast = useStore((s) => s.toast);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), 1600);
    return () => clearTimeout(t);
  }, [toast]);
  const icon = toast?.icon && toast.icon in ICONS ? ICONS[toast.icon as IconName] : null;
  return <div id="toast" className={on ? "on" : ""}>{icon}{toast && <span>{toast.text}</span>}</div>;
}
