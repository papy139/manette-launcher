/** Spacewar : banc d'essai Steamworks (appid 480). */
export const isSpacewar = (g: { steamAppId?: string | null; name: string }): boolean => g.steamAppId === "480" || /^spacewar\b/i.test(g.name.trim());
