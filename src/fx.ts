import { fold } from "./rails";
type Fx = string | [string, string[]];
const AUTUMN = ["#e08a3c", "#c9572b", "#e8b04a"];
const NEON = ["#ff2bd6", "#2bf0ff"];

const FX_BY_APPID: Record<string, Fx> = {
  219150: ["glitch", NEON],
  4125930: ["sparks", ["#ff4d6d"]],
  289650: "embers",
  383180: "rain",
  3513350: ["petals", ["#cfe8ff", "#ffffff"]],
  3564740: "petals",
  1367080: "stars",
  1872550: ["stars", ["#9dff6b", "#ffffff"]],
  1172620: "bubbles",
  1510860: ["leaves", ["#8fd14f", "#b6e36a"]],
  1180660: "snow",
  287630: ["dust", ["#ffcf7a"]],
  319630: ["butterflies", ["#5ab4ff"]],
  383870: ["embers", ["#ff8a3d"]],
  532210: ["leaves", AUTUMN],
  845070: "snow",
  1172470: ["embers", ["#ff5a36"]],
  1203220: ["embers", ["#ff3b3b"]],
  1607250: ["sparks", ["#ffe14d", "#2bf0ff"]],
  1368430: ["glitch", ["#ff4fa3", "#7df9ff"]],
  518790: ["leaves", AUTUMN],
  291550: ["sparks", ["#ffd23f", "#5ab4ff"]],
  311730: "sparks",
  4144680: "sparks",
  577940: ["sparks", ["#b07cff", "#ffffff"]],
  838380: "sparks",
  2072560: ["sparks", ["#ffe14d", "#ff9d2e"]],
  921590: ["sparks", ["#7fd8ff", "#ffffff"]],
  236390: "ash",
  1599600: "confetti",
  11020: "streaks",
  2225070: "streaks",
  2077750: "streaks",
  244210: "streaks",
  2379780: "suits",
  1238840: "ash",
  1240440: "stars",
  1938090: ["embers", ["#ff7a2e"]],
  220: "ash",
  2406770: "fog",
  286690: "ash",
  43160: "ash",
  440: "confetti",
  476600: ["embers", ["#ff8a3d"]],
  730: ["dust", ["#e2c58f"]],
  500: "rain",
  550: "rain",
  359550: ["sparks", ["#ffffff", "#ffd23f"]],
  393380: ["dust", ["#cbb68e"]],
  413150: ["leaves", ["#8fd14f", "#6fbf3a"]],
  2328760: ["sparks", ["#ff2bd6", "#ffe14d", "#2bf0ff"]],
  2099990: ["fireflies", ["#9dff6b"]],
  2767030: ["sparks", ["#ffd23f", "#ff4d6d"]],
  444090: ["fireflies", ["#7fe7ff"]],
  1721470: "fog",
  2835570: ["fog", ["#ff9a9a"]],
  739630: "fog",
  1194630: "fog",
  1281590: "ash",
  1567020: ["embers", ["#ff5a36"]],
  939850: "rain",
  1085660: "stars",
  2074920: "stars",
  230410: ["stars", ["#ffe9a8", "#ffffff"]],
  49520: ["dust", ["#e8b04a"]],
  2371630: ["pixels", ["#7fd8ff"]],
  1056640: "stars",
  961200: ["sparks", ["#ffd23f", "#7fd8ff"]],
  1174180: ["embers", ["#ff7a2e"]],
  225540: ["embers", ["#ff8a3d"]],
  2668510: ["dust", ["#e2b27a"]],
  2951690: "confetti",
  400: ["sparks", ["#3fa9ff", "#ff9a2e"]],
  620: ["sparks", ["#3fa9ff", "#ff9a2e"]],
  380600: "ripples",
  1091500: ["glitch", ["#fcee0a", "#00f0ff"]],
  621830: ["dust", ["#d9a066"]],
  1942280: ["pixels", ["#ffb347", "#ffffff"]],
  2163330: "ash",
  105600: ["pixels", ["#8fd14f", "#7fd8ff", "#e8b04a"]],
  387990: ["sparks", ["#ffd23f", "#ffffff"]],
  284160: ["dust", ["#e2c58f"]],
  1515640: ["glitch", ["#c77dff", "#2bf0ff"]],
  2300320: ["dust", ["#f0d27a"]],
  1465360: "snow",
  2104890: ["dust", ["#d9b27a"]],
  227300: "rain",
  270880: ["dust", ["#e2b27a"]],
  1222670: ["fireflies", ["#7dff8a"]],
  1665460: "confetti",
  3354750: "streaks",
  2290180: "streaks",
  460920: "snow",
  368230: ["fireflies", ["#ffd56b"]],
  1326470: "snow",
  242760: ["leaves", ["#6fbf3a", "#4e8f2e"]],
  264710: "bubbles",
  346110: ["leaves", ["#6fbf3a", "#8fd14f"]],
  648800: "bubbles",
  526870: ["fireflies", ["#7fe7ff"]],
};

export type FxPick = [string, string[]?];

const RULES: [RegExp, string, string[]?][] = [
  [
    /horreur|horror|zombie|survival horror|hante|haunt|fantome|ghost|terreur|terror|cauchemar|nightmare|creepy|effrayant|scary|slasher|occult|possession|asylum|asile|demoniaque|exorc/,
    "dread",
  ],
  [/vampire|dracula|halloween|chateau hante|chauve-souris|\bbats?\b|gothi/, "bats"],
  [/neige|\bsnow|hiver|winter|glacia|frozen|arcti|polaire|\bice\b|blizzard|noel|christmas/, "snow"],
  [/espace|\bspace|galax|cosmo|planete|planet|asteroid|vaisseau|spaceship|starship|interstell|extraterrestre|alien|orbit|astronau|lune\b|\bmoon/, "stars"],
  [/cyberpunk|\bneon|synthwave|dystopi/, "glitch", NEON],
  [
    /hacker|hacking|piratage informatique|matrix|\bcode\b|programmation|programming|ordinateur|computer|terminal|intelligence artificielle|artificial intelligence|cyber/,
    "code",
  ],
  [/rythme|rhythm|musique|music|\bbeat|danse|dance|guitar|chant|karaoke|\bdj\b|concert|melodi/, "notes"],
  [
    /genre:course|racing|\brace\b|drift|rallye|rally|voiture|\bcars?\b|\bmoto|kart|vitesse|\bspeed|circuit|formula|\bf1\b|pilote|\bcourse automobile/,
    "streaks",
  ],
  [
    /guerre|\bwar\b|warfare|shooter|tir a la|tireur|\bfps\b|soldat|soldier|militaire|military|sniper|battle royale|commando|tactical|\bguns?\b|fusil|armes a feu|firearm|counter-strike|call of duty|battlefield|operator|swat/,
    "tracers",
  ],
  [/ocean|\bmer\b|\bsea\b|underwater|sous-marin|sous l.eau|plongee|diving|pirate|poisson|\bfish|aquati|abysse|abyss|naufrage/, "bubbles"],
  [/desert|(?<!bac a )\bsable\b|\bsand\b|egypt|\bdune|sahara|pharaon|pharaoh/, "sandstorm"],
  [/western|cowboy|far west|wild west|outlaw|hors-la-loi|\bsaloon/, "dust", ["#e2b27a", "#ffd9a0"]],
  [/post-apo|apocalyp|radiation|radioacti|nucleaire|nuclear|wasteland|ruines|ruins|cendre|\bash\b/, "ash"],
  [/toxi|mutant|infect|\bvirus|champignon|fung|contamin|spore/, "spores"],
  [/poker|casino|cartes a jouer|card game|jeu de cartes|deckbuild|deck-build|blackjack|solitaire/, "suits"],
  [/peche|fishing|\blac\b|\blake\b|riviere|\briver/, "ripples"],
  [/brume|\bfog\b|brouillard|mist|silent|lovecraft|cthulhu/, "fog"],
  [/\bfeu\b|\bfire|flamme|\bflame|dragon|enfer|\bhell|\blava|\blave\b|volcan|forge|soulslike|souls-like|brasier|incendie|inferno|\bdemon/, "embers"],
  [/romance|amour|\blove\b|dating|rencontre amoureuse|coeur|visual novel|roman visuel|mariage|wedding|otome/, "hearts"],
  [/japon|japan|samoura|samurai|ninja|sakura|shogun|\bzen\b|yokai|geisha/, "petals"],
  [/orage|tempete|\bstorm|tonnerre|thunder|eclair|lightning/, "storm"],
  [/detective|polar|\bnoir\b|\bcrime|enquete|investigation|mystere|mystery|thriller|gangster|mafia|braquage|\bheist|cyberpolice/, "rain"],
  [/fete|\bparty|celebration|party game|mini-jeux|minigame|jeu de soiree|carnaval|festival|feu d.artifice|firework/, "fireworks"],
  [/ferme|\bfarm|recolte|harvest|agricult|tracteur|tractor|moisson|\bble\b|wheat|ranch|elevage|\bcrops?\b/, "pollen"],
  [/jardin|garden|cozy|cosy|mignon|cute|papillon|butterfl|fleur|flower|relaxant|relaxing|wholesome/, "butterflies"],
  [/\bnature|foret|forest|camping|animaux|animals|chasse|hunting|survie en foret/, "leaves", ["#8fd14f", "#b6e36a"]],
  [/\brunes?\b|grimoire|sorcellerie|witchcraft|sorcier|wizard|necroman|donjon|dungeon|crypt/, "runes"],
  [
    /magie|magic|sorcier|sorcell|wizard|\bmage\b|sortilege|\bspell|fantasy|fantastique|\belfe|\belf\b|royaume|kingdom|legende|legend|mythe|mytholog|chevalier|knight|donjon|dungeon|\brpg\b|jeu de role|role-playing/,
    "orbs",
  ],
  [/automati|usine|factory|industri|ingenieri|engineering|\bmachines?\b|logistique|logistics|steampunk|mecani/, "gears"],
  [
    /strateg|tactique|tactics|empire|civilisation|civilization|historique|historical|medieval|\btrains?\b|colonie|colony|city.builder|gestion|management|tycoon/,
    "smoke",
  ],
  [/\bsport|football|soccer|basket|tennis|\bgolf|\bnba\b|fifa|hockey|rugby|skate|\bski/, "confetti"],
  [/pixel|retro|8-bit|16-bit|arcade|roguelite|roguelike|plateforme|platformer|metroidvania/, "pixels"],
  [/puzzle|casse-tete|reflexion|logique|\blogic|enigme|occasionnel|\bcasual/, "twinkle"],
  [/aventure|adventure|exploration|explor|mystique|enchante|\bmonde ouvert|open world/, "fireflies"],
  [/\baction\b|combat|\bfight|beat.em|hack.n.slash|bagarre|baston/, "sparks"],
  [/simulation|\bsimulat|bac a sable|sandbox|construction|building|craft/, "dust"],
];

const GENERIC = new Set(["dust", "sparks", "fireflies", "twinkle"]);

export function pickFx(
  g: {
    steamAppId: string | null;
    name: string;
    genre?: string | null;
    tags?: string;
    steamTags?: string;
    pitch?: string | null;
    epicDesc?: string | null;
  } | null,
  meta?: { desc?: string; genres?: string[] } | null,
): FxPick {
  if (!g) return ["none"];
  const own = g.steamAppId ? FX_BY_APPID[g.steamAppId] : undefined;
  if (own) return Array.isArray(own) ? [own[0], own[1]] : [own];
  const name = fold(g.name);
  const tags = fold(g.steamTags ?? "")
    .split(",")
    .filter(Boolean);
  const mine = fold(`${g.genre ?? ""} ${g.tags ?? ""}`);
  const genres = fold((meta?.genres ?? []).map((x) => `genre:${x}`).join(" "));
  const desc = fold(`${meta?.desc ?? ""} ${g.epicDesc ?? ""} ${g.pitch ?? ""}`);
  let best: [number, (typeof RULES)[number]] | null = null;
  for (const rule of RULES) {
    const re = rule[0];
    const at = tags.findIndex((tg) => re.test(tg));
    const score = Math.max(
      re.test(name) ? 100 : 0,
      at >= 0 ? Math.max(30, 90 - at * 5) : 0,
      mine && re.test(mine) ? 60 : 0,
      genres && re.test(genres) ? 50 : 0,
      desc && re.test(desc) ? 20 : 0,
    );
    const weight = GENERIC.has(rule[1]) ? score * 0.6 : score;
    if (weight && (!best || weight > best[0])) best = [weight, rule];
  }
  if (!best) return ["motes"];
  const hit = best[1];
  return hit[2] ? [hit[1], hit[2]] : [hit[1]];
}

interface P {
  [k: string]: any;
}
interface Effect {
  n: number;
  cols?: string[] | null;
  spawn?: (p: P, init: boolean) => P;
  move?: (p: P, t: number) => boolean;
  draw?: (p: P, t: number) => void;
  tick?: (t: number) => void;
}

let c2: CanvasRenderingContext2D | null = null;
let W = 0,
  H = 0,
  K = 1,
  page = false,
  fxT = 0,
  enabled = true,
  clean = false,
  born = 0,
  hold = 0,
  drawMs = 1000 / 61,
  slow = false,
  drawn = false,
  extra = 1;

let asleep = false,
  calm = false;
export function sleepFx(on: boolean): void {
  asleep = on;
}
export function calmFx(on: boolean): void {
  calm = on;
}

export function pauseFx(on: boolean): void {
  hold = on ? Infinity : 0;
}

export function holdFx(ms: number): void {
  hold = Math.max(hold, performance.now() + ms);
}
let parts: P[] = [],
  mode = "none",
  wanted = "none|#ffffff",
  cols: string[] = ["#ffffff"];
const R = Math.random,
  TAU = Math.PI * 2;
const col = () => cols[Math.floor(R() * cols.length)]!;
const ctx = () => c2!;

const sprites = new Map<string, HTMLCanvasElement>();
function glow(color: string): HTMLCanvasElement {
  let s = sprites.get(color);
  if (!s) {
    s = document.createElement("canvas");
    s.width = s.height = 64;
    const g = s.getContext("2d")!,
      gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, color);
    gr.addColorStop(0.22, color);
    gr.addColorStop(0.45, color + "55");
    gr.addColorStop(1, color + "00");
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
  }
  return s;
}
const softs = new Map<string, HTMLCanvasElement>();
function soft(color: string): HTMLCanvasElement {
  let s = softs.get(color);
  if (!s) {
    s = document.createElement("canvas");
    s.width = s.height = 128;
    const g = s.getContext("2d")!,
      gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, color);
    gr.addColorStop(0.4, color + "88");
    gr.addColorStop(1, color + "00");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    softs.set(color, s);
  }
  return s;
}
const hex = (c: string) => /^#[0-9a-f]{6}$/i.test(c);
function puff(p: P) {
  if (!hex(p.c)) return;
  const s = p.r * 2 * K;
  ctx().drawImage(soft(p.c), p.x - s / 2, p.y - s / 2, s, s);
}
function streak(p: P, len: number, width: number) {
  const c = ctx();
  c.strokeStyle = p.c;
  c.lineWidth = width * K;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(p.x, p.y);
  c.lineTo(p.x - p.vx * len, p.y - p.vy * len);
  c.stroke();
}
function glyph(p: P, ch: string, size: number) {
  const c = ctx();
  c.fillStyle = p.c;
  c.font = `${Math.round(size * K)}px ui-monospace, "Segoe UI Symbol", sans-serif`;
  c.fillText(ch, p.x, p.y);
}
let flash = 0,
  bolt: number[] = [];
const CODE = "01アイウエオカキクケコサシスセソタチツテトナニヌネノ<>{}#$%";

function dot(p: P, blur = 0) {
  const c = ctx(),
    r = p.r * K;
  if (blur && /^#[0-9a-f]{6}$/i.test(p.c)) {
    const s = (r + blur * K) * 2.2;
    c.drawImage(glow(p.c), p.x - s / 2, p.y - s / 2, s, s);
    return;
  }
  c.fillStyle = p.c;
  c.beginPath();
  c.arc(p.x, p.y, r, 0, TAU);
  c.fill();
}
const fall = (p: P, init: boolean, vy: number) => Object.assign(p, { x: R() * W, y: init ? R() * H : -20 * K, ph: R() * TAU, c: col(), vy: vy * K });
const rise = (p: P, init: boolean, vy: number) => Object.assign(p, { x: R() * W, y: init ? R() * H : H + 20 * K, ph: R() * TAU, c: col(), vy: -vy * K });

const EFFECTS: Record<string, Effect> = {
  none: { n: 0 },
  snow: {
    n: 140,
    cols: ["#ffffff"],
    spawn: (p, i) => Object.assign(fall(p, i, 0.5 + R() * 1.1), { r: 1 + R() * 2.2, a: 0.45 + R() * 0.45 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 900 + p.ph) * 0.4 * K;
      return p.y < H + 20 * K;
    },
    draw: (p) => dot(p),
  },
  pollen: {
    n: 54,
    cols: ["#ffe08a", "#ffd25c", "#fff3c4"],
    spawn: (p) =>
      Object.assign(p, { x: R() * W, y: R() * H, r: 0.9 + R() * 1.5, ph: R() * TAU, vx: (0.15 + R() * 0.35) * K, sp: 0.4 + R() * 0.7, c: col(), a: 0 }),
    move: (p, t) => {
      p.x += p.vx;
      p.y += Math.sin((t / 1600) * p.sp + p.ph) * 0.3 * K;
      p.a = 0.25 + 0.5 * Math.max(0, Math.sin((t / 1200) * p.sp + p.ph));
      return p.x < W + 10 * K;
    },
    draw: (p) => dot(p, 8),
  },
  runes: {
    n: 16,
    cols: ["#9dffea", "#c77dff", "#7fd8ff"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.15 + R() * 0.25), { s: 14 + R() * 16, ch: "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ"[Math.floor(R() * 24)], a: 0 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 1800 + p.ph) * 0.25 * K;
      p.a = 0.18 + 0.32 * Math.max(0, Math.sin(t / 1400 + p.ph));
      return p.y > -30 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.fillStyle = p.c;
      c.font = `${p.s * K}px serif`;
      c.fillText(p.ch, p.x, p.y);
    },
  },
  gears: {
    n: 10,
    cols: ["#c9b38a", "#8d8d99", "#e0a85a"],
    spawn: (p, i) =>
      Object.assign(rise(p, i, 0.12 + R() * 0.2), {
        r: 10 + R() * 22,
        teeth: 8 + Math.floor(R() * 5),
        rot: R() * TAU,
        spin: (R() < 0.5 ? -1 : 1) * (0.002 + R() * 0.004),
        a: 0.12 + R() * 0.16,
      }),
    move: (p) => {
      p.y += p.vy;
      p.rot += p.spin;
      return p.y > -60 * K;
    },
    draw: (p) => {
      const c = ctx(),
        r = p.r * K,
        n = p.teeth;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.strokeStyle = p.c;
      c.lineWidth = 2 * K;
      c.beginPath();
      for (let k = 0; k < n * 2; k++) {
        const a = (k / (n * 2)) * TAU,
          rr = k % 2 ? r : r * 1.22;
        c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      c.closePath();
      c.stroke();
      c.beginPath();
      c.arc(0, 0, r * 0.4, 0, TAU);
      c.stroke();
      c.restore();
    },
  },
  ash: {
    n: 80,
    cols: ["#a8a8a8", "#7d7d7d"],
    spawn: (p, i) => Object.assign(fall(p, i, 0.25 + R() * 0.5), { r: 1 + R() * 2, a: 0.3 + R() * 0.4, rot: R() * TAU }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 1400 + p.ph) * 0.5 * K;
      p.rot += 0.01;
      return p.y < H + 20 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.fillStyle = p.c;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.fillRect(-p.r * K, -p.r * 0.5 * K, p.r * 2 * K, p.r * K);
      c.restore();
    },
  },
  rain: {
    n: 130,
    cols: ["#b9d3ff"],
    spawn: (p, i) => Object.assign(fall(p, i, 10 + R() * 6), { len: 14 + R() * 18, a: 0.12 + R() * 0.25 }),
    move: (p) => {
      p.y += p.vy;
      p.x -= p.vy * 0.18;
      return p.y < H + 40 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.strokeStyle = p.c;
      c.lineWidth = K;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x + p.len * 0.18 * K, p.y - p.len * K);
      c.stroke();
    },
  },
  fog: {
    n: 9,
    cols: ["#ffffff"],
    spawn: (p, i) =>
      Object.assign(p, {
        x: i ? R() * W : -0.4 * W,
        y: H * (0.2 + R() * 0.8),
        r: ((0.18 + R() * 0.2) * H) / K,
        vx: (0.15 + R() * 0.3) * K,
        c: col(),
        a: 0.1 + R() * 0.08,
      }),
    move: (p) => {
      p.x += p.vx;
      return p.x < W + p.r * K;
    },
    draw: (p) => {
      const c = ctx(),
        g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * K);
      g.addColorStop(0, p.c);
      g.addColorStop(1, "transparent");
      c.fillStyle = g;
      c.fillRect(p.x - p.r * K, p.y - p.r * K, p.r * 2 * K, p.r * 2 * K);
    },
  },
  embers: {
    n: 60,
    cols: ["#ff8a3d"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.4 + R() * 1.1), { r: 0.7 + R() * 1.1, vx: 0, b: 0.55 + R() * 0.45, a: 0 }),
    move: (p, t) => {
      p.vx = Math.sin(t / 520 + p.ph) * 0.55 * K;
      p.x += p.vx;
      p.y += p.vy;
      p.a = p.b * (0.65 + 0.35 * Math.sin(t / 45 + p.ph * 7)) * Math.min(1, p.y / (H * 0.35));
      return p.y > -20 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.globalCompositeOperation = "lighter";
      streak(p, 7, p.r * 1.6);
      c.strokeStyle = "#ffe2a8";
      c.lineWidth = p.r * 0.7 * K;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5);
      c.stroke();
      c.globalCompositeOperation = "source-over";
    },
  },
  smoke: {
    n: 16,
    cols: ["#8d8d99"],
    spawn: (p, i) =>
      Object.assign(p, {
        x: R() * W,
        y: i ? R() * H : H + 80 * K,
        r: 50 + R() * 70,
        vy: -(0.08 + R() * 0.16) * K,
        vx: (0.04 + R() * 0.1) * K,
        g: 0.015 + R() * 0.03,
        c: col(),
        a: 0.12 + R() * 0.12,
      }),
    move: (p) => {
      p.y += p.vy;
      p.x += p.vx;
      p.r += p.g;
      return p.y > -p.r * K;
    },
    draw: (p) => puff(p),
  },
  dread: {
    n: 14,
    cols: ["#6b0f18", "#2b0b12", "#3a3a44"],
    spawn: (p, i) =>
      Object.assign(p, { x: i ? R() * W : -0.3 * W, y: H * (0.1 + R() * 0.9), r: 120 + R() * 160, vx: (0.04 + R() * 0.1) * K, c: col(), a: 0.18 + R() * 0.2 }),
    tick: (t) => {
      if (t > fxT) {
        fxT = t + 3000 + R() * 6000;
        flash = 1;
      }
      if (flash > 0) {
        const c = ctx();
        c.globalAlpha = Math.max(0, Math.sin(flash * 9)) * 0.07 * flash;
        c.fillStyle = "#ff1a2e";
        c.fillRect(0, 0, W, H);
        flash -= 0.02;
      }
    },
    move: (p) => {
      p.x += p.vx;
      return p.x < W + p.r * K;
    },
    draw: (p) => puff(p),
  },
  bats: {
    n: 9,
    cols: ["#8a2442", "#5c1a33"],
    spawn: (p, i) =>
      Object.assign(p, { x: i ? R() * W : -40 * K, y: H * (0.05 + R() * 0.6), s: 7 + R() * 9, vx: (0.6 + R() * 0.9) * K, ph: R() * TAU, c: col(), a: 0.85 }),
    move: (p, t) => {
      p.x += p.vx;
      p.y += Math.sin(t / 380 + p.ph) * 0.45 * K;
      return p.x < W + 40 * K;
    },
    draw: (p, t) => {
      const c = ctx(),
        s = p.s * K,
        f = Math.sin(t / 55 + p.ph) * 0.8;
      c.fillStyle = p.c;
      c.beginPath();
      for (const d of [-1, 1]) {
        c.moveTo(p.x, p.y);
        c.quadraticCurveTo(p.x + d * s * 0.6, p.y - s * f, p.x + d * s * 1.6, p.y - s * 0.4 * f);
        c.quadraticCurveTo(p.x + d * s * 0.9, p.y + s * 0.15, p.x, p.y + s * 0.25);
      }
      c.fill();
      c.beginPath();
      c.arc(p.x, p.y, s * 0.28, 0, TAU);
      c.fill();
    },
  },
  storm: {
    n: 140,
    cols: ["#b9d3ff"],
    spawn: (p, i) => Object.assign(fall(p, i, 11 + R() * 6), { len: 16 + R() * 20, a: 0.12 + R() * 0.25 }),
    tick: (t) => {
      if (t > fxT) {
        fxT = t + 2500 + R() * 5000;
        flash = 1;
        let x = W * (0.2 + R() * 0.6);
        bolt = [x, 0];
        for (let y = 0; y < H * (0.4 + R() * 0.4);) {
          y += (20 + R() * 40) * K;
          x += (R() - 0.5) * 60 * K;
          bolt.push(x, y);
        }
      }
      if (flash <= 0) return;
      const c = ctx();
      c.globalAlpha = flash * 0.12;
      c.fillStyle = "#dfe8ff";
      c.fillRect(0, 0, W, H);
      if (flash > 0.55) {
        c.globalAlpha = flash;
        c.strokeStyle = "#f4f7ff";
        c.lineWidth = 2.2 * K;
        c.beginPath();
        c.moveTo(bolt[0]!, bolt[1]!);
        for (let k = 2; k < bolt.length; k += 2) c.lineTo(bolt[k]!, bolt[k + 1]!);
        c.stroke();
      }
      flash -= 0.025;
    },
    move: (p) => {
      p.y += p.vy;
      p.x -= p.vy * 0.22;
      return p.y < H + 40 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.strokeStyle = p.c;
      c.lineWidth = K;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x + p.len * 0.22 * K, p.y - p.len * K);
      c.stroke();
    },
  },
  fireworks: {
    n: 170,
    cols: ["#ff4d6d", "#ffd23f", "#3bceac", "#5e8bff", "#c77dff", "#ffffff"],
    spawn: (p) => Object.assign(p, { life: 0, a: 0, rocket: false }),
    tick: (t) => {
      if (t < fxT) return;
      fxT = t + 500 + R() * 900;
      const r = parts.find((p) => p.life <= 0);
      if (r)
        Object.assign(r, {
          rocket: true,
          x: W * (0.15 + R() * 0.7),
          y: H,
          vx: (R() - 0.5) * 0.4 * K,
          vy: -Math.sqrt(0.02 * K * H * (0.45 + R() * 0.25)),
          life: 1,
          a: 0.9,
          c: "#ffe9b0",
        });
    },
    move: (p) => {
      if (p.life <= 0) return true;
      p.x += p.vx;
      p.y += p.vy;
      if (p.rocket) {
        p.vy += 0.01 * K;
        if (p.vy > -0.5 * K) {
          p.life = 0;
          p.a = 0;
          p.rocket = false;
          const c = col(),
            c2 = col(),
            cx = p.x,
            cy = p.y;
          parts
            .filter((q) => q.life <= 0)
            .slice(0, 46)
            .forEach((q, k) => {
              const a = (k / 46) * TAU + R() * 0.1,
                s = (0.9 + R() * 0.7) * K;
              Object.assign(q, { x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, a: 1, c: k % 3 ? c : c2 });
            });
        }
        return true;
      }
      p.vx *= 0.988;
      p.vy = p.vy * 0.988 + 0.006 * K;
      p.life -= 0.0045;
      p.a = Math.max(0, p.life);
      return true;
    },
    draw: (p) => {
      if (p.life <= 0) return;
      streak(p, p.rocket ? 6 : 5, p.rocket ? 2 : 1.6);
    },
  },
  code: {
    n: 30,
    cols: ["#39ff6a"],
    spawn: (p, i) =>
      Object.assign(p, {
        x: Math.floor(R() * (W / (16 * K))) * 16 * K,
        y: i ? R() * H : -R() * H * 0.5,
        vy: (0.5 + R() * 0.9) * K,
        n: 6 + Math.floor(R() * 8),
        ch: Array.from({ length: 14 }, () => CODE[Math.floor(R() * CODE.length)]!),
        c: "#39ff6a",
        a: 0.5,
      }),
    move: (p) => {
      p.y += p.vy;
      if (R() < 0.01) p.ch[Math.floor(R() * p.ch.length)] = CODE[Math.floor(R() * CODE.length)]!;
      return p.y - p.n * 16 * K < H;
    },
    draw: (p) => {
      const c = ctx(),
        base = c.globalAlpha;
      for (let k = 0; k < p.n; k++) {
        c.globalAlpha = base * (1 - k / p.n);
        glyph({ x: p.x, y: p.y - k * 16 * K, c: k ? "#39ff6a" : "#d8ffe2" }, p.ch[k], 14);
      }
    },
  },
  tracers: {
    n: 22,
    cols: ["#ffd27a", "#ffb347", "#fff1c9"],
    spawn: (p, i) =>
      Object.assign(p, {
        x: i ? R() * W : -40 * K,
        y: H * (0.1 + R() * 0.8),
        vx: (9 + R() * 8) * K,
        vy: (R() - 0.5) * 1.2 * K,
        c: col(),
        a: 0,
        wait: R() * 900,
      }),
    move: (p) => {
      if (p.wait > 0) {
        p.wait--;
        p.a = 0;
        return true;
      }
      p.a = 0.55;
      p.x += p.vx;
      p.y += p.vy;
      return p.x < W + 200 * K;
    },
    draw: (p) => {
      if (p.a) streak(p, 7, 1.4);
    },
  },
  notes: {
    n: 22,
    cols: null,
    spawn: (p, i) => Object.assign(rise(p, i, 0.25 + R() * 0.4), { s: 16 + R() * 18, ch: "♪♫♩♬"[Math.floor(R() * 4)], a: 0.35 + R() * 0.35 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 600 + p.ph) * 0.6 * K;
      return p.y > -40 * K;
    },
    draw: (p) => glyph(p, p.ch, p.s),
  },
  hearts: {
    n: 20,
    cols: ["#ff4d8d", "#ff8fb3", "#ffd1e0"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.2 + R() * 0.35), { s: 12 + R() * 20, a: 0.3 + R() * 0.35 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 700 + p.ph) * 0.5 * K;
      return p.y > -40 * K;
    },
    draw: (p) => glyph(p, "♥", p.s),
  },
  sandstorm: {
    n: 130,
    cols: ["#d9b27a", "#e8c896", "#b88a52"],
    spawn: (p, i) =>
      Object.assign(p, { x: i ? R() * W : -20 * K, y: R() * H, r: 0.6 + R() * 1.6, vx: (2.5 + R() * 3.5) * K, ph: R() * TAU, c: col(), a: 0.2 + R() * 0.35 }),
    move: (p, t) => {
      p.x += p.vx;
      p.y += Math.sin(t / 300 + p.ph) * 0.5 * K;
      return p.x < W + 20 * K;
    },
    draw: (p) => dot(p),
  },
  orbs: {
    n: 18,
    cols: ["#7fd8ff", "#c77dff", "#9dffea"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.15 + R() * 0.3), { r: 1.8 + R() * 2.4, b: 0.4 + R() * 0.5, a: 0 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 1300 + p.ph) * 0.4 * K;
      p.a = p.b * (0.55 + 0.45 * Math.sin(t / 500 + p.ph));
      return p.y > -30 * K;
    },
    draw: (p) => dot(p, 16),
  },
  twinkle: {
    n: 26,
    cols: null,
    spawn: (p) => Object.assign(p, { x: R() * W, y: R() * H, s: 4 + R() * 9, ph: R() * TAU, sp: 0.4 + R() * 0.8, c: col(), a: 0 }),
    move: (p, t) => {
      const v = Math.sin((t / 800) * p.sp + p.ph);
      p.a = v > 0.6 ? (v - 0.6) * 2.2 : 0;
      if (v < -0.99) {
        p.x = R() * W;
        p.y = R() * H;
      }
      return true;
    },
    draw: (p) => {
      if (!p.a) return;
      const c = ctx(),
        s = p.s * K * p.a;
      c.strokeStyle = p.c;
      c.lineWidth = 1.2 * K;
      c.beginPath();
      c.moveTo(p.x - s, p.y);
      c.lineTo(p.x + s, p.y);
      c.moveTo(p.x, p.y - s);
      c.lineTo(p.x, p.y + s);
      c.stroke();
    },
  },
  spores: {
    n: 46,
    cols: ["#b6ff5c", "#e4ff7a", "#7dff8a"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.1 + R() * 0.25), { r: 0.8 + R() * 1.6, b: 0.3 + R() * 0.45, a: 0 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 1600 + p.ph) * 0.35 * K;
      p.a = p.b * (0.5 + 0.5 * Math.sin(t / 700 + p.ph));
      return p.y > -20 * K;
    },
    draw: (p) => dot(p, 7),
  },
  motes: {
    n: 46,
    cols: ["#fff1d6", "#ffe0a8"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.08 + R() * 0.2), { r: 0.9 + R() * 1.6, b: 0.35 + R() * 0.4, a: 0 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 2000 + p.ph) * 0.3 * K;
      p.a = p.b * (0.6 + 0.4 * Math.sin(t / 900 + p.ph));
      return p.y > -20 * K;
    },
    draw: (p) => dot(p, 6),
  },
  fireflies: {
    n: 38,
    cols: ["#ffe066"],
    spawn: (p) => Object.assign(p, { x: R() * W, y: R() * H, r: 1.4 + R() * 1.6, ph: R() * TAU, sp: 0.6 + R() * 0.8, c: col(), a: 0 }),
    move: (p, t) => {
      p.x += Math.cos((t / 1700) * p.sp + p.ph) * 0.45 * K;
      p.y += Math.sin((t / 1300) * p.sp + p.ph * 2) * 0.35 * K;
      p.a = 0.15 + 0.75 * Math.max(0, Math.sin((t / 900) * p.sp + p.ph));
      return true;
    },
    draw: (p) => dot(p, 14),
  },
  leaves: {
    n: 34,
    cols: ["#8fd14f"],
    spawn: (p, i) => Object.assign(fall(p, i, 0.4 + R() * 0.6), { r: 2.5 + R() * 2.5, a: 0.5 + R() * 0.4 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 900 + p.ph) * 1.2 * K;
      return p.y < H + 20 * K;
    },
    draw: (p, t) => {
      const c = ctx();
      c.fillStyle = p.c;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(Math.sin(t / 900 + p.ph));
      c.beginPath();
      c.ellipse(0, 0, p.r * 1.6 * K, p.r * 0.7 * K, 0, 0, TAU);
      c.fill();
      c.restore();
    },
  },
  petals: {
    n: 42,
    cols: ["#ffb3c8", "#ffd1dc"],
    spawn: (p, i) => Object.assign(fall(p, i, 0.5 + R() * 0.7), { r: 2 + R() * 2, a: 0.55 + R() * 0.35 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += (0.6 + Math.sin(t / 800 + p.ph)) * 0.8 * K;
      return p.y < H + 20 * K && p.x < W + 20 * K;
    },
    draw: (p, t) => {
      const c = ctx();
      c.fillStyle = p.c;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(t / 600 + p.ph);
      c.scale(1, Math.abs(Math.sin(t / 400 + p.ph)) * 0.8 + 0.2);
      c.beginPath();
      c.ellipse(0, 0, p.r * 1.4 * K, p.r * K, 0, 0, TAU);
      c.fill();
      c.restore();
    },
  },
  butterflies: {
    n: 12,
    cols: ["#5ab4ff"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.3 + R() * 0.4), { r: 4 + R() * 3, a: 0.75 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 1100 + p.ph) * 1.1 * K;
      return p.y > -30 * K;
    },
    draw: (p, t) => {
      const c = ctx(),
        f = Math.abs(Math.sin(t / 110 + p.ph)) * 0.9 + 0.1;
      c.fillStyle = p.c;
      for (const s of [-1, 1]) {
        c.beginPath();
        c.ellipse(p.x + s * p.r * f * K, p.y, p.r * f * K, p.r * 1.3 * K, s * 0.4, 0, TAU);
        c.fill();
      }
    },
  },
  bubbles: {
    n: 36,
    cols: ["#ffffff"],
    spawn: (p, i) => Object.assign(rise(p, i, 0.3 + R() * 0.7), { r: 2 + R() * 5, a: 0.25 + R() * 0.3 }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 700 + p.ph) * 0.5 * K;
      return p.y > -20 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.strokeStyle = p.c;
      c.lineWidth = K;
      c.beginPath();
      c.arc(p.x, p.y, p.r * K, 0, TAU);
      c.stroke();
    },
  },
  ripples: {
    n: 7,
    cols: ["#bfe3ff"],
    spawn: (p, i) =>
      Object.assign(p, { x: R() * W, y: H * (0.45 + R() * 0.5), age: i ? R() * 3000 : 0, life: 2600 + R() * 1400, max: 40 + R() * 70, c: col(), a: 0 }),
    move: (p) => {
      p.age += 16;
      p.a = 0.45 * (1 - p.age / p.life);
      return p.age < p.life;
    },
    draw: (p) => {
      const c = ctx(),
        r = p.max * (p.age / p.life) * K;
      c.strokeStyle = p.c;
      c.lineWidth = 1.5 * K;
      for (const m of [1, 0.6]) {
        c.beginPath();
        c.ellipse(p.x, p.y, r * m, r * m * 0.3, 0, 0, TAU);
        c.stroke();
      }
    },
  },
  streaks: {
    n: 40,
    cols: null,
    spawn: (p, i) =>
      Object.assign(p, { x: i ? R() * W : W + R() * W * 0.3, y: R() * H, len: 80 + R() * 160, vx: (12 + R() * 16) * K, c: col(), a: 0.12 + R() * 0.3 }),
    move: (p) => {
      p.x -= p.vx;
      return p.x > -p.len * K;
    },
    draw: (p) => {
      const c = ctx(),
        g = c.createLinearGradient(p.x, 0, p.x + p.len * K, 0);
      g.addColorStop(0, p.c);
      g.addColorStop(1, "transparent");
      c.strokeStyle = g;
      c.lineWidth = 1.5 * K;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x + p.len * K, p.y);
      c.stroke();
    },
  },
  sparks: {
    n: 64,
    cols: null,
    spawn: (p) => Object.assign(p, { life: 0, a: 0 }),
    tick: (t) => {
      if (t < fxT) return;
      fxT = t + 500 + R() * 900;
      const cx = W * (0.15 + R() * 0.7),
        cy = H * (0.15 + R() * 0.7),
        c = col();
      parts
        .filter((p) => p.life <= 0)
        .slice(0, 16)
        .forEach((p) => {
          const a = R() * TAU,
            s = (2 + R() * 5) * K;
          Object.assign(p, { x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, c, a: 1 });
        });
    },
    move: (p) => {
      if (p.life <= 0) return true;
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.93;
      p.vy = p.vy * 0.93 + 0.08 * K;
      p.life -= 0.025;
      p.a = Math.max(0, p.life);
      return true;
    },
    draw: (p) => {
      if (p.life <= 0) return;
      const c = ctx();
      c.strokeStyle = p.c;
      c.lineWidth = 1.8 * K;
      c.beginPath();
      c.moveTo(p.x, p.y);
      c.lineTo(p.x - p.vx * 3, p.y - p.vy * 3);
      c.stroke();
    },
  },
  confetti: {
    n: 70,
    cols: ["#ff4d6d", "#ffd23f", "#3bceac", "#5e8bff", "#c77dff"],
    spawn: (p, i) => Object.assign(fall(p, i, 0.8 + R() * 1.2), { r: 3 + R() * 3, a: 0.85, rot: R() * TAU }),
    move: (p, t) => {
      p.y += p.vy;
      p.x += Math.sin(t / 600 + p.ph) * 0.8 * K;
      p.rot += 0.05;
      return p.y < H + 20 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.fillStyle = p.c;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.scale(1, Math.cos(p.rot * 2));
      const r = p.r * K * (page ? 0.6 : 1);
      c.fillRect(-r, -r * 0.5, r * 2, r);
      c.restore();
    },
  },
  suits: {
    n: 22,
    cols: ["#ff3b3b", "#f2efe8"],
    spawn: (p, i) => Object.assign(fall(p, i, 0.35 + R() * 0.5), { r: 14 + R() * 16, a: 0.25 + R() * 0.35, ch: "♠♥♦♣"[Math.floor(R() * 4)], rot: R() * TAU }),
    move: (p, t) => {
      p.y += p.vy;
      p.rot += 0.006;
      p.x += Math.sin(t / 1500 + p.ph) * 0.3 * K;
      return p.y < H + 40 * K;
    },
    draw: (p) => {
      const c = ctx();
      c.fillStyle = "♥♦".includes(p.ch) ? "#ff3b3b" : p.c;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(Math.sin(p.rot) * 0.6);
      c.font = `${p.r * K}px serif`;
      c.fillText(p.ch, -p.r * 0.35 * K, p.r * 0.35 * K);
      c.restore();
    },
  },
  pixels: {
    n: 50,
    cols: null,
    spawn: (p, i) => Object.assign(rise(p, i, 0.3 + R() * 0.6), { r: 2 + Math.floor(R() * 4), a: 0.6 }),
    move: (p, t) => {
      p.y += p.vy;
      p.a = Math.sin(t / 250 + p.ph) > -0.3 ? 0.65 : 0.1;
      return p.y > -20 * K;
    },
    draw: (p) => {
      const c = ctx(),
        s = p.r * 2 * K;
      c.fillStyle = p.c;
      c.fillRect(Math.round(p.x / s) * s, Math.round(p.y / s) * s, s, s);
    },
  },
  glitch: {
    n: 7,
    cols: null,
    spawn: (p) => Object.assign(p, { on: 0, next: R() * 2500, y: R() * H, h: (2 + R() * 10) * K, x: R() * W * 0.6, w: W * (0.1 + R() * 0.5), c: col(), a: 0 }),
    move: (p, t) => {
      if (t > p.next)
        Object.assign(p, { on: t + 60 + R() * 120, next: t + 600 + R() * 2600, y: R() * H, x: R() * W * 0.6, w: W * (0.1 + R() * 0.5), c: col() });
      p.a = t < p.on ? 0.22 : 0;
      return true;
    },
    draw: (p) => {
      if (!p.a) return;
      const c = ctx();
      c.fillStyle = p.c;
      c.fillRect(p.x, p.y, p.w, p.h);
      c.fillRect(p.x + 8 * K, p.y + p.h + 3 * K, p.w * 0.4, 2 * K);
    },
  },
  stars: {
    n: 130,
    cols: ["#ffffff"],
    spawn: (p) => Object.assign(p, { x: R() * W, y: R() * H, r: 0.5 + R() * 1.2, ph: R() * TAU, sp: 0.5 + R() * 1.5, c: col(), a: 0 }),
    move: (p, t) => {
      p.a = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin((t / 700) * p.sp + p.ph));
      p.y += 0.03 * K;
      return p.y < H;
    },
    draw: (p) => dot(p, p.r > 1.3 ? 6 : 0),
  },
  prism: {
    n: 70,
    cols: ["#ffffff"],
    spawn: (p, i) =>
      Object.assign(p, { x: i ? R() * W : -20 * K, y: R() * H, r: 1.5 + R() * 3, vx: (0.25 + R() * 0.5) * K, ph: R() * TAU, rot: R() * TAU, a: 0 }),
    move: (p, t) => {
      p.x += p.vx;
      p.y += p.vx * 0.27;
      p.rot += 0.02;
      p.a = 0.35 + 0.5 * Math.max(0, Math.sin(t / 500 + p.ph));
      return p.x < W + 20 * K && p.y < H + 20 * K;
    },
    draw: (p) => {
      const c = ctx(),
        r = p.r * K;
      c.fillStyle = "#ffffff";
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.fillRect(-r, -r, r * 2, r * 2);
      c.restore();
    },
  },
  dust: {
    n: 60,
    cols: ["#e2c58f"],
    spawn: (p, i) =>
      Object.assign(p, { x: i ? R() * W : -20 * K, y: R() * H, r: 0.8 + R() * 2.2, vx: (0.2 + R() * 0.7) * K, ph: R() * TAU, c: col(), a: 0.15 + R() * 0.35 }),
    move: (p, t) => {
      p.x += p.vx;
      p.y += Math.sin(t / 1200 + p.ph) * 0.3 * K;
      return p.x < W + 20 * K;
    },
    draw: (p) => dot(p),
  },
};

const STEP_MS = 1000 / 240;

function resize(canvas: HTMLCanvasElement) {
  K = Math.min(devicePixelRatio, 1);
  const w = Math.round(canvas.clientWidth * K),
    h = Math.round(canvas.clientHeight * K);
  if (!w || !h || (w === W && h === H)) return;
  const sx = W ? w / W : 1,
    sy = H ? h / H : 1;
  W = canvas.width = w;
  H = canvas.height = h;
  for (const p of parts) {
    p.x *= sx;
    p.y *= sy;
  }
  clean = false;
  drawn = false;
}

export function startFx(canvas: HTMLCanvasElement): () => void {
  c2 = canvas.getContext("2d");
  resize(canvas);
  const ro = new ResizeObserver(() => resize(canvas));
  ro.observe(canvas);
  let raf = 0,
    last = 0,
    acc = 0;
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    const c = ctx();
    const E = EFFECTS[mode];
    if (asleep) {
      last = 0;
      return;
    }
    const idle = !enabled || !E || mode === "none";
    if (idle && clean) {
      last = 0;
      return;
    }
    if (!idle && last && (t - last < (calm ? Math.max(drawMs, 29) : drawMs) || (t < hold && !prism))) return;
    acc += (last ? Math.min(t - last, 100) : drawMs) * (slow ? 0.25 : 1);
    last = t;
    c.clearRect(0, 0, W, H);
    clean = idle;
    if (idle) return;
    const settle = slow && !drawn;
    const steps = settle ? 720 : Math.floor(acc / STEP_MS);
    if (!settle) acc -= steps * STEP_MS;
    drawn = true;
    const fade = Math.max(0, Math.min(1, (t - born) / 600));
    E.tick?.(t);
    page = document.body.classList.contains("s-page");
    c.globalAlpha = 1;
    for (const p of parts) {
      for (let k = 0; k < steps; k++)
        if (!E.move!(p, t)) {
          E.spawn!(p, false);
          break;
        }
      c.globalAlpha = p.a * fade;
      E.draw!(p, t);
    }
    c.globalAlpha = 1;
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
  };
}

let asked: [FxPick, string] = [["none"], "#ffffff"],
  prism = false;
export function setPrism(on: boolean): void {
  prism = on;
  setFx(...asked);
}

export function setFx(pick: FxPick, accentCss: string): void {
  asked = [pick, accentCss];
  const [next, own] = prism ? ["prism"] : pick;
  const nextCols = own ?? EFFECTS[next]?.cols ?? [accentCss];
  const key = `${next}|${nextCols}`;
  if (key === wanted) return;
  wanted = key;
  mode = next;
  cols = nextCols;
  fxT = 0;
  flash = 0;
  born = performance.now();
  const E = EFFECTS[mode]!;
  parts = Array.from({ length: Math.round(E.n * extra) }, () => E.spawn!({}, true));
  c2?.clearRect(0, 0, W, H);
  clean = false;
  drawn = false;
}

export function setFxQuality(q: "eco" | "mid" | "ultra"): void {
  drawMs = q === "eco" ? 1000 / 15 : q === "mid" ? 1000 / 51 : 0;
  slow = q === "eco";
  drawn = false;
  const e = q === "ultra" ? 1.5 : 1;
  if (e !== extra) {
    extra = e;
    wanted = "";
    setFx(...asked);
  }
}
export function setFxEnabled(on: boolean, canvas: HTMLCanvasElement | null): void {
  enabled = on;
  canvas?.classList.toggle("off", !on);
}
