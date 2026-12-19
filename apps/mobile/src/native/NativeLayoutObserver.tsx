import type { NativeLayoutMetrics } from "../lib/reserved-regions";

export function NativeLayoutObserver(_props: {
  readonly observesPhoneWindow?: boolean;
  readonly onChange?: (metrics: NativeLayoutMetrics) => void;
}) {
  return null;
}
