import { generateKeyPairSync, randomBytes } from "node:crypto";

const token = (length: number): string =>
  randomBytes(length * 2)
    .toString("base64")
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, length);

const publicKeyEncoding = { type: "spki", format: "pem" } as const;

// Made anew by each run: a value written here would be refused by the very check it tests.
export const madeUpSecrets = (): Record<string, string> => ({
  "an npm token": `npm_${token(36)}`,
  "an RSA private key": generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  }).privateKey,
  "an EC private key": generateKeyPairSync("ec", {
    namedCurve: "P-256",
    publicKeyEncoding,
    privateKeyEncoding: { type: "sec1", format: "pem" },
  }).privateKey,
  "an Ed25519 private key": generateKeyPairSync("ed25519", {
    publicKeyEncoding,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  }).privateKey,
});

// The longest line of a value, which is what must never be printed: the others are a header.
export const heartOf = (secret: string): string =>
  secret
    .split("\n")
    .filter((line) => !line.startsWith("-----"))
    .reduce((longest, line) => (line.length > longest.length ? line : longest), "");
