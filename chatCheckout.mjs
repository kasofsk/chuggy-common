/**
 * The tree a chat supervisor's session reads, made from a mirror the
 * supervisor keeps of each repository rather than cloned whole for each
 * session.
 *
 * A MIRROR IS THE SUPERVISOR'S AND A SESSION ONLY READS IT. Each is a bare
 * repository under `root`, named for its remote's URL, owned by the supervisor
 * and by a group of its own, which may read it and nothing else may; only the
 * supervisor fetches into it, under a credential the plane minted for the
 * attempt the session is, and a session is handed the group of the one mirror
 * its tree borrows from. So a session reads no mirror its project does not
 * bind, and writes none. Git's own shared-repository mode keeps every file a
 * fetch adds readable by that group and by no one else.
 *
 * A SESSION'S TREE IS A SHARED CLONE OF ITS MIRROR, at the remote's own default
 * branch as `./sessionCheckout.mjs`'s is, made by the supervisor and handed to
 * the session's user. Its objects stay in the mirror, read through git's
 * alternates, and its `origin` is the remote rather than the mirror, so a
 * fetch the session makes goes where its own would.
 *
 * WHAT A SESSION IS TOLD IS WHAT `sessionCheckout` TELLS ONE. A site that never
 * gave the session a repository it can reach is a refusal carrying its reason;
 * a mirror or clone that did not finish is no tree, and the session reads the
 * project through the API instead. The resolution and the failure are that
 * module's, reused.
 *
 * Every git call the supervisor makes outside a session's tree runs in the
 * mirrors' directory, so the repository it finds itself in is never the one
 * the supervisor happened to be started in.
 *
 * A MIRROR IS MADE BESIDE ITS PLACE AND RENAMED INTO IT, so a making stopped
 * at any moment leaves a sibling the next opening sweeps, never a mirror git
 * cannot fetch into.
 *
 * A MIRROR IS PRUNED ONLY WHEN NOTHING BORROWS FROM IT. A clone's objects that
 * no ref of its mirror still reaches would go with a prune, so `pruned` is for
 * a supervisor that holds no session's tree at all.
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  chown,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { jobRepositoryDirectory } from "./job.mjs";
import { planeCredentialUnreachedText } from "./planeCredential.mjs";
import { credentialScrub } from "./runEvidence.mjs";
import {
  sessionCheckoutFailed,
  sessionCheckoutGit,
  sessionCheckoutTimeoutMs,
  sessionRemote,
} from "./sessionCheckout.mjs";

const executeFile = promisify(execFile);

/** Where a supervisor keeps its mirrors, unless it is told otherwise. */
export const chatMirrorsDirectory = "/var/lib/chuggy/mirrors";

/** The first group a mirror is given. */
export const chatMirrorGroupFirst = 30_000;

/** How many groups follow it, which is how many repositories a supervisor mirrors. */
export const chatMirrorGroupCount = 1_024;

/** What the mirrors' directory is made with: entered by anyone, listed by its owner alone. */
const chatMirrorsMode = 0o711;

/** What a mirror is made with: its owner's, read by its group, its group kept by what is made in it. */
const chatMirrorMode = 0o2750;

/** What a mirror's name ends in, and nothing else in the mirrors' directory does. */
const chatMirrorSuffix = ".git";

/** What a mirror being made is named with, after its mirror's path. */
const chatMirrorMaking = ".making-";

/** What git makes each file of a mirror with. */
const chatMirrorShared = "0640";

/** The mirror's own name for the remote's default branch, from `ls-remote --symref`. */
const chatMirrorHeadPattern = /^ref: (refs\/heads\/\S+)\tHEAD$/mu;

/**
 * A supervisor's mirrors under `root`, the groups those already there were
 * given read back from them. `owner` is the user each is made for; `own` the
 * seam that hands a path to a user and group, and `run` the one every git
 * call goes through.
 */
export async function chatMirrorsOpened({
  root = chatMirrorsDirectory,
  groupFirst = chatMirrorGroupFirst,
  groupCount = chatMirrorGroupCount,
  owner = 0,
  own = chown,
  run = sessionCheckoutGit,
} = {}) {
  await mkdir(root, { recursive: true, mode: chatMirrorsMode });
  await chmod(root, chatMirrorsMode);
  const groups = new Map();
  for (const name of await readdir(root))
    if (name.includes(chatMirrorMaking))
      await rm(join(root, name), { recursive: true, force: true });
    else if (name.endsWith(chatMirrorSuffix))
      groups.set(join(root, name), (await stat(join(root, name))).gid);
  const queues = new Map();
  const mirrors = { root, groupFirst, groupCount, owner, own, run, groups };
  return {
    /**
     * The mirror of `repository`, brought up to its remote under
     * `environment` once every fetch into it asked before has ended; one
     * `signal` cancels stops waiting for them, and the next waits for both.
     */
    updated: (repository, environment, signal) => {
      const path = join(
        root,
        `${chatMirrorName(repository)}${chatMirrorSuffix}`,
      );
      const group = chatMirrorGroup(mirrors, path);
      const before = queues.get(path) ?? Promise.resolve();
      const queued = chatAbortable(signal, before).then(() =>
        chatMirrorFetched(mirrors, { path, group }, repository, {
          env: environment,
          signal,
        }),
      );
      queues.set(path, Promise.allSettled([before, queued]));
      return queued.then(() => ({ path, group }));
    },
    /**
     * Every mirror with what no ref reaches dropped, for a supervisor holding
     * no session's tree. One left half-made is passed over, since its next
     * fetch makes it again, and one that cannot be pruned is said on `log`
     * and left as it is.
     */
    pruned: async (log) => {
      for (const path of groups.keys()) {
        if (!(await chatMirrorMade(path))) continue;
        try {
          await run(["--git-dir", path, "gc", "--prune=now", "--quiet"], {
            cwd: root,
            timeout: sessionCheckoutTimeoutMs,
          });
        } catch {
          log(`the mirror at ${path} could not be pruned\n`);
        }
      }
    },
  };
}

/** A mirror's name: the remote's URL, hashed, so no URL is a path. */
function chatMirrorName(repository) {
  return createHash("sha256").update(repository).digest("hex");
}

/** The group `path` has, or the lowest one no mirror has yet, refused where none is left. */
function chatMirrorGroup(mirrors, path) {
  const had = mirrors.groups.get(path);
  if (had !== undefined) return had;
  const taken = new Set(mirrors.groups.values());
  for (let offset = 0; offset < mirrors.groupCount; offset += 1) {
    const group = mirrors.groupFirst + offset;
    if (!taken.has(group)) {
      mirrors.groups.set(path, group);
      return group;
    }
  }
  throw new Error("every group a mirror may have is taken");
}

/** The mirror at `path` made where it is not, or was left half-made, and fetched from `repository`. */
async function chatMirrorFetched(mirrors, { path, group }, repository, call) {
  const { run, root } = mirrors;
  const options = { ...call, cwd: root, timeout: sessionCheckoutTimeoutMs };
  if (!(await chatMirrorMade(path)))
    await chatMirrorFetchedMaking(mirrors, { path, group }, options);
  const { stdout } = await run(
    ["ls-remote", "--symref", repository, "HEAD"],
    options,
  );
  await run(
    [
      "--git-dir",
      path,
      "fetch",
      "--prune",
      "--no-tags",
      repository,
      "+refs/heads/*:refs/heads/*",
      "+refs/tags/*:refs/tags/*",
    ],
    options,
  );
  const head = chatMirrorHeadPattern.exec(stdout)?.[1];
  if (head !== undefined)
    await run(["--git-dir", path, "symbolic-ref", "HEAD", head], options);
}

/** The mirror at `path` made in a sibling, owned there, and renamed over whatever was at `path`. */
async function chatMirrorFetchedMaking(mirrors, { path, group }, options) {
  const { run, owner, own } = mirrors;
  const making = await mkdtemp(`${path}${chatMirrorMaking}`);
  try {
    await own(making, owner, group);
    await chmod(making, chatMirrorMode);
    await run(
      ["init", "--bare", `--shared=${chatMirrorShared}`, making],
      options,
    );
    await run(["--git-dir", making, "config", "gc.auto", "0"], options);
    await rm(path, { recursive: true, force: true });
    await rename(making, path);
  } finally {
    await rm(making, { recursive: true, force: true });
  }
}

/** Whether a whole bare repository is at `path`: what `git init --bare` makes of one. */
async function chatMirrorMade(path) {
  try {
    const [head, config, objects, refs] = await Promise.all(
      ["HEAD", "config", "objects", "refs"].map((name) =>
        stat(join(path, name)),
      ),
    );
    return (
      head.isFile() &&
      config.isFile() &&
      objects.isDirectory() &&
      refs.isDirectory()
    );
  } catch {
    return false;
  }
}

/**
 * What `pending` settles with, or the reason `signal` gives once it is
 * aborted, whichever is first; `pending` itself is left to settle unread.
 */
export function chatAbortable(signal, pending) {
  if (signal === undefined) return pending;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const aborted = () => reject(signal.reason);
    signal.addEventListener("abort", aborted, { once: true });
    pending.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", aborted);
    });
  });
}

/**
 * The tree one session reads, made under `workspace` for `user`, a user and
 * group — or nothing, or the refusal, as `sessionCheckout` answers — and the
 * group of the mirror it borrows from, which the session is to be given.
 *
 * `mint` is the plane's answer for the session's repository; `repositories`,
 * `credentialFiles` and `environment` what the site's map resolves it with.
 * `handOver` gives a tree to a user and its group; `signal` cancels, and a
 * checkout it cancels while the plane is asked raises its reason.
 *
 * A KEPT WORKSPACE KEEPS ITS TREE. Where `kept` says `workspace` outlives the
 * session, the tree is cloned once, borrowing nothing from the mirror, and a
 * later session is given the one it finds there as it was left, its
 * remote-tracking branches brought up to the mirror by `userRun`, which
 * runs git as the session's user with the mirror's group, never as the
 * supervisor, since everything in that tree is a session's. A kept tree is never removed here,
 * one git cannot read included: the session is then told of none.
 */
export async function chatCheckout(task, bearer, workspace, services) {
  const { mint, mirrors, signal, log, user, kept = false } = services;
  const { run = sessionCheckoutGit, handOver = chatCheckoutHandedOver } =
    services;
  if (task.repository === undefined) return { checkout: undefined };
  const reference = task.repository.reference;
  const minted = await chatAbortable(signal, mint(reference));
  const scrub = credentialScrub([bearer, minted?.password ?? ""]);
  const remote =
    minted?.unreached === undefined
      ? sessionRemote(
          task,
          services.repositories,
          services.credentialFiles,
          reference,
          minted,
          services.environment,
        )
      : { refused: planeCredentialUnreachedText(minted.unreached) };
  if (remote.refused !== undefined)
    return { checkout: { refused: scrub(remote.refused) } };
  const { repository, environment } = remote;
  const directory = jobRepositoryDirectory(workspace);
  const options = { signal, timeout: sessionCheckoutTimeoutMs };
  if (kept && (await chatCheckoutFound(directory)))
    return chatCheckoutKept(services, {
      reference,
      repository,
      environment,
      directory,
      scrub,
    });
  try {
    const mirror = await mirrors.updated(repository, environment, signal);
    await run(
      [
        "clone",
        "--shared",
        ...(kept ? ["--dissociate"] : []),
        "--quiet",
        mirror.path,
        directory,
      ],
      { ...options, cwd: dirname(mirror.path) },
    );
    await run(["remote", "set-url", "origin", repository], {
      ...options,
      cwd: directory,
    });
    const { stdout } = await run(["rev-parse", "HEAD"], {
      ...options,
      cwd: directory,
    });
    await handOver(directory, user);
    const commit = stdout.trim();
    log(`session checkout ${reference} at ${commit}\n`);
    return {
      checkout: { directory, commit },
      ...(kept ? {} : { group: mirror.group }),
    };
  } catch (failure) {
    await sessionCheckoutFailed(reference, failure, directory, { log, scrub });
    return { checkout: undefined };
  }
}

/** Whether anything, a link included, is at `path`. */
async function chatCheckoutFound(path) {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * The tree a kept workspace already holds, as a session of its thread left
 * it, with its remote-tracking branches fetched from the mirror as the
 * session's user; nothing where git as that user could not read it, and the
 * tree left where it is.
 */
async function chatCheckoutKept(services, kept) {
  const { mirrors, signal, log, userRun } = services;
  const { reference, repository, environment, directory, scrub } = kept;
  try {
    const mirror = await mirrors.updated(repository, environment, signal);
    const options = {
      signal,
      timeout: sessionCheckoutTimeoutMs,
      cwd: directory,
      group: mirror.group,
    };
    await userRun(
      [
        "-c",
        `safe.directory=${mirror.path}`,
        "fetch",
        "--quiet",
        "--prune",
        "--no-tags",
        mirror.path,
        "+refs/heads/*:refs/remotes/origin/*",
      ],
      options,
    );
    const { stdout } = await userRun(["rev-parse", "HEAD"], options);
    const commit = stdout.trim();
    log(`session checkout ${reference} kept at ${commit}\n`);
    return { checkout: { directory, commit } };
  } catch (failure) {
    log(
      scrub(
        `session checkout ${reference} kept at ${directory} could not be read: ${failure instanceof Error ? failure.message : String(failure)}\n`,
      ),
    );
    return { checkout: undefined };
  }
}

/** A tree given whole to `user`'s user and group, each link itself rather than what it names. */
export async function chatCheckoutHandedOver(directory, user) {
  await executeFile("chown", [
    "-R",
    "-h",
    `${String(user.uid)}:${String(user.gid)}`,
    directory,
  ]);
}
