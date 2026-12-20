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
