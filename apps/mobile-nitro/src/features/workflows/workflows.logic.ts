import { MAX_WORKFLOW_SKIPPED_RUNS_KEPT } from "@t3tools/contracts/settings";

/** apps/mobile's NEW_FILE: what a new definitions file starts as. */
export const NEW_WORKFLOW_FILE = `const { workflow } = T3;

workflow(
  "my-workflow",
  { version: 1, payload: Schema.Struct({}) },
  Effect.fn(function* () {}),
);
`;

/** Every workflow the hosts define or have run, sorted; a chosen one that has gone stays first. */
export function workflowNameOptions(
  snapshots: ReadonlyArray<{
    readonly workflows: ReadonlyArray<{ readonly name: string }>;
    readonly runs: ReadonlyArray<{ readonly workflow: string }>;
  }>,
  selected: string | null,
): string[] {
  const names = [
    ...new Set(
      snapshots.flatMap((snapshot) => [
        ...snapshot.workflows.map(({ name }) => name),
        ...snapshot.runs.map((run) => run.workflow),
      ]),
    ),
  ].toSorted((left, right) => left.localeCompare(right));
  return selected === null || names.includes(selected) ? names : [selected, ...names];
}

/** The file a typed name makes: `.ts` unless it already names a script. Null when blank. */
export function definitionFileName(input: string): string | null {
  const name = input.trim();
  if (name === "") return null;
  return /\.(ts|mts|js|mjs)$/.test(name) ? name : `${name}.ts`;
}

export function parseSkippedRunsKept(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const count = Number(trimmed);
  return count <= MAX_WORKFLOW_SKIPPED_RUNS_KEPT ? count : null;
}

/**
 * `baseline` is the host's source the draft started from (undefined for a new file). A draft is
 * stale once the host's file is neither that nor the draft itself.
 */
export function definitionDraftState(
  draft: { readonly baseline: string | undefined; readonly text: string } | null,
  source: string | undefined,
) {
  const dirty = draft !== null && draft.text !== draft.baseline && draft.text !== source;
  return { dirty, stale: dirty && draft.baseline !== source };
}

const SMART_PUNCTUATION: Readonly<Record<string, string>> = {
  "“": '"',
  "”": '"',
  "„": '"',
  "‘": "'",
  "’": "'",
  // oxlint-disable-next-line t3code/no-em-dash-copy -- the keyboard's dash this undoes, not copy
  "—": "--",
  "…": "...",
};

/** The keyboard's smart punctuation turned back into what TypeScript expects. */
export function plainCodeText(text: string): string {
  return text.replace(/[“”„‘’—…]/g, (mark) => SMART_PUNCTUATION[mark] ?? mark);
}

/** apps/mobile's workflowHostLabel: a host's label, or its address when another shares it. */
export function workflowHostLabel(
  host: { readonly environmentId: string; readonly label: string; readonly address: string | null },
  hosts: ReadonlyArray<{ readonly environmentId: string; readonly label: string }>,
): string {
  const duplicate = hosts.some(
    (other) => other.environmentId !== host.environmentId && other.label === host.label,
  );
  return duplicate ? (host.address ?? host.label) : host.label;
}
