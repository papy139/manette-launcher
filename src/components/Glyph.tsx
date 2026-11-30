/**
 * Glyphe de commande qui suit le dernier appareil utilisé (docs/DA.md, « Glyphes de commande ») :
 * boutons de manette (A, B… en cercles ; LB, RB, View, Menu en rectangles), touches du clavier, souris.
 */
import type { Device } from "../input";
import { useStore } from "../store";

export type Prompt = "a" | "b" | "x" | "y" | "lb" | "rb" | "menu" | "sound";

const PROMPTS: Record<Device, Record<Prompt, [string, boolean]>> = {
  pad: { a: ["A", false], b: ["B", false], x: ["X", false], y: ["Y", false], lb: ["LB", true], rb: ["RB", true], menu: ["≡", true], sound: ["⧉", true] },
  keys: { a: ["Entrée", true], b: ["Échap", true], x: ["/", true], y: ["F", true], lb: ["Q", true], rb: ["E", true], menu: ["M", true], sound: ["S", true] },
  mouse: { a: ["Clic", true], b: ["Clic droit", true], x: ["/", true], y: ["F", true], lb: ["Q", true], rb: ["E", true], menu: ["M", true], sound: ["S", true] },
};

export function Glyph({ a }: { a: Prompt }) {
  const device = useStore((s) => s.device);
  const [label, square] = PROMPTS[device][a];
  return <i className={`g${square ? " sq" : ""}${device !== "pad" ? " key" : ""}`}>{label}</i>;
}
