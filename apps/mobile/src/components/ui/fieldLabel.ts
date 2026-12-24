/** The label column beside a field (`w-28`), in ems of the body text. */
const LABEL_COLUMN_EMS = 6.1;

/** Japanese and Chinese wrap between any two characters, so they never split a word. */
const WRAPS_ANYWHERE = /[\u3040-\u30ff\u3400-\u9fff]/u;

const characterEms = (character: string) =>
  /[\uac00-\ud7af]/u.test(character) ? 0.95 : /[\p{Lu}\d_]/u.test(character) ? 0.68 : 0.55;

/**
 * Whether a word of `label` is wider than the column beside its field, as in "ANTHROPIC_API_KEY",
 * where wrapping would split it. The label then goes above the field.
 */
export const labelNeedsOwnLine = (label: string, fontScale: number): boolean =>
  label
    .split(/[\s-]+/u)
    .some(
      (word) =>
        !WRAPS_ANYWHERE.test(word) &&
        Array.from(word).reduce((ems, character) => ems + characterEms(character), 0) * fontScale >
          LABEL_COLUMN_EMS,
    );
