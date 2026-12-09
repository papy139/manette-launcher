import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const kept = new Map<string, unknown>();

export function useKept<T>(key: string, init: T): [T, Dispatch<SetStateAction<T>>] {
  const [v, set] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : init));
  useEffect(() => {
    kept.set(key, v);
  }, [key, v]);
  return [v, set];
}
