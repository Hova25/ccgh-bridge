import { isPullNumber, type Observation, observe, verdictOf } from "../checks";
import { type Run, shellRun } from "../default-branch";
import { messageOf } from "../errors";
import { ghFinding } from "./doctor";

export type Clock = { now: () => number; sleep: (milliseconds: number) => Promise<void> };

const usage = "usage: ccgh checks <number> [--timeout <minutes>]\n";
const minute = 60_000;

export const parseArguments = (argv: string[]): { number: string; minutes: number } | null => {
  const [number = "", flag, value = "", ...extra] = argv;

  if (!isPullNumber(number)) return null;
  if (flag === undefined) return { number, minutes: 20 };
  if (flag !== "--timeout" || extra.length > 0 || !/^[0-9]+$/.test(value)) return null;

  const minutes = Number(value);

  return minutes >= 1 && minutes <= 120 ? { number, minutes } : null;
};

const exitCodes = { failed: 1, closed: 3, "bridge-head": 3 } as const;

export const waitForChecks = async ({
  look,
  clock,
  timeout,
  interval,
  out,
  err,
}: {
  look: () => Observation;
  clock: Clock;
  timeout: number;
  interval: number;
  out: (text: string) => void;
  err: (text: string) => void;
}): Promise<number> => {
  const deadline = clock.now() + timeout;
  let shown = "";
  let errors = 0;
  let passedOn: string | null = null;

  for (;;) {
    let seen: Observation | null = null;

    try {
      seen = look();
      errors = 0;
    } catch (error) {
      errors += 1;
      // A request can fail once on the network or a rate limit; three in a row is not a blip.
      if (errors === 3) {
        err(`ccgh checks: ${messageOf(error)}\n`);
        return 3;
      }
    }

    if (seen) {
      const verdict = verdictOf(seen);
      const text = verdict.lines.join("\n");

      if (text !== shown) out(`${text}\n`);
      shown = text;

      if (verdict.outcome === "passed") {
        // GitHub lists the runs of one event one at a time, so a first pass can come before a
        // run it has not listed yet; a second look, an interval later, must agree.
        if (passedOn === seen.pull.sha) {
          // The merge names this sha, so that a commit pushed after the verdict is not merged
          // unchecked.
          out(`head ${seen.pull.sha}\n`);
          return 0;
        }
        passedOn = seen.pull.sha;
      } else {
        passedOn = null;
        if (verdict.outcome !== "pending") return exitCodes[verdict.outcome];
      }
    }

    const left = deadline - clock.now();

    if (left <= 0 && passedOn === null) {
      err(`ccgh checks: the ${Math.round(timeout / minute)}-minute time limit was reached\n`);
      return 2;
    }

    await clock.sleep(passedOn === null ? Math.min(interval, left) : interval);
  }
};

export const checksCommand = async ({
  argv,
  cwd,
  run,
  clock,
  out,
  err,
}: {
  argv: string[];
  cwd: string;
  run: Run;
  clock: Clock;
  out: (text: string) => void;
  err: (text: string) => void;
}): Promise<number> => {
  const parsed = parseArguments(argv);

  if (!parsed) {
    err(usage);
    return 3;
  }

  const gh = ghFinding({ run, cwd });

  if (gh.verdict !== "ok") {
    err(`ccgh checks: ${gh.text}\n`);
    return 3;
  }

  return waitForChecks({
    look: () => observe({ run, cwd, number: parsed.number }),
    clock,
    timeout: parsed.minutes * minute,
    interval: 15_000,
    out,
    err,
  });
};

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

export const run = ({ argv, cwd }: { argv: string[]; cwd: string }): Promise<number> =>
  checksCommand({
    argv,
    cwd,
    run: shellRun,
    clock: realClock,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
