import { isBranchName } from "./configuration";

// The commands ccgh shows are there to be copied, and git accepts a semicolon in a name. Quoting is
// no way out: no one form means the same to every shell.
export const nameInCommand = ({
  name,
  placeholder,
}: {
  name: string;
  placeholder: string;
}): string => (isBranchName(name) ? name : `<${placeholder}>`);
