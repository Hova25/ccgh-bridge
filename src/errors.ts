// A throw can carry anything, not only an Error, and casting it to read `.message` printed
// `undefined` when it was not one.
export const messageOf = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;

  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
};

// Only a command that ran and exited carries a number: one that could not start has a null
// status, and anything else that was thrown has none.
export const hasExitStatus = (error: unknown): error is Error & { status: number } =>
  error instanceof Error && "status" in error && typeof error.status === "number";
