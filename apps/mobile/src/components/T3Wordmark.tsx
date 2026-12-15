import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 95 / 57;
  return (
    <Svg
      accessibilityLabel="R3"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="0 0 95 57"
    >
      <ThemedPath
        fillRule="evenodd"
        d="M0 56V0H24C38 0 46 7 46 19C46 27 42 33 35 36L48 56H33L22 38H13V56ZM13 11V27H23C29 27 33 24 33 19C33 14 29 11 23 11ZM52 0H93V10L78 23C89 24 95 30 95 39C95 50 86 57 72 57C63 57 55 54 50 49L57 40C61 44 66 46 72 46C78 46 82 43 82 39C82 34 78 32 71 32H64V23L78 11H52Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
