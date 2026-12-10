import { useStore } from "./store";

/** Option « boucler les menus » (accessibilité : le focus revient au premier élément). */
export const loopOn = (): boolean => useStore.getState().settings.loopMenus;
