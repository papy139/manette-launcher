import { useEffect, useState } from "react";
import { ICONS, type IconName } from "../icons";
import { useStore } from "../store";

export function Toast() {
  const toast = useStore((s) => s.toast);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!toast || Date.now() - toast.at > 1600) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), 1600);
    return () => clearTimeout(t);
  }, [toast]);
  const icon = toast?.icon && toast.icon in ICONS ? ICONS[toast.icon as IconName] : null;
  return (
    <div id="toast" className={on ? "on" : ""} role="status" aria-live="polite">
      {icon}
      {toast && <span>{toast.text}</span>}
    </div>
  );
}
