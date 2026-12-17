import { useGT } from "gt-react-native";
import { useState } from "react";
import { TextInput } from "react-native";

export function FileEditorInput(props: {
  readonly value: string;
  readonly editable: boolean;
  readonly onChangeText: (text: string) => void;
}) {
  const gt = useGT();
  const [hasFocused, setHasFocused] = useState(false);
  return (
    <TextInput
      accessibilityLabel={gt`File contents`}
      autoCapitalize="none"
      autoCorrect={false}
      className="flex-1 px-4 py-3 font-mono text-base text-foreground"
      multiline
      onFocus={() => setHasFocused(true)}
      selection={hasFocused ? undefined : { start: 0, end: 0 }}
      spellCheck={false}
      style={{ textAlignVertical: "top" }}
      {...props}
    />
  );
}
