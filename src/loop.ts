import { useStore } from "./store";

export const loopOn = (): boolean => useStore.getState().settings.loopMenus;
