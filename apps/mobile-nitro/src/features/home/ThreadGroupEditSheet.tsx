import { useAtomValue } from "@effect/atom-react";
import {
  draftIconColor,
  editedThreadGroup,
  groupIconColorLabels,
  groupIconNames,
  groupIconSvg,
} from "@t3tools/client-runtime/thread-group-editor";
import { ProjectIconColor, type ProjectIconOverride } from "@t3tools/contracts/project";
import { PROJECT_ICON_COLORS } from "@t3tools/shared/mobileTheme";
import { msg } from "gt-i18n";
import { useNavigation, useRoute } from "nitro-ui-navigation";
import { Image, Text, TextInput, View } from "nitro-ui-renderer";
import { useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { preferencesAtom } from "../../state/preferences.ts";
import { Button } from "../../ui/Button.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { ThreadGroupGlyph } from "../../ui/ProjectFavicon.tsx";
import { svgImageLoaderFor } from "../../ui/RemoteImage.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useTextScale } from "../../ui/typography.ts";
import { editThreadGroup, threadGroupDraft } from "./threadGroupActions.ts";

export function ThreadGroupTint(props: {
  readonly color: ProjectIconColor;
  readonly heading?: boolean;
  readonly end: boolean;
  readonly inset?: number;
}) {
  const enabled = useAtomValue(preferencesAtom, (prefs) => prefs.sidebarThreadGroupTint);
  const theme = useTheme();
  const inset = props.inset ?? 8;
  return enabled ? (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: "absolute", left: inset, right: inset, top: 0, bottom: 0 }}
      style={{
        background: PROJECT_ICON_COLORS[props.color] + (theme.appearance === "dark" ? "1a" : "14"),
        cornerRadius: props.heading || props.end ? 10 : 0,
        maskedCorners: [
          ...(props.heading ? (["topLeft", "topRight"] as const) : []),
          ...(props.end ? (["bottomLeft", "bottomRight"] as const) : []),
        ],
      }}
    />
  ) : null;
}

/** The group's icon at `size` times the text scale, like the text beside it. */
export function ThreadGroupIcon({ icon, size }: { icon: ProjectIconOverride; size: number }) {
  const textScale = useTextScale();
  if (icon.kind !== "lucide") return <ThreadGroupGlyph icon={icon} size={size} />;
  const scaled = size * textScale;
  const uri = "data:image/svg+xml," + encodeURIComponent(groupIconSvg(icon));
  return (
    <Image image={svgImageLoaderFor(uri, scaled * 3)} layout={{ width: scaled, height: scaled }} />
  );
}

const tile = { width: 44, height: 44, justifyContent: "center", alignItems: "center" } as const;
type TileLayout = {
  readonly width: number;
  readonly height: number;
  readonly justifyContent: "center";
  readonly alignItems: "center";
};
const iconTiles = new Map<number, TileLayout>();

/** A lucide tile, grown with the text-scaled icon it holds and never below the 44 pt target. */
function iconTile(scale: number): TileLayout {
  if (scale <= 1) return tile;
  let layout = iconTiles.get(scale);
  if (layout === undefined) {
    layout = { ...tile, width: 44 * scale, height: 44 * scale };
    iconTiles.set(scale, layout);
  }
  return layout;
}
const grid = { flexDirection: "row", flexWrap: "wrap" } as const;

export function ThreadGroupEditSheet() {
  const group = useRoute().params as DetailRoutes["ThreadGroupEdit"];
  const navigation = useNavigation();
  const theme = useTheme();
  const m = useMessages();
  const [draft, setDraft] = useState(() => threadGroupDraft(group));
  const [search, setSearch] = useState("");
  const next = editedThreadGroup(draft);
  const modes = [
    { value: "lucide", label: m(msg("Icon")) },
    { value: "emoji", label: m(msg("Emoji")) },
    { value: "monogram", label: m(msg("Monogram")) },
  ] as const;
  const field = draft.mode === "emoji" ? "emoji" : "letters";
  const inputLabel =
    draft.mode === "lucide"
      ? m(msg("Search"))
      : draft.mode === "emoji"
        ? m(msg("Emoji"))
        : m(msg("Letters"));
  const names = draft.mode === "lucide" ? groupIconNames(search) : [];
  const iconTileLayout = iconTile(useTextScale());
  const selectedColor = draftIconColor(draft);
  const tileButton = (title: string, selected: boolean, onPress: () => void) => (
    <MenuOverlay
      items={[]}
      onSelect={() => {}}
      onPress={onPress}
      accessibilityTitle={
        selected ? m(msg`${{ title }} (selected)`) : m(msg`${{ title }} (not selected)`)
      }
    />
  );
  const inputStyle = { background: theme.inputBackground, cornerRadius: 12 };
  return (
    <ScrollPage lazy gap={14} paddingHorizontal={20} paddingTop={16} paddingBottom={32}>
      <View
        layout={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 }}
        style={inputStyle}
      >
        {next?.icon ? <ThreadGroupIcon icon={next.icon} size={28} /> : null}
        <TextInput
          layout={{ flex: 1, height: 48 }}
          placeholder={m(msg("Group name"))}
          defaultValue={draft.name}
          onTextChanged={({ text }) => setDraft({ ...draft, name: text })}
        />
      </View>
      <SegmentedControl
        options={modes}
        selected={draft.mode}
        onSelect={(mode) => setDraft({ ...draft, mode })}
      />
      <View layout={{ paddingHorizontal: 12 }} style={inputStyle}>
        <TextInput
          key={draft.mode}
          layout={{ height: 48 }}
          placeholder={inputLabel}
          defaultValue={draft.mode === "lucide" ? search : draft[field]}
          onTextChanged={({ text }) =>
            draft.mode === "lucide" ? setSearch(text) : setDraft({ ...draft, [field]: text })
          }
        />
      </View>
      {draft.mode !== "emoji" ? (
        <View layout={grid}>
          {ProjectIconColor.literals.map((color) => (
            <View key={color} layout={tile}>
              <View
                layout={{
                  width: 32,
                  height: 32,
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: selectedColor === color ? 2 : 0,
                }}
                style={{ borderColor: PROJECT_ICON_COLORS[color], cornerRadius: 16 }}
              >
                <View
                  layout={{ width: 24, height: 24 }}
                  style={{ cornerRadius: 12, background: PROJECT_ICON_COLORS[color] }}
                />
              </View>
              {tileButton(m(groupIconColorLabels[color]), selectedColor === color, () =>
                setDraft({ ...draft, color, iconName: draft.iconName ?? "folder-code" }),
              )}
            </View>
          ))}
        </View>
      ) : null}
      {draft.mode === "lucide" ? (
        <View layout={grid}>
          {names.length === 0 ? (
            <Text color={theme.muted} fontSize={14}>
              {m(msg("No results"))}
            </Text>
          ) : null}
          {names.map((name) => (
            <View
              key={name}
              layout={iconTileLayout}
              style={draft.iconName === name ? inputStyle : {}}
            >
              <ThreadGroupIcon icon={{ kind: "lucide", name, color: draft.color }} size={22} />
              {tileButton(name, draft.iconName === name, () =>
                setDraft({ ...draft, iconName: name }),
              )}
            </View>
          ))}
        </View>
      ) : null}
      {draft.mode !== "lucide" || draft.iconName ? (
        <Button
          fullWidth
          tone="text"
          label={m(msg("Remove icon"))}
          onPress={() => setDraft({ ...draft, mode: "lucide", iconName: undefined })}
        />
      ) : null}
      <Button
        label={m(msg("Save"))}
        fullWidth
        disabled={!next}
        onPress={() => {
          if (!next) return;
          editThreadGroup(draft);
          navigation.goBack();
        }}
      />
      <Button label={m(msg("Cancel"))} tone="text" onPress={() => navigation.goBack()} />
    </ScrollPage>
  );
}
