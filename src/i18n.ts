import { EN } from "./locales/en";

export type Lang = "fr" | "en";

let current: Lang = "fr";

export const defaultLang = (): Lang => (typeof navigator !== "undefined" && !navigator.language.toLowerCase().startsWith("fr") ? "en" : "fr");
export const setLang = (l: Lang): void => {
  current = l;
  if (typeof document !== "undefined") document.documentElement.lang = l;
};
export const getLang = (): Lang => current;
export const locale = (): string => (current === "en" ? "en-GB" : "fr-FR");
export const shortDate = (s: number) => new Date(s * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short" });

export function t(fr: string, vars?: Record<string, string | number>): string {
  let s = current === "en" && Object.prototype.hasOwnProperty.call(EN, fr) ? EN[fr]! : fr;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
