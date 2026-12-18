export const perf = {
  bootMs: Math.round(performance.now()),
  libLoadMs: 0,
  fps: 0,
};

export const markLibLoad = (): void => {
  if (!perf.libLoadMs) perf.libLoadMs = Math.round(performance.now());
};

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
