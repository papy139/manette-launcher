/** Mesures de performance internes, envoyées anonymement avec la télémétrie. */
export const perf = {
  /** Temps écoulé avant que le code applicatif démarre. */
  bootMs: Math.round(performance.now()),
  /** Temps jusqu'à ce que la bibliothèque soit chargée. */
  libLoadMs: 0,
  /** Images par seconde médianes mesurées au démarrage. */
  fps: 0,
};

export const markLibLoad = (): void => {
  if (!perf.libLoadMs) perf.libLoadMs = Math.round(performance.now());
};

/** Échantillonne quelques images et renvoie le FPS médian (0 si l'onglet est caché). */
export const sampleFps = (frames = 24): Promise<number> =>
  new Promise((resolve) => {
    const deltas: number[] = [];
    let last = performance.now();
    const tick = (t: number) => {
      if (document.hidden) return resolve(0);
      deltas.push(t - last);
      last = t;
      if (deltas.length < frames) return requestAnimationFrame(tick);
      deltas.sort((a, b) => a - b);
      const median = deltas[Math.floor(deltas.length / 2)] || 16.7;
      resolve(Math.min(1000, Math.round(1000 / median)));
    };
    requestAnimationFrame(tick);
  });

/** Nom de la carte graphique (pour distinguer rendu matériel et logiciel). */
export const gpuFamily = (): string => {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const name = gl && ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    if (/swiftshader|basic render|llvmpipe|software/i.test(name)) return "logiciel";
    if (/nvidia/i.test(name)) return "NVIDIA";
    if (/amd|radeon/i.test(name)) return "AMD";
    if (/intel/i.test(name)) return "Intel";
    return name ? "autre" : "inconnu";
  } catch {
    return "inconnu";
  }
};

/** Version du moteur WebView2 (via l'user-agent Edge). */
export const webviewVersion = (): string => {
  const m = /Edg\/([\d.]+)/.exec(navigator.userAgent);
  return m?.[1] ?? "";
};

export const osLabel = (): string => {
  const ua = navigator.userAgent;
  const m = /Windows NT ([\d.]+)/.exec(ua);
  if (m) return `Windows ${m[1]}`;
  if (/Macintosh|Mac OS/i.test(ua)) return "macOS";
  if (/Linux/i.test(ua)) return "Linux";
  return "autre";
};
