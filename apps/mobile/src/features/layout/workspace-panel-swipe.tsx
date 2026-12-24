import { createContext, use, useState, type ReactNode } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";

type RegisterPanelSwipe = (open: () => void) => () => void;

const PanelSwipeContext = createContext<RegisterPanelSwipe>(() => () => {});

export function useRegisterPanelSwipe() {
  return use(PanelSwipeContext);
}

function panelSwipe(open: (() => void) | null, disabled: boolean, width: number) {
  return Gesture.Pan()
    .enabled(open !== null && !disabled)
    .maxPointers(1)
    .hitSlop({ right: 0, width })
    .activeOffsetX(-12)
    .failOffsetY([-16, 16])
    .onEnd((event, finished) => {
      if (!finished || open === null || -event.translationX <= Math.abs(event.translationY)) return;
      if (event.velocityX < -800 || (event.translationX < -60 && event.velocityX < 800)) {
        scheduleOnRN(open);
      }
    });
}

export function WorkspacePanelSwipe(props: {
  readonly disabled: boolean;
  readonly rightInset: number;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState<(() => void) | null>(null);
  const [register] = useState((): RegisterPanelSwipe => (handler) => {
    setOpen(() => handler);
    return () => setOpen((current) => (current === handler ? null : current));
  });
  const gesture = panelSwipe(open, props.disabled, 44 + props.rightInset);
  return (
    <PanelSwipeContext value={register}>
      <GestureDetector gesture={gesture}>
        <View className="flex-1" collapsable={false}>
          {props.children}
        </View>
      </GestureDetector>
    </PanelSwipeContext>
  );
}
