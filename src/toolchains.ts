// What a check may need beyond what `ccgh init` installs, one entry per language. `files` are names,
// looked for in every directory git tracks. `fixedBy` are files that already fix the version, at the
// root only: `check` runs there, and rustup looks for them from the current directory upwards.
//
// Adding a language, or a file that fixes one, is changing this table; what reads it does not change.
export type Toolchain = { name: string; files: string[]; fixedBy: string[] };

export const toolchains: Toolchain[] = [
  { name: "Python", files: ["pyproject.toml", "requirements*.txt"], fixedBy: [] },
  {
    name: "a JDK",
    files: ["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"],
    fixedBy: [],
  },
  // Read on 2026-12-28 in the rustup book: overrides, and RUSTUP_AUTO_INSTALL.
  { name: "Rust", files: ["Cargo.toml"], fixedBy: ["rust-toolchain.toml", "rust-toolchain"] },
];
