import { useStore, type Gfx } from "./store";

const ORDER: Gfx[] = ["eco", "mid", "ultra"];

export function gpuName(): string | null {
  const gl = document.createElement("canvas").getContext("webgl");
  const ext = gl?.getExtension("WEBGL_debug_renderer_info");
  const gpu = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl ? gpu : null;
}

export function detectGfx(): Gfx {
  const gpu = gpuName();
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
  if (gpu === null || /swiftshader|basic render|llvmpipe|software/i.test(gpu) || cores < 4 || mem < 4) return "eco";
  return "mid";
}

export const gfxLevel = (): Gfx => {
  const s = useStore.getState();
  return s.settings.gfx === "auto" ? s.autoGfx : s.settings.gfx;
};

export function watchFps(): () => void {
  let raf = 0,
    last = 0,
    from = 0,
    frames = 0,
    slow = 0,
    bad = 0;
  const start = performance.now() + 15000;
  const tick = (t: number) => {
    raf = requestAnimationFrame(tick);
    const dt = t - last;
    last = t;
    if (t < start || document.hidden || dt > 250) {
      from = 0;
      return;
    }
    if (!from) {
      from = t;
      frames = slow = 0;
      return;
    }
    frames++;
    if (dt > 45) slow++;
    if (t - from < 4000) return;
    bad = slow / frames > 0.5 ? bad + 1 : 0;
    from = 0;
    if (bad < 2) return;
    bad = 0;
    const s = useStore.getState();
    const i = ORDER.indexOf(s.autoGfx);
    if (s.settings.gfx === "auto" && i > 0) useStore.setState({ autoGfx: ORDER[i - 1]! });
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
