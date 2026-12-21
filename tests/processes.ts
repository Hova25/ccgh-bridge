// Bun.spawn and Bun.spawnSync hand a child the environment the test process started with, not
// process.env as the preload left it: a GIT_DIR exported by the pre-push hook reached every
// child, and the preload's GIT_CONFIG_GLOBAL reached none. They honour an explicit environment
// only, so every test starts its processes here, and tests/processes.test.ts refuses the rest.

// The preload points this at an empty file, so that no developer's configuration leaks in. It is
// the one git variable a child receives, and always the preload's.
const kept = "GIT_CONFIG_GLOBAL";

const environment = (
  from: Record<string, string | undefined> = process.env,
): Record<string, string> => {
  const explicit: Record<string, string> = {};

  for (const [name, value] of Object.entries(from)) {
    if (value !== undefined && !name.startsWith("GIT_")) explicit[name] = value;
  }

  const configuration = process.env[kept];

  if (configuration !== undefined) explicit[kept] = configuration;

  return explicit;
};

export const spawn = <
  const In extends Bun.SpawnOptions.Writable = "ignore",
  const Out extends Bun.SpawnOptions.Readable = "pipe",
  const Err extends Bun.SpawnOptions.Readable = "inherit",
>(
  command: string[],
  options: Bun.SpawnOptions.SpawnOptions<In, Out, Err> = {},
): Bun.Subprocess<In, Out, Err> =>
  Bun.spawn(command, { ...options, env: environment(options.env) });

export const spawnSync = <
  const In extends Bun.SpawnOptions.Writable = "ignore",
  const Out extends Bun.SpawnOptions.Readable = "pipe",
  const Err extends Bun.SpawnOptions.Readable = "pipe",
>(
  command: string[],
  options: Bun.SpawnOptions.SpawnSyncOptions<In, Out, Err> = {},
): Bun.SyncSubprocess<Out, Err> =>
  Bun.spawnSync(command, { ...options, env: environment(options.env) });
