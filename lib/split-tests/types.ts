export type SplitTestArm = {
  key: string;
  label: string;
};

export type SplitTestStatus = "disabled" | "enabled";

export type SplitTestRow = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: SplitTestStatus;
  arms: SplitTestArm[];
  created_at: string;
};

/** Known arm keys for the bump-order test. */
export type BumpOrderArm = "fire-first" | "shortcut-first";

export const BUMP_ORDER_TEST_KEY = "bump-order";
export const BUMP_ORDER_DEFAULT_ARM: BumpOrderArm = "fire-first";
