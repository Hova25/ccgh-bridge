import type { Configuration } from "./configuration";

// A missing key and an empty list both run nothing, and do not mean the same: nobody has chosen, or
// somebody chose none.
export const uncheckedNotice = ({ settings }: { settings: Configuration }): string | null =>
  settings.check === undefined
    ? `check is missing from ccgh.json, so ccgh runs none of this project's checks before a commit or on a pull request; write its commands there and run ccgh init again, or write "check": [] for none, on purpose`
    : null;
