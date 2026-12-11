/**
 * A git a suite holds running past a stop: a `git` first on `options`'
 * `PATH`, ignoring the kill a stop sends, so the runner's process exits only
 * once the suite lets it. `started` settles once it runs, `released` lets it
 * end, and `ended` is the file it writes as it does. `before`, where given, is
 * a shell command it runs first.
 */

import { execFile } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { promisify } from "node:util";

const run = promisify(execFile);

export async function heldGitMade(directory, before = ":") {
  const bin = join(directory, "held-bin");
  const startedPipe = join(directory, "held-started");
  const releasedPipe = join(directory, "held-released");
  const ended = join(directory, "held-ended");
  await mkdir(bin);
  await run("mkfifo", [startedPipe, releasedPipe]);
  await writeFile(
    join(bin, "git"),
    [
      "#!/bin/sh",
      'trap "" TERM',
      before,
      `echo > "${startedPipe}"`,
      `read line < "${releasedPipe}"`,
      `: > "${ended}"`,
      "",
    ].join("\n"),
  );
  await chmod(join(bin, "git"), 0o755);
  return {
    options: {
      env: { ...process.env, PATH: `${bin}:${process.env["PATH"] ?? ""}` },
    },
    started: () => readFile(startedPipe),
    released: () => writeFile(releasedPipe, "\n"),
    ended,
  };
}
