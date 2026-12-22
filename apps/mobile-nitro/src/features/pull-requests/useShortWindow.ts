import { useScreenSize } from "../thread/embedWidth.ts";

/** A phone held landscape, where the keyboard leaves room for little else. */
export function useShortWindow(): boolean {
  const { width, height } = useScreenSize();
  return width > height && height < 500;
}
