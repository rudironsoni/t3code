const PENDING_USER_INPUT_MAX_HEIGHT = 560;
const PENDING_USER_INPUT_MIN_HEIGHT = 160;
const PENDING_USER_INPUT_VERTICAL_GAP = 12;

export const ESTIMATED_KEYBOARD_HEIGHT = 336;

/** Card transitions and feed insets must share timing to avoid drift. */
export const USER_INPUT_TOGGLE_DURATION_MS = 220;

export function derivePendingUserInputMaxHeight(input: {
  readonly windowHeight: number;
  readonly keyboardHeight: number;
  readonly navigationHeaderHeight: number;
  readonly composerOverlapHeight: number;
  /** Room a question leaves free when it outgrows the maximum; null keeps the maximum. */
  readonly growthReserve: number | null;
}): number {
  "worklet";
  const availableHeight =
    input.windowHeight -
    Math.max(0, input.keyboardHeight) -
    Math.max(0, input.navigationHeaderHeight) -
    Math.max(0, input.composerOverlapHeight) -
    PENDING_USER_INPUT_VERTICAL_GAP;

  const cappedHeight = Math.max(
    PENDING_USER_INPUT_MIN_HEIGHT,
    Math.min(PENDING_USER_INPUT_MAX_HEIGHT, availableHeight),
  );
  return input.growthReserve === null
    ? cappedHeight
    : Math.max(cappedHeight, availableHeight - input.growthReserve);
}

// Keeps part of the chat readable above the card.
const CAPTAIN_REQUEST_CHAT_RESERVE = 140;
// The card's title row and margins.
const CAPTAIN_REQUEST_CHROME = 48;
// Less than this shows no usable part of a request, so only its title row stays.
const CAPTAIN_REQUEST_MIN_BODY = 64;

/** With less height than this, a field in the request card and the composer do not both fit. */
export const CAPTAIN_REQUEST_FIELD_VIEWPORT = 300;

/** The request a captain's thread is waiting on sits above the composer, which keeps its place. */
export function deriveCaptainRequestMaxHeight(input: {
  /** What a question that replaces the composer may take. */
  readonly questionMaxHeight: number;
  readonly roomAboveComposer: number;
  /** Typing in the composer folds a request that no longer fits; one being answered stays open. */
  readonly composing: boolean;
}): number {
  "worklet";
  const room = input.roomAboveComposer - PENDING_USER_INPUT_VERTICAL_GAP - CAPTAIN_REQUEST_CHROME;
  const wanted = Math.max(
    PENDING_USER_INPUT_MIN_HEIGHT,
    input.questionMaxHeight - CAPTAIN_REQUEST_CHAT_RESERVE,
  );
  if (!input.composing) return Math.max(PENDING_USER_INPUT_MIN_HEIGHT, Math.min(room, wanted));
  return room < CAPTAIN_REQUEST_MIN_BODY ? 0 : Math.min(room, wanted);
}

// Card padding, border and the gaps around the question text and the footer.
const QUESTION_CARD_SPACING = 60;
const QUESTION_TEXT_MIN_HEIGHT = 80;
const NEXT_QUESTION_PEEK = 40;

/** A long question scrolls in the room its answers leave, so they stay in view. */
export function deriveQuestionTextMaxHeight(input: {
  readonly cardMaxHeight: number;
  readonly footerHeight: number;
  readonly answersHeight: number;
  readonly hasNext: boolean;
}): number {
  "worklet";
  return Math.max(
    QUESTION_TEXT_MIN_HEIGHT,
    input.cardMaxHeight -
      input.footerHeight -
      input.answersHeight -
      QUESTION_CARD_SPACING -
      (input.hasNext ? NEXT_QUESTION_PEEK : 0),
  );
}
