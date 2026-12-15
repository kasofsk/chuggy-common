import assert from "node:assert/strict";
import { Buffer, constants } from "node:buffer";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { TextDecoder } from "node:util";

import {
  mintedCredentialDirectory,
  sessionTaskVariable,
  workerCredentialFilesVariable,
  workerRepositoriesVariable,
  workerTaskVariable,
  workerWorkspaceVariable,
} from "@chuggy/worker-contract/workerEnvironment";
import { resultReportCharsMax } from "@chuggy/worker-contract/workerDocuments";
import {
  workerContractCredentialBundles,
  workerContractHeader,
  workerContractRelease,
  workerContractRunCredentialAbsent,
} from "@chuggy/worker-contract/workerContract";
import {
  heldCredentialFilePlaceholder,
  runConfigurationBytesMax,
  workerPlaneBytesMediaType,
  workerPlaneUploadBytesMax,
  workerRunContextSchema,
} from "@chuggy/worker-contract/workerPlane";
import { workTaskAnswerSchema } from "@chuggy/worker-contract/workerTask";

import {
  author,
  git,
  handedAsTheImage,
  headOf,
  inCheckout,
  recordingGit,
  remoteRefs,
  setupPassedVariable,
} from "./checkout.fixture.mjs";
import {
  workerAgentEnvironment,
  workerChangeBaseVariable,
  workerCheckCommands,
  workerCommitRefVariable,
  workerCommitVariable,
  workerEnvironmentWithout,
  workerImageVariable,
  workerJobVariables,
  workerSetupEnvironmentVariable,
  workerShellEnvironment,
  workerSummaryCharsMax,
} from "./checks.mjs";
import {
  claudeAgent,
  claudeEnvironment,
  prepareClaudeShell,
} from "./claude.mjs";
import {
  chatChannelLine,
  chatChannelVariable,
  chatCheckoutCarried,
  chatCheckoutVariable,
  chatMintedVariable,
} from "./chatChannel.mjs";
import {
  claudeControlChannel,
  claudeControlRefusal,
  claudeControlWaitMs,
} from "./claudeControl.mjs";
import {
  agentCredentialNameVariable,
  agentCredentialsScrubbedVariable,
} from "./agentCredentialSet.mjs";
import { claudeCredentialVariable } from "./claudeCredential.mjs";
import { codexAgent } from "./codex.mjs";
import {
  fiveHourResetsAtSecs,
  creditsDepletedSnapshot,
  creditsDepletedTypes,
  limitSnapshot,
  ordinarySnapshot,
  rolloutFolder,
  rolloutLine,
  rolloutName,
  rolloutObservedAtSecs,
  tokenCount,
  usageLimitComplete,
  usageLimitFrames,
  usageLimitSentence,
  weeklyResetsAtSecs,
  windowlessSnapshot,
} from "./codexRollout.fixture.mjs";
import {
  decidingFor,
  strayEnvironment,
  strayLeftFor,
} from "./claudeCredential.fixture.mjs";
import { pausedClock } from "./clock.fixture.mjs";
import { contextWindow } from "./contextReading.mjs";
import { contextUsage } from "./contextUsage.fixture.mjs";
import {
  creditsRefused,
  creditsResult,
  limitFrames,
  limitRefused,
  limitRejected,
  limitResetsAtSecs,
  limitResult,
  limitSentence,
  limitSession,
  revokedSentence,
} from "./rateLimit.fixture.mjs";
import { runHoldMarginMs, runHoldReserveMs, runHoldsMax } from "./runHold.mjs";
import {
  cloneRepository,
  commandStopped,
  workFailureSaidCharsMax,
  envelopeLaunch,
  envelopeTask,
  prepareWorker,
  publishWorkerResult,
  reportWorkerFailure,
  runWorkerTask,
  workerAttempt,
  workerCredential,
  workerHeldCredentials,
  workerMintedWritable,
  workerMode,
  workerRun,
  workerWorkspace,
} from "./entrypoint.mjs";
import {
  envelope,
  fetchedAnswer,
  poolHeldSessionAnswer,
  pushed,
} from "./envelope.fixture.mjs";
import {
  forgeGitIsolated,
  forgeServed,
  forgeServices,
} from "./gitForge.fixture.mjs";
import { heldCredentialRefreshDelayMs } from "./heldCredentialRefresh.mjs";
import { keepWorkerLease } from "./lease.mjs";
import { overPlane, planeFetch, planes } from "./plane.fixture.mjs";
import { agentResultSchema } from "./result.mjs";
import { jobRepositoryDirectory } from "./job.mjs";
import { workerCredentialPath } from "./planeCredential.mjs";
import { gitRemotePauseMs, gitRemoteTriesMax } from "./gitRemote.mjs";
import {
  targetMergeChangeNudge,
  targetMergeConflictNudge,
  targetMergeMovedNudge,
  targetMergeNudgesMax,
  TargetMergeUnresolved,
} from "./targetMerge.mjs";
import {
  credentialUnmappedText,
  credentialUnreachedCases,
  credentialUnreadMap,
} from "./credentialUnreached.fixture.mjs";
import {
  RunStepFailure,
  credentialScrub,
  runCloneFailed,
  runCommitFailed,
  runEvidenceRecorder,
  runPushFailed,
  runSetupFailed,
} from "./runEvidence.mjs";
import { facts } from "./sessionHarness.fixture.mjs";
import {
  commitAndPushSource,
  ticketBranch,
  ticketCheckpoint,
} from "./source.mjs";
import { workerPlaneAwayMillisecondsMax, workerRequest } from "./transport.mjs";

/** A HOME of the suite's own, so a run's Claude Code user settings are never this machine's. */
const suiteHome = mkdtempSync(join(tmpdir(), "chuggy-entrypoint-home-"));
process.env.HOME = suiteHome;
delete process.env.CLAUDE_CONFIG_DIR;
test.after(() => rmSync(suiteHome, { recursive: true, force: true }));

const task = {
  workerPlane: { url: "http://worker-plane.test:3001" },
  briefing: { text: "the briefing" },
};
const secret = "sk-ant-oat01-0123456789abcdefghijklmnop";
const minted = {
  username: "x-access-token",
  password: "ghs_0123456789abcdefghijklmnopqrstuvwxyz",
};

/** The repository this attempt was placed against, as the launcher configured it. */
const repositories = {
  "repository-1": {
    url: "https://github.com/kasofsk/chuggy.git",
    credential: "forge",
    credentialUsername: "x-access-token",
  },
};
const credentialFiles = { forge: "/var/run/chuggy/credentials/forge" };

/** A credential the plane holds for the attempt's project, as the held credentials route serves it. */
const trackRecord = {
  credential: "track-record",
  variable: "TRACK_RECORD_TOKEN_FILE",
  secret: "track-record-0123456789abcdefghij",
};

/** The release just before the plane serves bundles, whose answers serve single secrets. */
const releaseBeforeBundles = `${String(workerContractCredentialBundles.major)}.${String(workerContractCredentialBundles.minor - 1)}.0`;

/** The release just before the plane takes a run ended for a credential not delivered. */
const releaseBeforeCredentialAbsent = `${String(workerContractRunCredentialAbsent.major)}.${String(workerContractRunCredentialAbsent.minor - 1)}.0`;

/** The held credentials route serving `trackRecord`, as a plane before bundles serves it. */
const trackRecordHeld = {
  status: 200,
  body: { credentials: [trackRecord] },
  release: releaseBeforeBundles,
};

/** A value the pod holds for `trackRecord`'s variable, as a runner's `environment` sets one. */
const trackRecordRunners = "/the-runners/track-record";

/** The kind a minted credential is held as, and a refused push names it by. */
const mintedKind = "the git credential the plane minted";

/**
 * One attempt asking the plane for its credential, with what the plane answers
 * and what the pod is authorized to mount if it does not; `named` is the
 * repository each ask named, nothing where it named none.
 */
function askedFor(answer, credentials = ["forge"]) {
  const kept = [];
  const written = [];
  const paths = [];
  const named = [];
  return {
    kept,
    written,
    paths,
    named,
    asked: {
      task: { ...task, authority: { credentials } },
      bearer: "capability",
      repositories,
      credentialFiles,
      repositoryId: "repository-1",
      keepSecret: (secret) => kept.push(secret),
      request: async (_task, _bearer, path, init) => {
        paths.push(path);
        named.push(
          init?.body === undefined
            ? undefined
            : JSON.parse(init.body).repository,
        );
        return typeof answer === "function" ? answer() : answer;
      },
      write: async (file, content) => written.push({ file, content }),
    },
  };
}

function published(calls, request, scrub, run) {
  return publishWorkerResult(
    {
      task: { ...task, taskKind: "Evaluation" },
      bearer: "bearer",
      evidence: evidenceFor(request),
      scrub,
      stopLease: async () => calls.push({ path: "lease/stopped" }),
      request,
    },
    {},
    run ?? {
      output: {
        type: "result",
        structured_output: { summary: `saw ${secret}` },
      },
      result: { verdict: "Pass", summary: `the run saw ${secret}` },
      diagnosticPath: ".chuggy/agent-result.json",
    },
  );
}

function planeCalls() {
  const calls = [];
  return {
    calls,
    request: async (_task, _bearer, path, init) => {
      calls.push({ path, init });
      return { ok: true, status: 204 };
    },
  };
}

function evidenceFor(request) {
  return runEvidenceRecorder(task, "bearer", (text) => text, {
    request,
    setInterval: () => ({ unref: () => undefined }),
    clearInterval: () => undefined,
    warn: () => undefined,
  });
}

test("exactly one task document is what a pod may be launched with", () => {
  assert.equal(workerMode({ [workerTaskVariable]: "{}" }), "Work");
  assert.equal(workerMode({ [sessionTaskVariable]: "{}" }), "Session");
  assert.throws(
    () =>
      workerMode({ [workerTaskVariable]: "{}", [sessionTaskVariable]: "{}" }),
    /never both/u,
  );
  assert.throws(() => workerMode({}), /needs one of/u);
  assert.throws(
    () => workerMode({ [workerTaskVariable]: "", [sessionTaskVariable]: "" }),
    /needs one of/u,
  );
  assert.equal(workerMode({ [chatChannelVariable]: "3" }), "Chat");
  for (const beside of [workerTaskVariable, sessionTaskVariable])
    assert.throws(
      () => workerMode({ [chatChannelVariable]: "3", [beside]: "{}" }),
      /alone/u,
    );
});

/** The directory this suite and the core it holds to are in. */
const here = dirname(fileURLToPath(import.meta.url));

/**
 * One pod launched as the image launches it, which is the only way into the
 * environment `main` reads: it is not exported, and nothing imports it.
 * `minted`, where given, is the directory it finds in place of the contract's
 * minted credential directory, which no machine a suite runs on mounts; and
 * `core` the directory its modules are run from.
 */
function launched(environment, minted, core = here) {
  const redirected =
    minted === undefined
      ? []
      : [
          "--import",
          pathToFileURL(join(here, "mintedDirectory.fixture.mjs")).href,
        ];
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [...redirected, join(core, "entrypoint.mjs")],
      {
        env: {
          PATH: process.env["PATH"] ?? "",
          ...(minted === undefined
            ? {}
            : { CHUG_SUITE_MINTED_DIRECTORY: minted }),
          ...environment,
        },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (code) => {
      resolve({ code, stderr });
    });
  });
}

/**
 * A work task the scheduler placed with commands rather than an agent, whose
 * authority names no credential because no agent asks for one.
 */
function commandedWorkTask(authority = {}) {
  return JSON.stringify({
    taskKind: "Work",
    worker: { mode: { type: "Commands", commands: ["true"] } },
    authority: {
      network: true,
      filesystem: "WriteWorkspace",
      credentials: [],
      ...authority,
    },
  });
}

/** The refusal a pod launched without its credential map ends with. */
const credentialFilesMissing = new RegExp(
  `^${workerCredentialFilesVariable} is required$`,
  "mu",
);

test("a pod placed with an empty repository map is given an empty one", async () => {
  const ran = await launched({
    [workerTaskVariable]: commandedWorkTask(),
    [workerRepositoriesVariable]: "",
  });

  assert.equal(ran.code, 1);
  assert.match(
    ran.stderr,
    credentialFilesMissing,
    "the map stood empty and the launch went on to the next variable",
  );
});

/** Catches the pod reading its repository map under a name its launcher does not write. */
test("a pod placed with a repository map that is not one is refused", async () => {
  const ran = await launched({
    [workerTaskVariable]: commandedWorkTask(),
    [workerRepositoriesVariable]: "[]",
  });

  assert.equal(ran.code, 1);
  assert.match(ran.stderr, /worker repositories must be an object/u);
});

/**
 * Admission reads the carrier, not the kind: a commanded work task mounts no
 * agent credential, so demanding one — as a pod that built an agent for every
 * Work task would — stops the launch before the variable below is ever read.
 */
test("a commanded work task is admitted with no agent credential mounted", async () => {
  const ran = await launched({ [workerTaskVariable]: commandedWorkTask() });

  assert.match(
    ran.stderr,
    credentialFilesMissing,
    "a commanded work task asked for something an agent's credential answers",
  );
});

/**
 * Catches the core writing a file of its own outside the temporary directory
 * the image names, which is the only one its check found it can write.
 */
test("an agent's task keeps its result schema in the image's temporary directory", async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), "chuggy-temporary-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const ran = await launched({
    TMPDIR: temporary,
    [workerTaskVariable]: JSON.stringify({
      taskKind: "Work",
      worker: { mode: { type: "SingleAgent", agent: "Claude" } },
      authority: {
        network: true,
        filesystem: "WriteWorkspace",
        credentials: [claudeAgent.credential],
      },
    }),
  });

  assert.match(ran.stderr, credentialFilesMissing);
  assert.deepEqual(
    JSON.parse(
      await readFile(
        join(temporary, "chuggy-agent-result-schema.json"),
        "utf8",
      ),
    ),
    agentResultSchema,
  );
});

/** Both halves of what a commanded work task must be granted before it runs. */
test("a commanded work task without network or workspace write is refused", async () => {
  const launches = [
    await launched({
      [workerTaskVariable]: commandedWorkTask({ network: false }),
    }),
    await launched({
      [workerTaskVariable]: commandedWorkTask({ filesystem: "ReadOnly" }),
    }),
  ];

  for (const ran of launches) {
    assert.equal(ran.code, 1);
    assert.match(ran.stderr, /requires network and workspace write authority/u);
  }
});

/**
 * A worker plane a launched pod reaches over HTTP, answering through the
 * contract's own tables: `answer(route)` is what each route answers, `asked`
 * is every route in order with the bearer it was asked under, and `requests`
 * is each one as the plane read it, its body included. `wire` is the job
 * plane's unless a case names another. The held credentials route answers
 * `held`, which holds none unless a case names what it holds.
 */
async function servedPlane(answer, wire = planes.job, held = nothingHeld) {
  const plane = planeFetch(wire, (route, ...asked) =>
    route === "heldCredentials" ? held : answer(route, ...asked),
  );
  const asked = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    let answered;
    try {
      answered = await plane.fetch(
        new URL(request.url ?? "/", "http://worker-plane.test"),
        {
          method: request.method,
          headers: request.headers,
          ...(body.length === 0
            ? {}
            : {
                body:
                  request.headers["content-type"] === workerPlaneBytesMediaType
                    ? body
                    : body.toString("utf8"),
              }),
        },
      );
      asked.push({
        route: plane.asked.at(-1)?.route,
        authorization: request.headers.authorization,
      });
    } catch {
      answered = new globalThis.Response(null, { status: 400 });
    }
    response.writeHead(answered.status, Object.fromEntries(answered.headers));
    response.end(Buffer.from(await answered.arrayBuffer()));
  });
  await new Promise((listening) => {
    server.listen(0, "127.0.0.1", () => listening(undefined));
  });
  return {
    url: `http://127.0.0.1:${String(server.address().port)}`,
    asked,
    requests: plane.asked,
    close: () => new Promise((closed) => server.close(() => closed(undefined))),
  };
}

/** What the held credentials route answers where the plane holds none of those asked. */
const nothingHeld = { status: 200, body: { credentials: [] } };

/** A work task whose worker runs `commands`. */
function commandedTask(commands) {
  return {
    status: 200,
    body: workTaskAnswerSchema.parse({
      ...fetchedAnswer,
      worker: { mode: { type: "Commands", commands }, setup: [], files: [] },
    }),
  };
}

/** The input bundle one attempt is placed with: a repository and the commit it starts from. */
function inputAnswer(repository, base) {
  return {
    status: 200,
    body: {
      bundle: "bundle-1",
      digest: "0".repeat(64),
      references: [
        { ordinal: 1, kind: "Repository", reference: repository },
        { ordinal: 2, kind: "TargetCommit", reference: base },
      ],
    },
  };
}

/** A plane serving an envelope's pod one commanded work task, and minting nothing for its repository. */
function commandedPlane() {
  return servedPlane((route) => {
    switch (route) {
      case "task":
        return commandedTask(["true"]);
      case "input":
        return inputAnswer("repository-1", "0".repeat(40));
      case "credential":
        return { status: 404 };
      default:
        return { status: 204 };
    }
  });
}

/**
 * A pod launched as a pool launches it: an envelope, carrying a field a later
 * release might add, and no credential map. Catches an envelope read as a
 * document, a pod that fetched its task anywhere but the envelope's plane or
 * under anything but its bearer, and an attempt that did not run on from
 * there as a pushed one does, to the credential its repository needs and the
 * crashed run's report, as its clone step's, when there is none.
 */
test("a pod launched with an envelope fetches its task and runs it under the envelope's bearer", async () => {
  const plane = await commandedPlane();
  const minted = await mkdtemp(join(tmpdir(), "chuggy-minted-"));
  try {
    const ran = await launched(
      {
        [workerTaskVariable]: JSON.stringify({
          ...envelope,
          callbackUrl: plane.url,
          namedByALaterRelease: true,
        }),
      },
      minted,
    );

    assert.equal(ran.code, 1);
    assert.match(
      ran.stderr,
      /^no repository configuration for repository-1$/mu,
    );
    assert.deepEqual(
      plane.asked,
      [
        "task",
        "heldCredentials",
        "input",
        "credential",
        "runTotals",
        "artifact",
        "runEnded",
      ].map((route) => ({ route, authorization: `Bearer ${envelope.bearer}` })),
    );
    assert.deepEqual(plane.requests.at(-1)?.body, {
      evidence: runCloneFailed,
    });
  } finally {
    await plane.close();
    await rm(minted, { recursive: true, force: true });
  }
});

/** The routes a pool-held session's pod reaches: the task route its envelope's bearer asks first, and then the session plane's. */
const poolHeldSessionWire = {
  ...planes.session,
  routes: { task: planes.job.routes.task, ...planes.session.routes },
  answers: { task: planes.job.answers.task, ...planes.session.answers },
};

/**
 * A pool-held session `launch` started against a plane answering its task and
 * facts, in a directory of its own: one that asked that plane for both under
 * the envelope's bearer and stopped at the credential file it names, which is
 * missing, before any runtime opened. The task answered is `answer`.
 */
async function poolHeldSessionLaunched(
  prefix,
  launch,
  answer = poolHeldSessionAnswer,
) {
  const plane = await servedPlane(
    (route) =>
      route === "task"
        ? { status: 200, body: answer }
        : { status: 200, body: facts },
    poolHeldSessionWire,
  );
  const root = await mkdtemp(join(tmpdir(), prefix));
  try {
    const { ran, providerCredentialFile } = await launch(plane.url, root);

    assert.equal(ran.code, 1);
    assert.ok(ran.stderr.includes(providerCredentialFile), ran.stderr);
    assert.ok(!ran.stderr.includes(envelope.bearer));
    assert.deepEqual(
      plane.asked,
      ["task", "facts"].map((route) => ({
        route,
        authorization: `Bearer ${envelope.bearer}`,
      })),
    );
  } finally {
    await plane.close();
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * Catches an envelope's pod that refuses a pool-held session's task, runs it
 * as work, or runs it anywhere but on the envelope's plane under its bearer
 * with the credential the pool mounted. The credential is missing, so the
 * session stops at its token, before any runtime is opened.
 */
test("a pod launched with an envelope whose task is a pool-held session runs that session", async () => {
  await poolHeldSessionLaunched("chuggy-pool-session-", async (url, root) => {
    const providerCredentialFile = join(root, "claude-code");
    const ran = await launched({
      [workerTaskVariable]: JSON.stringify({
        ...envelope,
        callbackUrl: url,
        workspace: root,
        providerCredentialFile,
      }),
    });
    return { ran, providerCredentialFile };
  });
});

/**
 * One core launched as a chat supervisor launches a session: `written` on the
 * channel its environment names, which then ends.
 */
function launchedChat(environment, written) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(here, "entrypoint.mjs")], {
      env: {
        PATH: process.env["PATH"] ?? "",
        [chatChannelVariable]: "3",
        ...environment,
      },
      stdio: ["ignore", "ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.stdio[3].on("error", () => undefined);
    child.stdio[3].end(written);
    child.on("close", (code) => {
      resolve({ code, stderr });
    });
  });
}

/**
 * Catches a supervisor's session that reads its envelope anywhere but its
 * channel, or runs it anywhere but in the workspace, minted directory and
 * credential it was given. The credential is missing, so the session stops at
 * its token, before any runtime is opened.
 */
test("a chat supervisor's session reads its envelope off its channel and runs it as a pool's", async () => {
  await poolHeldSessionLaunched("chuggy-chat-session-", async (url, root) => {
    const providerCredentialFile = join(root, "minted", "claude-code");
    const session = Object.fromEntries(
      Object.entries(envelope).filter(([name]) => name !== "workspace"),
    );
    const ran = await launchedChat(
      {
        [workerWorkspaceVariable]: root,
        [chatMintedVariable]: join(root, "minted"),
        [chatCheckoutVariable]: chatCheckoutCarried(undefined),
      },
      chatChannelLine({ ...session, callbackUrl: url, providerCredentialFile }),
    );
    return { ran, providerCredentialFile };
  });
});

/**
 * Catches a pod that refuses a session's task for naming no idle bound, where
 * the plane leaves `idleMs` out for a session with no idle limit: refused, it
 * would never ask for the session's facts.
 */
test("a pool-held session whose task names no idle bound runs that session", async () => {
  const bounds = Object.fromEntries(
    Object.entries(poolHeldSessionAnswer.bounds).filter(
      ([name]) => name !== "idleMs",
    ),
  );
  await poolHeldSessionLaunched(
    "chuggy-pool-session-idle-",
    async (url, root) => {
      const providerCredentialFile = join(root, "claude-code");
      const ran = await launched({
        [workerTaskVariable]: JSON.stringify({
          ...envelope,
          callbackUrl: url,
          workspace: root,
          providerCredentialFile,
        }),
      });
      return { ran, providerCredentialFile };
    },
    { ...poolHeldSessionAnswer, bounds },
  );
});

test("a chat supervisor's session whose channel carries no envelope asks nothing of any plane", async () => {
  const ran = await launchedChat(
    {
      [workerWorkspaceVariable]: "/sessions/session-1",
      [chatMintedVariable]: "/minted/session-1",
      [chatCheckoutVariable]: chatCheckoutCarried(undefined),
    },
    "",
  );

  assert.equal(ran.code, 1);
  assert.match(ran.stderr, /^the supervisor wrote no envelope$/mu);
});

/**
 * A launcher that forgot the minted credential directory is told so, and the
 * attempt ends as a crashed run's does before any of its work: no input read,
 * no credential asked for. Catches a check made after the work began, or one
 * whose refusal leaves the attempt to its lease.
 */
test("a pod launched without its minted credential directory ends the attempt before any work", async () => {
  const plane = await commandedPlane();
  const root = await mkdtemp(join(tmpdir(), "chuggy-minted-"));
  const missing = join(root, "missing");
  try {
    const ran = await launched(
      {
        [workerTaskVariable]: JSON.stringify({
          ...envelope,
          callbackUrl: plane.url,
        }),
      },
      missing,
    );

    assert.equal(ran.code, 1);
    assert.ok(
      ran.stderr
        .split("\n")
        .includes(
          `the minted credential directory ${missing} does not exist; a pod is launched with it mounted writable`,
        ),
      ran.stderr,
    );
    assert.deepEqual(
      plane.asked.map(({ route }) => route),
      ["task", "runTotals", "artifact", "runEnded"],
    );
  } finally {
    await plane.close();
    await rm(root, { recursive: true, force: true });
  }
});

/**
 * A job its runner started on its host mints into its own directory, so one
 * there runs on as a pod with the contract's directory mounted does, and one
 * missing is named where the core looked. Catches a host job checked at the
 * contract's path, which no host has.
 */
test("a job run on its runner's host finds its minted credential directory in its own", async () => {
  const plane = await commandedPlane();
  const directory = await mkdtemp(join(tmpdir(), "chuggy-host-job-"));
  try {
    const job = {
      [workerTaskVariable]: JSON.stringify({
        ...envelope,
        callbackUrl: plane.url,
      }),
      CHUGGY_HOST_JOB: directory,
    };
    const missing = await launched(job);
    assert.equal(missing.code, 1);
    assert.ok(
      missing.stderr.includes(
        `the minted credential directory ${join(directory, "minted")} does not exist`,
      ),
      missing.stderr,
    );

    plane.asked.splice(0);
    await mkdir(join(directory, "minted"));
    const ran = await launched(job);
    assert.equal(ran.code, 1);
    assert.match(
      ran.stderr,
      /^no repository configuration for repository-1$/mu,
    );
    assert.deepEqual(
      plane.asked.map(({ route }) => route),
      [
        "task",
        "heldCredentials",
        "input",
        "credential",
        "runTotals",
        "artifact",
        "runEnded",
      ],
    );
  } finally {
    await plane.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/** Catches a session run on a host, which its pinned image says it never is. */
test("a session's envelope on its runner's host is refused before the session opens", async () => {
  const plane = await servedPlane(
    (route) =>
      route === "task"
        ? { status: 200, body: poolHeldSessionAnswer }
        : { status: 200, body: facts },
    poolHeldSessionWire,
  );
  const directory = await mkdtemp(join(tmpdir(), "chuggy-host-job-"));
  try {
    const ran = await launched({
      [workerTaskVariable]: JSON.stringify({
        ...envelope,
        callbackUrl: plane.url,
      }),
      CHUGGY_HOST_JOB: directory,
    });
    assert.equal(ran.code, 1);
    assert.match(
      ran.stderr,
      /^a session runs in a container, never on its runner's host$/mu,
    );
    assert.deepEqual(
      plane.asked.map(({ route }) => route),
      ["task"],
    );
  } finally {
    await plane.close();
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * A task whose configuration names no worker is refused before the pod reads
 * anything else, and the attempt still ends then, under the envelope's bearer
 * and with the refusal as its error text. Catches a pod that holds no bearer
 * until after admission, and one that ends a run it never began without
 * posting the end.
 */
test("an envelope's task refused at admission ends its attempt with the refusal", async () => {
  const unworked = Object.fromEntries(
    Object.entries(fetchedAnswer).filter(([field]) => field !== "worker"),
  );
  const plane = await servedPlane((route) =>
    route === "task" ? { status: 200, body: unworked } : { status: 204 },
  );
  try {
    const ran = await launched({
      [workerTaskVariable]: JSON.stringify({
        ...envelope,
        callbackUrl: plane.url,
      }),
    });

    assert.equal(ran.code, 1);
    assert.match(ran.stderr, /^worker mode is not SingleAgent$/mu);
    assert.deepEqual(
      plane.asked,
      ["task", "runTotals", "artifact", "runEnded"].map((route) => ({
        route,
        authorization: `Bearer ${envelope.bearer}`,
      })),
    );
    const uploaded = plane.requests.find(({ route }) => route === "artifact");
    assert.equal(uploaded.path, "/v1/artifacts/.chuggy/worker-error.txt");
    assert.equal(
      Buffer.from(uploaded.body).toString("utf8"),
      "worker mode is not SingleAgent\n",
    );
  } finally {
    await plane.close();
  }
});

test("a minted credential directory that is missing is refused, naming it", async () => {
  const root = await mkdtemp(join(tmpdir(), "chuggy-minted-"));
  try {
    const missing = join(root, "missing");

    await assert.rejects(workerMintedWritable(missing), {
      message: `the minted credential directory ${missing} does not exist; a pod is launched with it mounted writable`,
    });
    await workerMintedWritable(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/**
 * A read-only mount, and a file standing where the directory should, which the
 * pod could write and search were it a directory.
 */
test("a minted credential directory the pod cannot write to is refused, naming it", async () => {
  const root = await mkdtemp(join(tmpdir(), "chuggy-minted-"));
  try {
    const readOnly = join(root, "read-only");
    const file = join(root, "file");
    await mkdir(readOnly, { mode: 0o500 });
    await writeFile(file, "", { mode: 0o700 });

    for (const directory of [readOnly, file])
      await assert.rejects(workerMintedWritable(directory), {
        message: `the minted credential directory ${directory} is not writable; a pod is launched with it mounted writable`,
      });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/**
 * Catches an envelope's pod cloning into the directory the image names rather
 * than the one its pool mounted, whether the launch or the attempt drops it.
 */
test("an envelope's pod clones into the workspace its envelope names", async () => {
  process.env[workerWorkspaceVariable] = "/not-the-envelopes";
  const plane = await servedPlane((route) => {
    switch (route) {
      case "task":
        return commandedTask(["true"]);
      case "input":
        return inputAnswer("repository-1", "0".repeat(40));
      case "credential":
        return {
          status: 200,
          body: { ...minted, expiresAtMs: 1_900_000_000_000 },
        };
      default:
        return { status: 204 };
    }
  });
  const cloned = [];
  const mintedDirectory = await mkdtemp(join(tmpdir(), "chuggy-minted-"));
  try {
    const served = { ...envelope, callbackUrl: plane.url };
    const { task } = await envelopeTask(served);
    await assert.rejects(
      workerAttempt(envelopeLaunch(served, task), {
        minted: mintedDirectory,
        write: async () => undefined,
        clone: async (_repository, _base, into) => {
          cloned.push(into);
          throw new Error("cloned");
        },
      }),
      (failure) =>
        failure instanceof RunStepFailure &&
        failure.evidence === runCloneFailed &&
        failure.message === "cloned",
    );
  } finally {
    await plane.close();
    await rm(mintedDirectory, { recursive: true, force: true });
  }

  assert.deepEqual(cloned, [envelope.workspace]);
});

/**
 * The setup lines of a block are narrowed with its commands. Catches the
 * document reaching the shell that runs in the workspace just before them,
 * which could leave it in a file for the commands to read.
 */
test("a setup line sees the pod's environment but not the task document", async () => {
  const site = "set by the site";
  Object.assign(process.env, {
    [workerTaskVariable]: "{}",
    [sessionTaskVariable]: "{}",
    SITE_VARIABLE: site,
  });
  try {
    await inCheckout(async ({ directory }) => {
      const setup =
        `printf "%s|%s|%s" "\${${workerTaskVariable}-unset}" ` +
        `"\${${sessionTaskVariable}-unset}" "\${SITE_VARIABLE-unset}" > inherited`;

      await prepareWorker({ worker: { setup: [setup] } }, directory);

      assert.equal(
        await readFile(join(directory, "inherited"), "utf8"),
        `unset|unset|${site}`,
      );
    });
  } finally {
    for (const name of [
      workerTaskVariable,
      sessionTaskVariable,
      "SITE_VARIABLE",
    ])
      delete process.env[name];
  }
});

/** How a setup line names the file it passes variables on in. */
const setupFile = `"$${workerSetupEnvironmentVariable}"`;

/**
 * Catches what a setup line writes to its file not reaching the lines after
 * it, or reaching them as written rather than as the later value; a line
 * handed a file an earlier line wrote to; and the files left behind.
 */
test("a setup line passes on what it writes to its file to the lines after it", async () => {
  await inCheckout(async ({ directory }) => {
    const files = join(directory, "files");
    const recordsFile = `printf "%s\\n" ${setupFile} >> '${files}'`;

    const passed = await prepareWorker(
      {
        worker: {
          setup: [
            `printf 'FIRST=one\\nLINES<<EOF\\ntwo\\nlines\\nEOF\\n' >> ${setupFile}; ${recordsFile}`,
            `echo FIRST=again >> ${setupFile}; ${recordsFile}`,
            `printf "%s|%s|%s" "$FIRST" "$LINES" "$(wc -c < ${setupFile} | tr -d ' ')" > seen; ${recordsFile}`,
          ],
        },
      },
      directory,
    );

    assert.deepEqual(passed, { FIRST: "again", LINES: "two\nlines" });
    assert.equal(
      await readFile(join(directory, "seen"), "utf8"),
      "again|two\nlines|0",
    );
    const handed = (await readFile(files, "utf8")).trim().split("\n");
    assert.equal(new Set(handed).size, 3);
    for (const file of handed)
      await assert.rejects(stat(file), { code: "ENOENT" }, file);
  });
});

/**
 * Catches a line passing on a name of chuggy's ending the run as anything but
 * the setup step, carrying on to the lines after it, or printing the value it
 * set, which nothing scrubs; and its file left behind.
 */
test("a setup line that passes on a name of chuggy's fails the setup step, naming the line and the name and never the value", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "chuggy-setup-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const temporary = await mkdtemp(join(tmpdir(), "chuggy-temporary-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  podHolds(t, { TMPDIR: temporary });
  const setup = `printf '${workerJobVariables.stage}=%s%s\\n' hid den >> ${setupFile}`;

  const failed = await prepareWorker(
    { worker: { setup: ["true", setup, "touch after"] } },
    directory,
  ).catch((failure) => failure);

  assert.ok(failed instanceof RunStepFailure);
  assert.equal(failed.evidence, runSetupFailed);
  assert.equal(
    failed.message.split("\n")[0],
    `${setup} passed on what setup may not`,
  );
  assert.match(
    failed.message,
    new RegExp(`sets ${workerJobVariables.stage}, which is chuggy's`, "u"),
  );
  assert.ok(!failed.message.includes("hidden"));
  await assert.rejects(readFile(join(directory, "after")), {
    code: "ENOENT",
  });
  assert.deepEqual(await readdir(temporary), []);
});

/**
 * Catches a failing setup line ending the run as anything but the setup step,
 * or named by anything but the line itself: its text leads with the line and
 * how it exited, and what it wrote follows.
 */
test("a setup line that fails fails the setup step, named by the line and its exit", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chuggy-setup-"));
  try {
    const setup = "echo the lockfile is stale >&2; exit 3";
    const failed = await prepareWorker(
      { worker: { setup: ["true", setup, "touch after"] } },
      directory,
    ).catch((failure) => failure);

    assert.ok(failed instanceof RunStepFailure);
    assert.equal(failed.evidence, runSetupFailed);
    assert.equal(failed.message.split("\n")[0], `${setup} exited 3`);
    assert.match(failed.message, /the lockfile is stale/u);
    await assert.rejects(readFile(join(directory, "after")), {
      code: "ENOENT",
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a file setup cannot write fails the setup step", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chuggy-setup-"));
  try {
    await writeFile(join(directory, "CLAUDE.md"), "the repository's own\n");
    const failed = await prepareWorker(
      { worker: { files: [{ path: "CLAUDE.md", content: "provisioned\n" }] } },
      directory,
    ).catch((failure) => failure);

    assert.equal(failed.evidence, runSetupFailed);
    assert.match(failed.message, /EEXIST/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

/**
 * A clone through a stand-in git: each clone fails in turn as `clones` says,
 * after leaving the directory it was cloning into, and then succeeds. What the
 * clone answered or threw, and each git asked with whether its directory was
 * there.
 */
async function clonedThrough(clones) {
  const workspace = await mkdtemp(join(tmpdir(), "chuggy-clone-"));
  const asked = [];
  const pauses = [];
  let tries = 0;
  try {
    const outcome = await cloneRepository(
      "https://git.test/rig.git",
      "0".repeat(40),
      workspace,
      {},
      {
        run: async (_executable, args, options) => {
          const into = args[0] === "clone" ? args.at(-1) : options.cwd;
          const there = await stat(into).then(
            () => true,
            () => false,
          );
          asked.push({ verb: args[0], there });
          if (args[0] !== "clone") return { stdout: "" };
          tries += 1;
          await mkdir(into, { recursive: true });
          await writeFile(join(into, "partial"), "");
          if (clones[tries - 1] !== undefined) throw clones[tries - 1];
          return { stdout: "" };
        },
        pause: async (ms) => {
          pauses.push(ms);
        },
      },
    ).catch((failure) => failure);
    return { outcome, asked, pauses };
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

/** A git child that failed, writing `stderr`, as `execFile` rejects with it. */
function gitFailed(stderr) {
  return Object.assign(new Error(`Command failed: git clone\n${stderr}`), {
    code: 128,
    stderr,
  });
}

/**
 * Catches a clone tried again over what the failed one left, which git
 * refuses, and a checkout tried more than once.
 */
test("a clone the forge failed is tried again from an empty directory, and checked out once", async () => {
  const { outcome, asked, pauses } = await clonedThrough([
    gitFailed(
      "fatal: unable to access 'https://git.test/rig.git/': The requested URL returned error: 503\n",
    ),
  ]);

  assert.equal(typeof outcome, "string");
  assert.deepEqual(asked, [
    { verb: "clone", there: false },
    { verb: "clone", there: false },
    { verb: "checkout", there: true },
  ]);
  assert.deepEqual(pauses, [gitRemotePauseMs]);
});

test("a clone the forge refused is tried once", async () => {
  const refused = gitFailed(
    "remote: Repository not found.\nfatal: unable to access 'https://git.test/rig.git/': The requested URL returned error: 404\n",
  );
  const { outcome, asked } = await clonedThrough([refused]);

  assert.equal(outcome, refused);
  assert.deepEqual(
    asked.map(({ verb }) => verb),
    ["clone"],
  );
});

test("a clone the forge never answers is tried to the bound and checked out never", async () => {
  const failures = Array.from({ length: gitRemoteTriesMax }, () =>
    gitFailed(
      "fatal: unable to access 'https://git.test/rig.git/': Could not resolve host: git.test\n",
    ),
  );
  const { outcome, asked } = await clonedThrough(failures);

  assert.equal(outcome, failures.at(-1));
  assert.deepEqual(
    asked.map(({ verb }) => verb),
    Array.from({ length: gitRemoteTriesMax }, () => "clone"),
  );
});

/** A shell line that prints what its stage told it of the change's base, or `unset`. */
const printsChangeBase = `printf "%s" "\${${workerChangeBaseVariable}-unset}"`;

/**
 * One commanded attempt at `answered` run whole in a real checkout, over a
 * plane answering its input as the repository, the checkout's own commit, and
 * whatever `references` names given that commit; and what `prints` printed in
 * its setup line, run after the lines `setUpFirst`, and in its command, which
 * then fails, so nothing is pushed. The pod holds a base of its own
 * throughout, which no run may pass on.
 */
async function attemptPrinted(
  answered,
  prints,
  references = () => [],
  setUpFirst = [],
) {
  let printed;
  let setUp;
  process.env[workerChangeBaseVariable] = "f".repeat(40);
  try {
    await inCheckout(async ({ directory, base }) => {
      const plane = await servedPlane((route) => {
        switch (route) {
          case "task":
            return {
              status: 200,
              body: workTaskAnswerSchema.parse({
                ...answered,
                worker: {
                  mode: {
                    type: "Commands",
                    commands: [`${prints} > told; false`],
                  },
                  setup: [...setUpFirst, `${prints} > set-up`],
                  files: [],
                },
              }),
            };
          case "input": {
            const placed = inputAnswer("repository-1", base);
            placed.body.references.push(...references(base));
            return placed;
          }
          case "credential":
            return {
              status: 200,
              body: { ...minted, expiresAtMs: 1_900_000_000_000 },
            };
          case "report":
            return { status: 202, body: { action: "stop" } };
          default:
            return { status: 204 };
        }
      });
      const mintedDirectory = await mkdtemp(join(tmpdir(), "chuggy-minted-"));
      try {
        const served = { ...envelope, callbackUrl: plane.url };
        const { task } = await envelopeTask(served);
        await workerAttempt(envelopeLaunch(served, task), {
          minted: mintedDirectory,
          write: async () => undefined,
          clone: async () => directory,
        });
        printed = await readFile(join(directory, "told"), "utf8");
        setUp = await readFile(join(directory, "set-up"), "utf8");
      } finally {
        await plane.close();
        await rm(mintedDirectory, { recursive: true, force: true });
      }
    });
  } finally {
    delete process.env[workerChangeBaseVariable];
  }
  return { printed, setUp };
}

/** What a commanded evaluation's setup line and command were told of the change's base. */
function evaluationPrinted(references) {
  return attemptPrinted(
    { ...fetchedAnswer, taskKind: "Evaluation" },
    printsChangeBase,
    references,
  );
}

/**
 * Catches the base the bundle pinned not reaching a check stage's commands or
 * the setup lines of its block, or reaching them as anything but the commit
 * itself.
 */
test("a check stage's shells are told the commit its input names the change started from", async () => {
  let pinned;

  const told = await evaluationPrinted((base) => {
    pinned = base;
    return [{ ordinal: 3, kind: "ChangeBase", reference: base }];
  });

  assert.deepEqual(told, { printed: pinned, setUp: pinned });
});

/**
 * Catches a reference kind the entrypoint does not read, such as the
 * `ChangeIdentity` a plane pins for carrying a verdict, stopping a run or
 * displacing the references it does read.
 */
test("a check stage runs as before beside an input reference of a kind it does not read", async () => {
  let pinned;

  const told = await evaluationPrinted((base) => {
    pinned = base;
    return [
      { ordinal: 3, kind: "ChangeBase", reference: base },
      { ordinal: 4, kind: "ChangeIdentity", reference: "a".repeat(40) },
    ];
  });

  assert.deepEqual(told, { printed: pinned, setUp: pinned });
});

/**
 * Catches a stage told a base its bundle never named, which a check would
 * narrow to; unset, it runs everything.
 */
test("a check stage whose input names no base leaves the variable unset", async () => {
  const told = await evaluationPrinted(() => []);

  assert.deepEqual(told, { printed: "unset", setUp: "unset" });
});

/**
 * Catches a base the clone does not hold being passed on, which leaves the
 * check's own diff to fail, and one that is not a full hash, which names
 * whatever git resolves it to rather than the commit the bundle pinned.
 */
test("a base the clone cannot hold as that very commit leaves the variable unset", async () => {
  for (const named of [() => "e".repeat(40), (base) => base.slice(0, 12)]) {
    const { printed } = await evaluationPrinted((base) => [
      { ordinal: 3, kind: "ChangeBase", reference: named(base) },
    ]);

    assert.equal(printed, "unset");
  }
});

/** A shell line that prints what its job was told of which job it is in, each `unset` where nothing was. */
const printsJob = `printf "%s|" ${Object.values(workerJobVariables)
  .map((name) => `"\${${name}-unset}"`)
  .join(" ")}`;

/** A work task as the task route answers one, which numbers no stage. */
const workAnswered = Object.fromEntries(
  Object.entries(fetchedAnswer).filter(([field]) => field !== "stage"),
);

/**
 * Catches a job's setup lines or its commands not told which job they are in,
 * told it as the pod held it, or told a stage other than the key a
 * configuration names it by: a work task's, and an evaluation's counted from
 * one where its document counts from zero; or told the mirror a site clones
 * the repository from rather than the repository its bundle names.
 */
test("a job's setup lines and commands are told which job they are in", async (t) => {
  podHolds(t, {
    ...Object.fromEntries(
      Object.values(workerJobVariables).map((name) => [name, "the pod's"]),
    ),
    [workerRepositoriesVariable]: JSON.stringify({
      "repository-1": { url: "https://mirror.test/repository-1.git" },
    }),
  });
  const told = (stage) => ({
    printed: `tenant-1|project-1|repository-1|7|attempt-1|${stage}|`,
    setUp: `tenant-1|project-1|repository-1|7|attempt-1|${stage}|`,
  });

  assert.deepEqual(await attemptPrinted(workAnswered, printsJob), told("Work"));
  assert.deepEqual(
    await attemptPrinted(
      { ...workAnswered, taskKind: "Evaluation", stage: 1 },
      printsJob,
    ),
    told("Evaluation:2"),
  );
});

/** A shell line that prints what its job was told of its commit and that commit's ref, each `unset` where nothing was. */
const printsCommit = `printf "%s|%s" "\${${workerCommitVariable}-unset}" "\${${workerCommitRefVariable}-unset}"`;

/**
 * Catches a job's setup lines or its commands not told the commit they are
 * checked out at, or the ref their bundle names it on; told a ref where the
 * bundle names none, as a work task's does not; or told either as the pod held
 * it.
 */
test("a job's setup lines and commands are told its commit, and the ref it is on where its bundle names one", async (t) => {
  podHolds(t, {
    [workerCommitVariable]: "the pod's",
    [workerCommitRefVariable]: "the pod's",
  });
  const commitRef = "refs/heads/chuggy/tickets/7/attempts/attempt-1";
  let pinned;

  const told = await attemptPrinted(
    { ...fetchedAnswer, taskKind: "Evaluation" },
    printsCommit,
    (base) => {
      pinned = base;
      return [{ ordinal: 3, kind: "TargetCommitRef", reference: commitRef }];
    },
  );
  assert.deepEqual(told, {
    printed: `${pinned}|${commitRef}`,
    setUp: `${pinned}|${commitRef}`,
  });

  const worked = await attemptPrinted(workAnswered, printsCommit, (base) => {
    pinned = base;
    return [];
  });
  assert.deepEqual(worked, {
    printed: `${pinned}|unset`,
    setUp: `${pinned}|unset`,
  });
});

/**
 * Catches what a job's setup passed on not reaching its commands, and the
 * file a setup line passes variables on in reaching them, where a command
 * writing to it would be writing to what nothing reads.
 */
test("what a job's setup passes on reaches its commands, and its setup file does not", async () => {
  const prints = `printf "%s|%s" "\${PASSED-unset}" "\${${workerSetupEnvironmentVariable}:+set}"`;

  assert.deepEqual(
    await attemptPrinted(workAnswered, prints, () => [], [
      `echo PASSED=on >> ${setupFile}`,
    ]),
    { printed: "on|", setUp: "on|set" },
  );
});

/**
 * One workspace over a real checkout, its input naming the checkout's own
 * commit as where the attempt starts and whatever `references` adds.
 */
async function workspaceNaming(references) {
  let workspace;
  await inCheckout(async ({ directory, base }) => {
    workspace = await workerWorkspace(
      { ...task, authority: { credentials: ["forge"] } },
      repositories,
      credentialFiles,
      "capability",
      () => undefined,
      {
        request: async (_task, _bearer, path) =>
          path === "/v1/input"
            ? {
                ok: true,
                status: 200,
                json: async () => ({
                  references: [
                    { kind: "Repository", reference: "repository-1" },
                    { kind: "TargetCommit", reference: base },
                    ...references(base),
                  ],
                }),
              }
            : { status: 404, json: async () => ({ reason: "NotMinted" }) },
        clone: async () => directory,
        workspace: "/workspace",
      },
    );
  });
  return workspace;
}

/** Catches a workspace that drops the images its bundle pins, or names some where it pins none. */
test("a workspace carries the images its bundle pins, and none where it pins none", async () => {
  const pinning = await workspaceNaming(() => [
    briefImage.reference,
    { ordinal: 4, kind: "ProjectArtifact", reference: "image/gif:two" },
  ]);
  const pinningNone = await workspaceNaming(() => []);

  assert.deepEqual(pinning.images, [
    briefImage.reference,
    { ordinal: 4, kind: "ProjectArtifact", reference: "image/gif:two" },
  ]);
  assert.ok(!Object.hasOwn(pinningNone, "images"));
});

test("a bundle naming two bases is refused rather than either taken", async () => {
  await assert.rejects(
    workspaceNaming((base) => [
      { kind: "ChangeBase", reference: base },
      { kind: "ChangeBase", reference: "e".repeat(40) },
    ]),
    /input bundle must carry at most one ChangeBase/u,
  );
});

/**
 * Driven against a real checkout, because what `git add --all` takes is git's
 * answer. Catches a lockfile `uv sync` writes, or a build directory, reaching
 * the attempt's commit as if the agent had made it: a review held to the
 * ticket's scope then fails every attempt for a file nothing asked for.
 *
 * Each leftover lists the files of the agent's that a pattern wider than it
 * would swallow, and must itself stay out of both the status and the commit,
 * so every escape, the anchor and the skipped name each stand between some
 * file and where it belongs. The provisioned path is spelled as a
 * configuration may spell it, and a file the agent adds under a directory
 * setup made goes with that directory.
 */
test("what setup leaves untracked is excluded, and the work is not", async () => {
  const leftovers = {
    "uv.lock": ["lib/uv.lock"],
    "a*b": ["axb"],
    "q?": ["qz"],
    "x[a]": ["xa"],
    "b\\x": ["bx"],
    "trail ": ["trail"],
    "y  ": ["y "],
    "stamp\r": ["stamp", "stampx"],
    "#hash": [],
    "!bang": [],
    "build dir/out": [],
  };
  const unheld = { "a\nsrc": ["lib/src/new.py"] };
  const swallowed = ["build dir/agent.txt"];
  const created = (name) => `printf x > "$(printf '%s' '${name}')"`;
  await inCheckout(async ({ remote, directory, base }) => {
    const worker = {
      files: [{ path: "./provided/brief.md", content: "given\n" }],
      setup: [
        "mkdir 'build dir'",
        ...Object.keys({ ...leftovers, ...unheld }).map(created),
        "printf more >> README.md",
      ],
    };

    await prepareWorker({ worker }, directory);
    const { stdout: seen } = await git(
      "git",
      ["status", "--porcelain", "-z", "--untracked-files=all"],
      { cwd: directory },
    );
    const agents = [
      ...Object.values({ ...leftovers, ...unheld }).flat(),
      "provided/notes.md",
    ];
    for (const path of [...agents, ...swallowed]) {
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), "the agent's\n");
    }
    const source = await commitAndPushSource({
      task: { ticket: 9, attempt: "opaque", worker },
      repositoryId: "chuggy",
      repository: remote,
      base,
      directory,
      command: git,
      environment: process.env,
      secrets: [],
    });

    assert.deepEqual(
      seen.split("\0").filter(Boolean).sort(),
      [
        " M README.md",
        ...Object.keys(unheld).map((name) => `?? ${name}`),
      ].sort(),
    );
    const { stdout: changed } = await git(
      "git",
      ["diff", "--name-only", "-z", base, source.commit],
      { cwd: directory },
    );
    assert.deepEqual(
      changed.split("\0").filter(Boolean).sort(),
      ["README.md", ...agents, ...Object.keys(unheld)].sort(),
    );
  });
});

test("a run that died posts its figures and ends the attempt", async () => {
  const { calls, request } = planeCalls();
  const evidence = evidenceFor(request);
  evidence.observed({
    type: "result",
    subtype: "error_max_turns",
    num_turns: 3,
    total_cost_usd: 0.25,
  });

  await reportWorkerFailure(
    { task, bearer: "bearer", evidence, request },
    "Claude Code exited 1",
  );

  assert.deepEqual(
    calls.map(({ path }) => path),
    [
      "/v1/run/totals",
      "/v1/artifacts/.chuggy/worker-error.txt",
      "/v1/run/ended",
    ],
  );
  assert.equal(JSON.parse(calls[0].init.body).costUsdMicros, 250_000);
  assert.equal(JSON.parse(calls[0].init.body).turns, 3);
  assert.equal(
    JSON.parse(calls.at(-1).init.body).evidence,
    "RunTurnsExhausted",
  );
});

test("a run stopped at a step ends under that step's label", async () => {
  const { calls, request } = planeCalls();
  const evidence = evidenceFor(request);
  evidence.observed({ type: "result", subtype: "error_max_turns" });

  await reportWorkerFailure(
    { task, bearer: "bearer", evidence, request, step: runPushFailed },
    "the push failed",
  );

  assert.equal(calls.at(-1).path, "/v1/run/ended");
  assert.equal(JSON.parse(calls.at(-1).init.body).evidence, runPushFailed);
});

test("a run that died reports no verdict of its own", async () => {
  const { calls, request } = planeCalls();

  await reportWorkerFailure(
    { task, bearer: "bearer", evidence: evidenceFor(request), request },
    "worker failed",
  );

  assert.ok(!calls.some(({ path }) => path === "/v1/report"));
  assert.ok(
    !calls.some(({ init }) => String(init.body ?? "").includes('"Fail"')),
  );
});

/** The error text one failure report uploads, as the bytes the plane is sent. */
async function uploadedError(message, scrub) {
  const { calls, request } = planeCalls();
  await reportWorkerFailure(
    {
      task,
      bearer: "bearer",
      evidence: evidenceFor(request),
      request,
      ...(scrub === undefined ? {} : { scrub }),
    },
    message,
  );
  const uploaded = calls.find(({ path }) =>
    path.endsWith("/.chuggy/worker-error.txt"),
  );
  return Buffer.from(uploaded.init.body);
}

/** The count an error text cut to fit says was dropped before its end, and that end. */
function droppedBefore(uploaded) {
  const text = uploaded.toString("utf8");
  const [first, ...rest] = text.split("\n");
  const dropped =
    /^The first (\d+) bytes of this error text were dropped; what follows is its end\.$/u.exec(
      first,
    );
  assert.ok(dropped !== null, first.slice(0, 200));
  return { dropped: Number(dropped[1]), end: rest.join("\n") };
}

test("an error text within the upload bound is uploaded whole", async () => {
  const message = "x".repeat(workerPlaneUploadBytesMax - 1);

  const uploaded = await uploadedError(message);

  assert.equal(uploaded.toString("utf8"), `${message}\n`);
});

test("an error text past the upload bound keeps its end, after a first line saying how many bytes before it were dropped", async () => {
  const message = `${"head ".repeat(1_000_000)}the line that says why`;
  const whole = Buffer.byteLength(`${message}\n`);
  assert.ok(whole > workerPlaneUploadBytesMax);

  const uploaded = await uploadedError(message);

  assert.ok(uploaded.byteLength <= workerPlaneUploadBytesMax);
  const { dropped, end } = droppedBefore(uploaded);
  assert.ok(end.endsWith("the line that says why\n"));
  assert.equal(dropped + Buffer.byteLength(end), whole);
  assert.ok(`${message}\n`.endsWith(end));
});

test("an error text is scrubbed whole before it is cut, so a secret the cut falls inside is never half kept", async () => {
  const held = `chuggy-held-${"0123456789abcdef".repeat(64)}`;
  const kept = workerPlaneUploadBytesMax - held.length / 2;
  const message = `${"x".repeat(100_000)}${held}${"y".repeat(kept)}`;
  const cut = Buffer.byteLength(`${message}\n`) - workerPlaneUploadBytesMax;
  assert.ok(cut > 100_000 && cut < 100_000 + held.length);

  const uploaded = (
    await uploadedError(message, credentialScrub([held]))
  ).toString("utf8");

  for (let at = 0; at + 16 <= held.length; at += 16)
    assert.ok(
      !uploaded.includes(held.slice(at, at + 16)),
      `the secret's bytes at ${String(at)} were uploaded`,
    );
});

test("an error text is cut where a character starts, so what is uploaded is UTF-8", async () => {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (let pad = 0; pad < 4; pad += 1) {
    const message = `${"x".repeat(pad)}${"\u{1F600}".repeat(workerPlaneUploadBytesMax / 4 + 1_000)}`;

    const uploaded = await uploadedError(message);

    assert.ok(uploaded.byteLength <= workerPlaneUploadBytesMax, String(pad));
    const { dropped, end } = droppedBefore(uploaded);
    assert.doesNotThrow(() => decoder.decode(uploaded), String(pad));
    assert.equal(
      dropped + Buffer.byteLength(end),
      Buffer.byteLength(`${message}\n`),
      String(pad),
    );
  }
});

test("an error text that cannot be uploaded still ends the attempt", async () => {
  const calls = [];
  const request = async (_task, _bearer, path, init) => {
    calls.push({ path, init });
    if (path.startsWith("/v1/artifacts/")) throw new Error("plane refused");
    return { ok: true, status: 204 };
  };

  await reportWorkerFailure(
    { task, bearer: "bearer", evidence: evidenceFor(request), request },
    "worker failed",
  );

  assert.equal(calls.at(-1).path, "/v1/run/ended");
});

test("the run's totals reach the plane before the report that settles the task", async () => {
  const { calls, request } = planeCalls();

  await published(calls, request, (text) => text);

  const paths = calls.map(({ path }) => path);
  assert.ok(paths.includes("/v1/run/totals"));
  assert.ok(paths.includes("/v1/report"));
  assert.ok(
    paths.indexOf("/v1/run/totals") < paths.indexOf("/v1/report"),
    `totals must precede the report, got ${paths.join(" ")}`,
  );
});

/**
 * One evaluation's run over the job plane's own tables, on a clock its
 * transport's pauses move, with the plane unreachable from `leave()` for
 * `awayMilliseconds`. `beat` and `flush` are the lease's and the recorder's
 * intervals, each a tick the case takes itself.
 */
function runOverAbsentPlane(awayMilliseconds) {
  const clock = pausedClock();
  const ticks = {};
  const warned = [];
  let left = Infinity;
  const plane = planeFetch(planes.job, (route) =>
    route === "runTurns"
      ? { status: 200, body: { turnsRecorded: 0 } }
      : { status: route === "report" ? 202 : 204 },
  );
  const request = (asked, bearer, path, init) =>
    workerRequest(asked, bearer, path, init, {
      fetch: async (url, sent) => {
        if (clock.now() >= left && clock.now() < left + awayMilliseconds)
          throw new TypeError("fetch failed");
        return plane.fetch(url, sent);
      },
      wait: clock.wait,
      now: clock.now,
    });
  const interval = (name) => (tick) => {
    ticks[name] = tick;
    return { unref: () => undefined };
  };
  const context = {
    task: { ...task, taskKind: "Evaluation" },
    bearer: "bearer",
    scrub: (text) => text,
    request,
    stopLease: keepWorkerLease(task, "bearer", {
      request,
      setInterval: interval("beat"),
      clearInterval: () => undefined,
    }),
    evidence: runEvidenceRecorder(task, "bearer", (text) => text, {
      request,
      setInterval: interval("flush"),
      clearInterval: () => undefined,
      warn: (text) => warned.push(text),
    }),
  };
  return {
    context,
    plane,
    warned,
    beat: () => ticks.beat(),
    flush: () => ticks.flush(),
    leave: () => {
      left = clock.now();
    },
    returned: () => clock.now() >= left + awayMilliseconds,
  };
}

/**
 * A plane away for less than a lease, across a heartbeat and a transcript
 * flush both asked while it was away. Catches a transport that gives up on
 * either while the lease still runs, which costs the run its report or the
 * rest of its transcript, and a recorder that drops what the agent wrote
 * while a flush waited.
 */
test("a run outlasts a plane away for less than a lease, and its report and whole transcript arrive", async () => {
  const awayMilliseconds = 120_000;
  assert.ok(awayMilliseconds < workerPlaneAwayMillisecondsMax);
  const run = runOverAbsentPlane(awayMilliseconds);
  const lines = Array.from({ length: 6 }, (_, turn) =>
    JSON.stringify({
      type: "assistant",
      message: { model: "claude-test", usage: { input_tokens: turn + 1 } },
    }),
  );
  const write = (written) =>
    run.context.evidence.record(written, JSON.parse(written));

  lines.slice(0, 2).forEach(write);
  await run.flush();
  run.leave();
  lines.slice(2, 4).forEach(write);
  run.beat();
  const flushed = run.flush();
  lines.slice(4).forEach(write);
  await flushed;
  assert.ok(run.returned(), "the flush ended before the plane was back");
  await publishWorkerResult(
    run.context,
    {},
    {
      output: { checks: [] },
      result: { verdict: "Pass", summary: "the checks passed" },
      diagnosticPath: ".chuggy/check-output.json",
    },
  );

  const asked = (route) =>
    run.plane.asked.filter((request) => request.route === route);
  assert.deepEqual(run.warned, []);
  assert.equal(asked("heartbeat").length, 1);
  assert.equal(asked("report").length, 1);
  assert.equal(asked("report")[0].body.verdict, "Pass");
  assert.deepEqual(
    asked("runTranscript").map(({ path }) => path),
    asked("runTranscript").map(
      (_, sent) => `/v1/run/transcript/${String(sent + 1)}`,
    ),
  );
  assert.equal(
    asked("runTranscript")
      .map(({ body }) => Buffer.from(body).toString("utf8"))
      .join(""),
    lines.map((line) => `${line}\n`).join(""),
  );
  assert.deepEqual(
    asked("runTurns").flatMap(({ body }) =>
      body.turns.map(({ ordinal }) => ordinal),
    ),
    lines.map((_, turn) => turn + 1),
  );
});

test("the report summary and the diagnostic artifact are scrubbed", async () => {
  const { calls, request } = planeCalls();

  await published(calls, request, credentialScrub([secret]));

  const summary = JSON.parse(
    calls.find(({ path }) => path === "/v1/report").init.body,
  ).report;
  const diagnostic = calls
    .find(({ path }) => path.endsWith("agent-result.json"))
    .init.body.toString("utf8");
  assert.ok(!summary.includes(secret));
  assert.ok(summary.includes("[redacted credential]"));
  assert.ok(!diagnostic.includes(secret));
  assert.ok(diagnostic.includes("[redacted credential]"));
});

/** The report the plane was sent for an agent that finished with this summary. */
async function reportFor(summary, scrub = (text) => text) {
  const { calls, request } = planeCalls();
  await published(calls, request, scrub, {
    output: { type: "result", structured_output: { summary } },
    result: { verdict: "Pass", summary },
    diagnosticPath: ".chuggy/agent-result.json",
  });
  return JSON.parse(calls.find(({ path }) => path === "/v1/report").init.body)
    .report;
}

test("an agent's summary is reported well formed and without control characters", async () => {
  const escape = String.fromCodePoint(0x1b);
  const report = await reportFor(
    `${escape}[31mred${escape}[0m bell\u0007 del\u007f csi\u009b lone\ud800 end`,
  );

  assert.ok(report.isWellFormed(), JSON.stringify(report));
  assert.ok(!/\p{Cc}/u.test(report), JSON.stringify(report));
  assert.match(report, /red bell del csi lone\uFFFD end/u);
});

test("an agent's summary with nothing printable is reported as such", async () => {
  const report = await reportFor("\u0007\u009b \n\t");

  assert.equal(report, "the agent's summary held no printable text");
});

test("an agent's summary is scrubbed before its lines are joined", async () => {
  const spanning = "-----BEGIN KEY-----\nabcdefghijklmnop\n-----END KEY-----";
  const report = await reportFor(
    `the key was ${spanning}`,
    credentialScrub([spanning]),
  );

  assert.ok(!report.includes("abcdefghijklmnop"), report);
  assert.ok(report.includes("[redacted credential]"), report);
});

test("an agent's summary stays within a report when its scrub lengthens it", async () => {
  const short = "0123456789abcdef";
  const summary = short
    .repeat(Math.ceil(resultReportCharsMax / short.length))
    .slice(0, resultReportCharsMax);
  const report = await reportFor(summary, credentialScrub([short]));

  assert.ok(report.length <= resultReportCharsMax, String(report.length));
  assert.ok(report.startsWith("[redacted credential]"), report.slice(0, 40));
});

test("an agent's summary is cut to a report on a code point", async () => {
  const short = "0123456789abcdef";
  const redacted = "[redacted credential]";
  const filler = "x".repeat(resultReportCharsMax - redacted.length - 1);
  const report = await reportFor(
    `${short}${filler}\u{1F600}\u{1F600}`,
    credentialScrub([short]),
  );

  assert.ok(report.isWellFormed(), JSON.stringify(report.slice(-4)));
  assert.equal(report.length, resultReportCharsMax - 1);
});

/** Evidence that keeps nothing, for a run whose evidence is not what is under test. */
const evidenceIdle = {
  observed: () => undefined,
  record: () => undefined,
  turnsFolded: () => 0,
  context: () => undefined,
};

/**
 * The run an agent's process leaves, the agent stood in for by a shell that
 * writes the one result event Claude Code ends with, its shell prepared with
 * nothing: Claude's own would write under this machine's HOME.
 */
function agentRun(summary, verdict = "Pass") {
  const ended = JSON.stringify({
    type: "result",
    structured_output: { verdict, summary },
  });
  return runWorkerTask({
    task,
    directory: process.cwd(),
    agentEnvironment: {},
    evidence: evidenceIdle,
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: async () => ({ environment: {}, arguments: [] }),
      invocation: () => ["-c", 'printf "%s\\n" "$1"', "agent", ended],
    },
  });
}

/**
 * Sets each of `variables` in this process's environment until `t` ends, and
 * unsets each whose value is `undefined`.
 */
function podHolds(t, variables) {
  const saved = Object.fromEntries(
    Object.keys(variables).map((name) => [name, process.env[name]]),
  );
  for (const [name, value] of Object.entries(variables))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  t.after(() => {
    for (const [name, value] of Object.entries(saved))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  });
}

/**
 * Catches an agent started without what its shell was prepared with, with a
 * name `check.sh` kept the image's value under, with the task document, the
 * change base, commit, ref or a job's identity the pod inherited, any of which
 * would reach the agent's shell; or its shell prepared without the image's
 * value or the attempt's own base, commit and ref.
 */
test("an agent is started as a check stage's shells inherit, and its shell prepared with the rest", async (t) => {
  const kept = workerImageVariable("NODE_PATH");
  podHolds(t, {
    [kept]: "/image/node_modules",
    [workerTaskVariable]: "the task document",
    [workerChangeBaseVariable]: "e".repeat(40),
    [workerCommitVariable]: "the pod's",
    [workerCommitRefVariable]: "the pod's",
    [workerJobVariables.stage]: "the pod's",
  });
  const changeBase = "a".repeat(40);
  const commit = "b".repeat(40);
  const commitRef = "refs/heads/chuggy/tickets/7/attempts/attempt-1";
  const preparedWith = [];
  const reads = [
    kept,
    workerTaskVariable,
    workerChangeBaseVariable,
    workerCommitVariable,
    workerCommitRefVariable,
    workerJobVariables.stage,
  ]
    .map((name) => `\${${name}-dropped}`)
    .join(" ");
  const ended = `printf '{"type":"result","structured_output":{"verdict":"Pass","summary":"%s %s %s"}}\\n' "$CHUG_SUITE_SHELL" "$1" "${reads}"`;

  const run = await runWorkerTask({
    task,
    directory: process.cwd(),
    changeBase,
    commit,
    commitRef,
    agentEnvironment: {},
    evidence: evidenceIdle,
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: async (handed) => {
        preparedWith.push(handed);
        return {
          environment: { CHUG_SUITE_SHELL: "prepared" },
          arguments: ["argued"],
        };
      },
      invocation: (_, prepared) => [
        "-c",
        ended,
        "agent",
        ...prepared.shellArguments,
      ],
    },
  });

  assert.equal(
    run.result.summary,
    "prepared argued dropped dropped dropped dropped dropped dropped",
  );
  assert.deepEqual(preparedWith, [
    {
      NODE_PATH: "/image/node_modules",
      [workerChangeBaseVariable]: changeBase,
      [workerCommitVariable]: commit,
      [workerCommitRefVariable]: commitRef,
    },
  ]);
});

/** Catches an agent's shell handed a change base where the attempt knows none. */
test("an agent's shell is handed no change base where the attempt knows none", async (t) => {
  podHolds(t, { [workerChangeBaseVariable]: "e".repeat(40) });
  const preparedWith = [];
  const ended = JSON.stringify({
    type: "result",
    structured_output: { verdict: "Pass", summary: "ended" },
  });

  await runWorkerTask({
    task,
    directory: process.cwd(),
    agentEnvironment: {},
    evidence: evidenceIdle,
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: async (handed) => {
        preparedWith.push(handed);
        return { environment: {}, arguments: [] };
      },
      invocation: () => ["-c", 'printf "%s\\n" "$1"', "agent", ended],
    },
  });

  assert.equal(preparedWith.length, 1);
  assert.ok(!Object.hasOwn(preparedWith[0], workerChangeBaseVariable));
});

/**
 * Catches what the job's setup passed on not reaching the agent's shell, or
 * losing there to the image's value it replaces; and reaching the agent's own
 * process, which is chuggy's runtime and not the project's shell.
 */
test("an agent's shell is handed what the job's setup passed on, and the agent's own process is not", async (t) => {
  podHolds(t, { [workerImageVariable("NODE_PATH")]: "/image/node_modules" });
  const preparedWith = [];
  const ended = `printf '{"type":"result","structured_output":{"verdict":"Pass","summary":"%s %s"}}\\n' "\${PASSED-dropped}" "\${NODE_PATH-dropped}"`;

  const run = await runWorkerTask({
    task,
    directory: process.cwd(),
    setupEnvironment: { PASSED: "on", NODE_PATH: "/setup/node_modules" },
    agentEnvironment: {},
    evidence: evidenceIdle,
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: async (handed) => {
        preparedWith.push(handed);
        return { environment: {}, arguments: [] };
      },
      invocation: () => ["-c", ended],
    },
  });

  assert.equal(run.result.summary, "dropped dropped");
  assert.deepEqual(preparedWith, [
    { NODE_PATH: "/setup/node_modules", PASSED: "on" },
  ]);
});

/**
 * Catches an agent's process started without what the agent adds to its
 * environment, or the agent asked what to add on less than the whole of it:
 * the pod's, its credential's and its shell's.
 */
test("an agent's process is started with what the agent adds to the whole of its environment", async (t) => {
  podHolds(t, { CHUG_SUITE_POD: "pod" });
  const preparedWith = [];
  const ended = `printf '{"type":"result","structured_output":{"verdict":"Pass","summary":"%s"}}\\n' "$CHUG_SUITE_ADDED"`;

  const run = await runWorkerTask({
    task,
    directory: process.cwd(),
    agentEnvironment: { CHUG_SUITE_CREDENTIAL: "credential" },
    evidence: evidenceIdle,
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: async () => ({
        environment: { CHUG_SUITE_SHELL: "shell" },
        arguments: [],
      }),
      prepareEnvironment: async (environment) => {
        preparedWith.push(environment);
        return { CHUG_SUITE_ADDED: "added" };
      },
      invocation: () => ["-c", ended],
    },
  });

  assert.equal(run.result.summary, "added");
  assert.equal(preparedWith.length, 1);
  assert.equal(preparedWith[0].CHUG_SUITE_POD, "pod");
  assert.equal(preparedWith[0].CHUG_SUITE_CREDENTIAL, "credential");
  assert.equal(preparedWith[0].CHUG_SUITE_SHELL, "shell");
  assert.ok(!Object.hasOwn(process.env, "CHUG_SUITE_ADDED"));
});

/** An image as a brief carries it: its bytes, and the reference its bundle pins it under. */
const briefImage = {
  bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]),
  reference: {
    ordinal: 3,
    kind: "ProjectArtifact",
    reference: "image/png:one",
  },
};

/**
 * A stand-in agent ending its run with a failing verdict, so a work attempt it
 * runs pushes nothing, and every brief its stdin opened with.
 */
async function briefedAgent(t) {
  const started = join(await suiteDirectory(t, "chuggy-briefed-"), "started");
  const ended = JSON.stringify({
    type: "result",
    structured_output: { verdict: "Fail", summary: "ended" },
  });
  return {
    briefs: async () =>
      (await readFile(started, "utf8"))
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line).message.content),
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: async () => ({ environment: {}, arguments: [] }),
      invocation: () => [
        "-c",
        'IFS= read -r brief; printf "%s\\n" "$brief" >> "$2"; printf "%s\\n" "$1"',
        "agent",
        ended,
        started,
      ],
    },
  };
}

/** The file a briefing names for `identity`, from the section its images end it with. */
function briefedFile(text, identity) {
  const line = text
    .split("\n")
    .find((candidate) => candidate.startsWith(`- ${identity}: `));
  return line?.slice(`- ${identity}: `.length);
}

/**
 * Catches an agent started on a briefing that names images it cannot read:
 * none read before it starts, read without the attempt's bearer, kept outside
 * the temporary directory, or its briefing not told where.
 */
test("an agent is started on its briefing told where each image was read to", async (t) => {
  const { briefs, agent } = await briefedAgent(t);
  const temporary = await mkdtemp(join(tmpdir(), "chuggy-temporary-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  podHolds(t, { TMPDIR: temporary });
  const read = [];
  const plane = planeFetch(planes.job, (route, request) => {
    read.push(request.path);
    return { status: 200, body: briefImage.bytes };
  });
  const briefed = { ...task, briefing: { text: "## Your role\nWork." } };

  await runWorkerTask({
    task: briefed,
    bearer: "the attempt's bearer",
    images: [briefImage.reference],
    request: overPlane(workerRequest, async (url, init) => {
      assert.equal(init.headers.authorization, "Bearer the attempt's bearer");
      return plane.fetch(url, init);
    }),
    directory: process.cwd(),
    agentEnvironment: {},
    evidence: evidenceIdle,
    agent,
  });

  assert.deepEqual(read, ["/v1/input/artifacts/image/png:one"]);
  const [brief] = await briefs();
  assert.ok(brief.startsWith("## Your role\nWork.\n\n"));
  const file = briefedFile(brief, "image/png:one");
  assert.equal(dirname(dirname(file)), temporary);
  assert.match(file, /\/chuggy-ticket-images-[^/]+\/1\.png$/u);
  assert.deepEqual(await readFile(file), briefImage.bytes);
});

/** Catches a briefing changed, or a directory made, where the bundle pins no image. */
test("an agent whose bundle pins no image is started on its briefing as written", async (t) => {
  const { briefs, agent } = await briefedAgent(t);
  const temporary = await mkdtemp(join(tmpdir(), "chuggy-temporary-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  podHolds(t, { TMPDIR: temporary });
  const briefed = { ...task, briefing: { text: "## Your role\nWork." } };

  await runWorkerTask({
    task: briefed,
    bearer: "the attempt's bearer",
    directory: process.cwd(),
    agentEnvironment: {},
    evidence: evidenceIdle,
    agent,
  });

  assert.deepEqual(await briefs(), [briefed.briefing.text]);
  assert.deepEqual(await readdir(temporary), []);
});

/** Each artifact a finished run uploaded, in the order it was sent. */
function uploadedArtifacts(calls) {
  const route = "/v1/artifacts/";
  return calls
    .filter(({ path }) => path.startsWith(route))
    .map(({ path, init }) => ({
      path: path.slice(route.length),
      bytes: init.body.byteLength,
      text: init.body.toString("utf8"),
    }));
}

/** The summary a finished run kept as an output, or nothing where it kept none. */
function keptSummary(calls) {
  return uploadedArtifacts(calls).find(
    ({ path }) => path === ".chuggy/outputs/summary.md",
  );
}

/**
 * Catches a summary that reaches the plane only as the report's one line, which
 * is how a list of findings arrives as a paragraph.
 */
test("an agent's run keeps its summary as written beside its result", async () => {
  const summary = "Two findings:\n\n- `a.mjs` drops the lease\n- no retry\n";
  const { calls, request } = planeCalls();

  await published(calls, request, (text) => text, await agentRun(summary));

  const uploaded = uploadedArtifacts(calls);
  const sized = ({ path, bytes }) => ({ path, bytes });
  assert.deepEqual(
    uploaded.map(({ path }) => path),
    [".chuggy/agent-result.json", ".chuggy/outputs/summary.md"],
  );
  assert.equal(uploaded[1].text, summary);
  assert.deepEqual(
    JSON.parse(reportedBody(calls)).diagnostics.map(sized),
    uploaded.map(sized),
  );
});

/** Catches a summary kept for a pass alone, when a failed review's findings are what its reader came for. */
test("a failing agent's summary is kept as a passing one's is", async () => {
  const summary = "Fails:\n\n1. the lease is dropped\n";
  const { calls, request } = planeCalls();

  await published(
    calls,
    request,
    (text) => text,
    await agentRun(summary, "Fail"),
  );

  assert.equal(keptSummary(calls)?.text, summary);
  assert.equal(JSON.parse(reportedBody(calls)).verdict, "Fail");
});

test("an agent's summary is kept scrubbed, a credential spanning its lines included", async () => {
  const spanning = "-----BEGIN KEY-----\nabcdefghijklmnop\n-----END KEY-----";
  const { calls, request } = planeCalls();

  await published(
    calls,
    request,
    credentialScrub([secret, spanning]),
    await agentRun(`saw ${secret}\n\nand the key\n${spanning}\n`),
  );

  assert.equal(
    keptSummary(calls)?.text,
    "saw [redacted credential]\n\nand the key\n[redacted credential]\n",
  );
});

/**
 * A summary longer than one argument to the stand-in holds, so it is put on a
 * run the stand-in left. Catches a cut made before the scrub, which the
 * redaction then lengthens past the bound, and one that splits the astral
 * character across it.
 */
test("an agent's summary past what an output holds is kept cut on a code point", async () => {
  const short = "0123456789abcdef";
  const redacted = "[redacted credential]";
  const filler = "\u20ac".repeat(workerSummaryCharsMax - redacted.length - 1);
  const run = await agentRun("a summary the stand-in can carry");
  const { calls, request } = planeCalls();

  await published(calls, request, credentialScrub([short]), {
    ...run,
    result: { ...run.result, summary: `${short}${filler}\u{1F600}\u{1F600}` },
  });

  const kept = keptSummary(calls);
  assert.equal(kept?.text, `${redacted}${filler}`);
  assert.ok(kept.bytes <= runConfigurationBytesMax, String(kept.bytes));
});

test("an agent's summary with nothing printable is kept nowhere", async () => {
  const { calls, request } = planeCalls();

  await published(
    calls,
    request,
    (text) => text,
    await agentRun("\u0007\u009b \n\t"),
  );

  assert.deepEqual(
    uploadedArtifacts(calls).map(({ path }) => path),
    [".chuggy/agent-result.json"],
  );
  assert.equal(JSON.parse(reportedBody(calls)).diagnostics.length, 1);
});

/** Catches a report that lists a summary the plane never took. */
test("a summary the plane refuses fails the run before any report", async () => {
  const calls = [];
  const request = async (_task, _bearer, path, init) => {
    calls.push({ path, init });
    if (path.endsWith("summary.md")) throw new Error("plane refused");
    return { ok: true, status: 204 };
  };

  await assert.rejects(
    published(calls, request, (text) => text, await agentRun("done")),
    /plane refused/u,
  );

  assert.ok(!calls.some(({ path }) => path === "/v1/report"));
});

test("a task carrying commands runs them and never reaches for an agent", async () => {
  const context = {
    directory: process.cwd(),
    get agent() {
      throw new Error("the agent was consulted for a check stage");
    },
  };

  const run = await runWorkerTask(context, ["exit 2"]);

  assert.equal(run.diagnosticPath, ".chuggy/check-output.json");
  assert.equal(run.result.verdict, "Fail");
  assert.equal(run.result.summary, "exit 2 exited 2");
});

/**
 * The carrier is the mode and never the kind. Catches a commanded run resolved
 * from `taskKind`, which would send a work task to an agent that refuses it and
 * leave an evaluation the only thing commands can run.
 */
test("a work task's commands are what runs it, and no agent is asked for", async () => {
  const commanded = {
    ...task,
    taskKind: "Work",
    worker: { mode: { type: "Commands", commands: ["exit 0"] } },
  };
  const commands = workerCheckCommands(commanded);

  const run = await runWorkerTask(
    {
      task: commanded,
      directory: process.cwd(),
      get agent() {
        throw new Error("a commanded work task reached for an agent");
      },
    },
    commands,
  );

  assert.deepEqual(commands, ["exit 0"]);
  assert.equal(run.result.verdict, "Pass");
  assert.equal(run.diagnosticPath, ".chuggy/check-output.json");
});

test("a check stage's report is scrubbed with the context's own scrub before it is measured", async () => {
  const context = {
    directory: process.cwd(),
    scrub: credentialScrub([secret]),
    get agent() {
      throw new Error("the agent was consulted for a check stage");
    },
  };

  const run = await runWorkerTask(context, [`echo ${secret}; exit 1`]);

  assert.equal(run.result.verdict, "Fail");
  assert.ok(!run.result.summary.includes(secret), run.result.summary);
  assert.ok(run.result.summary.includes("[redacted credential]"));
});

test("a check stage's captured output is the run's own diagnostic artifact", async () => {
  const { calls, request } = planeCalls();

  await published(calls, request, credentialScrub([secret]), {
    output: {
      checks: [{ command: ".chug/tasks/ci.sh", exitStatus: 2, output: secret }],
    },
    result: { verdict: "Fail", summary: ".chug/tasks/ci.sh exited 2" },
    diagnosticPath: ".chuggy/check-output.json",
  });

  const uploaded = calls.find(({ path }) => path.endsWith("check-output.json"));
  assert.ok(uploaded, calls.map(({ path }) => path).join(" "));
  const body = uploaded.init.body.toString("utf8");
  assert.ok(!body.includes(secret));
  assert.ok(body.includes(".chug/tasks/ci.sh"));
  assert.equal(
    JSON.parse(calls.find(({ path }) => path === "/v1/report").init.body)
      .report,
    ".chug/tasks/ci.sh exited 2",
  );
});

test("a check stage keeps no summary beside its captured output", async () => {
  const { calls, request } = planeCalls();
  const run = await runWorkerTask({ directory: process.cwd() }, ["exit 0"]);

  await published(calls, request, (text) => text, run);

  assert.deepEqual(
    uploadedArtifacts(calls).map(({ path }) => path),
    [".chuggy/check-output.json"],
  );
  assert.equal(JSON.parse(reportedBody(calls)).diagnostics.length, 1);
});

test("the failure text a crashed run uploads is scrubbed", async () => {
  const { calls, request } = planeCalls();

  await reportWorkerFailure(
    {
      task,
      bearer: "bearer",
      evidence: evidenceFor(request),
      request,
      scrub: credentialScrub([secret]),
    },
    `Claude Code exited 1 with ${secret}`,
  );

  const uploaded = calls
    .find(({ path }) => path.endsWith("worker-error.txt"))
    .init.body.toString("utf8");
  assert.ok(!uploaded.includes(secret));
  assert.ok(uploaded.includes("[redacted credential]"));
});

test("a minted credential is what git is given, and the mount is never read", async () => {
  const { asked, kept, written, paths } = askedFor(
    { status: 200, ok: true, json: async () => minted },
    [],
  );

  const resolved = await workerCredential(asked);

  assert.deepEqual(paths, [workerCredentialPath]);
  assert.equal(resolved.repository, repositories["repository-1"].url);
  assert.equal(
    resolved.environment.CHUG_WORKER_GIT_CREDENTIAL_FILE,
    written[0].file,
  );
  assert.equal(written[0].content, minted.password);
  assert.equal(
    resolved.environment.CHUG_WORKER_GIT_CREDENTIAL_USERNAME,
    minted.username,
  );
  assert.equal(
    resolved.environment.CHUG_WORKER_GIT_CREDENTIAL_HOST,
    "github.com",
  );
  assert.notEqual(
    resolved.environment.CHUG_WORKER_GIT_CREDENTIAL_FILE,
    credentialFiles.forge,
  );
  assert.deepEqual(kept, [{ kind: mintedKind, value: minted.password }]);
});

test("a minted repository the site names no map for is cloned at its own id", async () => {
  const { asked } = askedFor(
    { status: 200, ok: true, json: async () => minted },
    [],
  );

  const resolved = await workerCredential({
    ...asked,
    repositories: {},
    repositoryId: "https://github.com/kasofsk/chuggy.git",
  });

  assert.equal(resolved.repository, "https://github.com/kasofsk/chuggy.git");
});

test("a mounted repository the site names no map for is still refused", async () => {
  const { asked } = askedFor({
    status: 404,
    json: async () => ({ reason: "ForgeNotConfigured" }),
  });

  await assert.rejects(
    workerCredential({
      ...asked,
      repositories: {},
      repositoryId: "https://github.com/kasofsk/chuggy.git",
    }),
    /no repository configuration for https:\/\/github.com\/kasofsk\/chuggy.git/u,
  );
});

test("a plane that mints nothing leaves the launcher's mount answering", async () => {
  const { asked, kept, written } = askedFor({
    status: 404,
    json: async () => ({ reason: "ForgeNotConfigured" }),
  });

  const resolved = await workerCredential(asked);

  assert.equal(resolved.repository, repositories["repository-1"].url);
  assert.equal(
    resolved.environment.CHUG_WORKER_GIT_CREDENTIAL_FILE,
    credentialFiles.forge,
  );
  assert.equal(resolved.refresh, undefined);
  assert.deepEqual(written, []);
  assert.deepEqual(kept, []);
});

test("the mounted credential is still one the attempt's authority grants", async () => {
  const { asked } = askedFor(
    { status: 404, json: async () => ({ reason: "ForgeNotConfigured" }) },
    ["claude-code"],
  );

  await assert.rejects(
    workerCredential(asked),
    /worker authority does not grant forge/u,
  );
});

/**
 * Catches the clone asking for what the task kind needs, which for a work
 * attempt is the write, where a read of its own repository is all it needs;
 * and the push asking for that read, which no forge takes a push with.
 */
test("the clone asks for a read of its own repository by name, and the push takes a fresh mint naming none", async () => {
  const later = "ghs_zyxwvutsrqponmlkjihgfedcba9876543210";
  let mints = 0;
  const { asked, kept, named } = askedFor(() => {
    mints += 1;
    return {
      status: 200,
      ok: true,
      json: async () => (mints === 1 ? minted : { ...minted, password: later }),
    };
  });

  const resolved = await workerCredential(asked);
  const refreshed = await resolved.refresh();

  assert.equal(mints, 2);
  assert.deepEqual(named, [asked.repositoryId, undefined]);
  assert.equal(refreshed.CHUG_WORKER_GIT_CREDENTIAL_USERNAME, minted.username);
  assert.equal(refreshed.CHUG_WORKER_GIT_CREDENTIAL_HOST, "github.com");
  assert.deepEqual(kept, [
    { kind: mintedKind, value: minted.password },
    { kind: mintedKind, value: later },
  ]);
});

test("an outage at the clone fails the attempt rather than falling back", async () => {
  const { asked, written } = askedFor({
    status: 503,
    json: async () => ({ action: "retry" }),
  });

  await assert.rejects(
    workerCredential(asked),
    /answered 503 for a credential/u,
  );
  assert.deepEqual(written, []);
});

/**
 * Catches the plane's word on which way its app does not reach the attempt's
 * repository dropped for the mounted map's refusal, which names neither the
 * app nor its installation.
 */
test("a clone the plane says its app does not reach fails with which way, before the mount is read", async () => {
  for (const { unreached, told } of credentialUnreachedCases) {
    const { asked, kept, written } = askedFor({
      status: 404,
      json: async () => ({ reason: "NotMinted", unreached }),
    });

    const failure = await workerWorkspace(
      asked.task,
      credentialUnreadMap,
      credentialFiles,
      "capability",
      asked.keepSecret,
      {
        request: async (_task, _bearer, path) =>
          path === "/v1/input"
            ? {
                ok: true,
                status: 200,
                json: async () => ({
                  references: [
                    { kind: "Repository", reference: unreached.repository },
                    { kind: "TargetCommit", reference: "0".repeat(40) },
                  ],
                }),
              }
            : asked.request(_task, _bearer, path),
        clone: async () => assert.fail("a clone ran with no credential"),
        write: asked.write,
        workspace: "/workspace",
      },
    ).catch((error) => error);

    assert.ok(failure instanceof RunStepFailure, String(failure));
    assert.equal(failure.evidence, runCloneFailed);
    for (const phrase of told)
      assert.ok(failure.message.includes(phrase), failure.message);
    assert.doesNotMatch(failure.message, credentialUnmappedText);
    assert.deepEqual(written, []);
    assert.deepEqual(kept, []);
  }
});

test("a not minted that says no more still falls back to the mount, and its refusal is what is read", async () => {
  const { asked } = askedFor({
    status: 404,
    json: async () => ({ reason: "NotMinted" }),
  });

  await assert.rejects(
    workerCredential({
      ...asked,
      repositories: {},
      repositoryId: "https://github.com/kasofsk/chuggy-common.git",
    }),
    {
      message:
        "no repository configuration for https://github.com/kasofsk/chuggy-common.git",
    },
  );
});

test("a push the plane says its app does not reach fails with which way", async () => {
  const [{ unreached, told }] = credentialUnreachedCases;
  let mints = 0;
  const { asked } = askedFor(() => {
    mints += 1;
    return mints === 1
      ? { status: 200, ok: true, json: async () => minted }
      : {
          status: 404,
          json: async () => ({ reason: "NotMinted", unreached }),
        };
  });

  const resolved = await workerCredential(asked);

  await assert.rejects(resolved.refresh(), ({ message }) =>
    told.every((phrase) => message.includes(phrase)),
  );
});

/**
 * One attempt's workspace, over a plane answering the input bundle and then the
 * mint. `clone` stands in for git, the directory it would have made being all
 * the workspace carries of it; `seams` are laid over the suite's own.
 */
function workspaceFrom(mint, seams = {}) {
  const asks = [];
  return workerWorkspace(
    { ...task, authority: { credentials: ["forge"] } },
    repositories,
    credentialFiles,
    "capability",
    () => undefined,
    {
      request: async (_task, _bearer, path) => {
        asks.push(path);
        if (path !== "/v1/input") return mint;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            references: [
              { kind: "Repository", reference: "repository-1" },
              { kind: "TargetCommit", reference: "0".repeat(40) },
            ],
          }),
        };
      },
      clone: async () => "/workspace/repository",
      write: async () => undefined,
      ...seams,
    },
  );
}

/**
 * Catches a clone or a push writing the git credential anywhere but the minted
 * directory its workspace is given, or the contract's where it is given none.
 */
test("a workspace's clone and push write the git credential in the minted directory it is given, and in the contract's where it is given none", async () => {
  process.env[workerWorkspaceVariable] = "/workspace";
  for (const [given, expected] of [
    [{ minted: "/jobs/job-1/minted" }, "/jobs/job-1/minted"],
    [{}, mintedCredentialDirectory],
  ]) {
    const written = [];
    const workspace = await workspaceFrom(
      { status: 200, ok: true, json: async () => minted },
      { ...given, write: async (file) => written.push(file) },
    );
    const pushing = await workspace.refresh();

    assert.equal(written.length, 2);
    for (const file of written) assert.equal(dirname(file), expected);
    assert.equal(
      workspace.environment.CHUG_WORKER_GIT_CREDENTIAL_FILE,
      written[0],
    );
    assert.equal(pushing.CHUG_WORKER_GIT_CREDENTIAL_FILE, written[1]);
  }
});

test("a workspace the plane minted for carries the refresh its push takes", async () => {
  process.env[workerWorkspaceVariable] = "/workspace";

  const workspace = await workspaceFrom({
    status: 200,
    ok: true,
    json: async () => minted,
  });

  assert.equal(typeof workspace.refresh, "function");
  assert.equal(
    workspace.environment.CHUG_WORKER_GIT_CREDENTIAL_USERNAME,
    minted.username,
  );
});

test("a workspace the launcher's mount answered carries no refresh", async () => {
  process.env[workerWorkspaceVariable] = "/workspace";

  const workspace = await workspaceFrom({
    status: 404,
    json: async () => ({ reason: "ForgeNotConfigured" }),
  });

  assert.equal(workspace.refresh, undefined);
  assert.equal(
    workspace.environment.CHUG_WORKER_GIT_CREDENTIAL_FILE,
    credentialFiles.forge,
  );
});

/** The attempt every work case below publishes, and the branch its push names. */
const workAttempt = { taskKind: "Work", ticket: 7, attempt: "attempt-1" };
const workCommit = "a".repeat(40);
const pushCredential = { CHUG_WORKER_GIT_CREDENTIAL_FILE: "/minted/at-push" };

/** The two carriers a work attempt can have run under. */
const commandedWorker = {
  mode: { type: "Commands", commands: [".chug/tasks/ci.sh"] },
};
const agentWorker = {
  mode: { type: "SingleAgent", agent: "Claude", arguments: [] },
};

/**
 * One finished work attempt reaching the plane, with git stood in for by a
 * recorder but for the `init` that makes the repository the push is made
 * from, and for the push where `pushed` answers it, answering as git does in a
 * workspace no merge is in progress in: what the push would have run, and what
 * the report carried.
 */
async function workPublished(worker, run, pushed, aside = {}) {
  const runs = [];
  const { calls, request } = planeCalls();
  await publishWorkerResult(
    {
      task: { ...task, ...workAttempt, worker },
      bearer: "bearer",
      evidence: evidenceFor(request),
      scrub: (text) => text,
      stopLease: async () => calls.push({ path: "lease/stopped" }),
      request: async (asking, bearer, path, ...asked) => {
        if (path.endsWith("/report")) await aside.reporting?.();
        return request(asking, bearer, path, ...asked);
      },
      held: () => [],
      ...aside.context,
      command: async (executable, args, options) => {
        runs.push({ executable, args, options });
        if (args[0] === "init")
          return git(executable, args, {
            ...options,
            env: { PATH: process.env.PATH ?? "", ...options.env },
          });
        if (pushed !== undefined && args.includes("push")) return pushed();
        if (args.includes("MERGE_HEAD"))
          throw Object.assign(new Error(), { code: 1 });
        if (args.includes("rev-list") || args.includes("--diff-filter=U"))
          return { stdout: "" };
        return { stdout: `${workCommit}\n` };
      },
    },
    {
      repositoryId: "repository-1",
      repository: repositories["repository-1"].url,
      base: "0".repeat(40),
      directory: "/workspace/repository",
      environment: { CHUG_WORKER_GIT_CREDENTIAL_FILE: "/minted/at-clone" },
      refresh: async () => pushCredential,
      ...aside.workspace,
    },
    run,
  );
  return { runs, reported: JSON.parse(reportedBody(calls)) };
}

function reportedBody(calls) {
  return calls.find(({ path }) => path === "/v1/report").init.body;
}

/** The one git invocation of a verb the attempt made, past any `-c` entries before it, and a legible miss where it made none. */
function gitRun(runs, verb) {
  const ran = runs.find(
    ({ args }) =>
      args.find((arg, index) => arg !== "-c" && args[index - 1] !== "-c") ===
      verb,
  );
  assert.ok(ran, `the attempt ran no git ${verb}`);
  return ran;
}

/** Asserts the push was handed every variable `credential` holds, as it holds them. */
function assertPushedUnder(push, credential) {
  for (const [name, value] of Object.entries(credential))
    assert.equal(push.options.env[name], value, name);
}

/** A work task sent `handoffPaths` hands back nothing; `entrypointHandoffs.test.mjs` holds the evaluation's handoffs. */
test("a passing work task hands nothing back whatever handoffs it is sent", async () => {
  const { reported } = await workPublished(
    commandedWorker,
    commandedRun(0),
    undefined,
    {
      context: {
        task: {
          ...task,
          ...workAttempt,
          worker: commandedWorker,
          handoffPaths: ["absent.txt"],
        },
      },
    },
  );

  assert.equal(reported.verdict, "Pass");
  assert.deepEqual(reported.handoffs, []);
});

/** What a commanded stage hands the publisher, its exit status being its verdict. */
function commandedRun(exitStatus) {
  return {
    output: { checks: [{ command: ".chug/tasks/ci.sh", exitStatus }] },
    result: {
      verdict: exitStatus === 0 ? "Pass" : "Fail",
      summary: `.chug/tasks/ci.sh exited ${String(exitStatus)}`,
    },
    diagnosticPath: ".chuggy/check-output.json",
  };
}

test("a passing work attempt pushes under the credential its workspace refreshes", async () => {
  const { runs } = await workPublished(agentWorker, {
    output: { type: "result", structured_output: { summary: "done" } },
    result: { verdict: "Pass", summary: "the attempt passed" },
    diagnosticPath: ".chuggy/agent-result.json",
  });

  assertPushedUnder(gitRun(runs, "push"), pushCredential);
});

/**
 * A commanded work attempt leaves the same candidate an agent's would. Catches a
 * push keyed on what ran rather than on the task's kind and verdict, and a
 * commit that stopped being `--allow-empty` or stopped naming the attempt.
 */
test("a passing commanded work attempt commits and pushes what it declares", async () => {
  const { runs, reported } = await workPublished(
    commandedWorker,
    commandedRun(0),
  );

  assert.deepEqual(gitRun(runs, "commit").args, [
    "commit",
    "--allow-empty",
    "-m",
    "ticket 7 attempt attempt-1",
  ]);
  const push = gitRun(runs, "push");
  assert.deepEqual(push.args.slice(-3), [
    "push",
    repositories["repository-1"].url,
    `${workCommit}:${ticketBranch(workAttempt)}`,
  ]);
  assertPushedUnder(push, pushCredential);
  assert.deepEqual(reported.source, {
    repository: "repository-1",
    ref: ticketBranch(workAttempt),
    commit: workCommit,
    base: "0".repeat(40),
  });
});

/**
 * The commands' exit status is the work's success, and a failed one keeps what
 * it changed on its branch without declaring it. Catches a failed attempt's
 * work lost with its container, a source declared on a Fail, which the plane
 * refuses, and a kept branch named nowhere its reader looks.
 */
test("a failing commanded work attempt pushes what it changed to its branch, names it in its log and report, and declares no source", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));
  const { runs, reported } = await workPublished(
    commandedWorker,
    commandedRun(1),
  );

  assert.deepEqual(gitRun(runs, "push").args.slice(-1), [
    `${workCommit}:${ticketBranch(workAttempt)}`,
  ]);
  assert.equal(reported.verdict, "Fail");
  assert.equal(reported.source, undefined);
  const kept = `The failed attempt's changes are kept on ${ticketBranch(workAttempt)} at ${workCommit}.`;
  assert.equal(reported.report, `${kept} .chug/tasks/ci.sh exited 1`);
  assert.deepEqual(logged, [`${kept}\n`]);
});

/**
 * Keeping a failed attempt's work is never its failure. Catches a push that
 * fails turning the attempt's Fail into a lost run, its failure into the
 * push step's, or its report into a claim that something was kept.
 */
test("a failing work attempt whose push fails still reports the Fail it ran to", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));
  const { reported } = await workPublished(
    commandedWorker,
    commandedRun(1),
    async () => {
      throw new Error("the forge is gone");
    },
  );

  assert.equal(reported.verdict, "Fail");
  assert.equal(reported.source, undefined);
  assert.equal(reported.report, ".chug/tasks/ci.sh exited 1");
  assert.deepEqual(logged, [
    "the failed attempt's changes could not be kept: the forge is gone\n",
  ]);
});

/**
 * A work attempt published from a real checkout under `run`'s secrets with
 * `verdict`, a pass by default, what its push was refused with, and every
 * call the plane saw.
 */
async function finishedFrom(
  { remote, directory, base },
  run,
  bearer,
  verdict = "Pass",
) {
  const { calls, request } = planeCalls();
  const refused = await publishWorkerResult(
    {
      task: { ...task, ...workAttempt, worker: {} },
      bearer,
      evidence: evidenceFor(request),
      scrub: run.scrub,
      held: run.held,
      stopLease: async () => undefined,
      request,
      ...run.context,
    },
    {
      repositoryId: "repository-1",
      repository: remote,
      base,
      directory,
      environment: process.env,
      ...run.workspace,
    },
    {
      output: {},
      result: { verdict, summary: "done" },
      diagnosticPath: ".chuggy/agent-result.json",
    },
  ).then(
    () => new Error("pushed"),
    (error) => error,
  );
  return { refused, calls };
}

/**
 * Each kind of secret a work attempt holds is one its push is checked for, and
 * the kind is what the refusal names: the agent's credential, the bearer, what
 * the launcher mounted, what the plane minted and what it holds. Catches a
 * secret the run's scrub holds and its push is never checked for, a refusal
 * that prints the value it found, and a refused push reported as the attempt's
 * source.
 */
test("a passing work attempt pushes no commit carrying any secret it holds", async () => {
  const root = await mkdtemp(join(tmpdir(), "chuggy-held-"));
  try {
    const bearer = "bearer-0123456789abcdefghijklmn";
    const forge = "forge-0123456789abcdefghijklmno";
    const agentFile = join(root, "claude-code");
    const forgeFile = join(root, "forge");
    await writeFile(agentFile, `${secret}\n`);
    await writeFile(forgeFile, `${forge}\n`);
    const run = await workerRun({
      task,
      bearer,
      credentialFiles: { "claude-code": agentFile },
      mounted: [agentFile, forgeFile],
      agent: claudeAgent,
    });
    run.evidence.stop();
    const { asked } = askedFor(
      { status: 200, ok: true, json: async () => minted },
      [],
    );
    await workerCredential({ ...asked, keepSecret: run.keepSecret });
    await workerHeldCredentials({
      task: { ...task, authority: { credentials: [trackRecord.credential] } },
      bearer,
      credentialFiles: {},
      minted: root,
      keepSecret: run.keepSecret,
      request: async () => ({ json: async () => trackRecordHeld.body }),
    });
    const expected = [
      { kind: "the Claude Code credential", value: secret },
      { kind: "the attempt's bearer", value: bearer },
      { kind: "a credential the launcher mounted", value: forge },
      { kind: mintedKind, value: minted.password },
      { kind: "a credential the plane holds", value: trackRecord.secret },
    ];
    assert.deepEqual(run.held(), expected);

    for (const held of expected)
      await inCheckout(async (checkout) => {
        await writeFile(join(checkout.directory, "leaked"), held.value);

        const { refused, calls } = await finishedFrom(checkout, run, bearer);

        assert.match(
          refused.message,
          new RegExp(
            `^commit [0-9a-f]{40} carries ${held.kind} in a file, so the attempt pushes nothing$`,
            "mu",
          ),
        );
        assert.ok(!refused.message.includes(held.value));
        assert.equal(await remoteRefs(checkout.remote), "");
        assert.ok(!calls.some(({ path }) => path === "/v1/report"));
      });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/**
 * A failed attempt's kept work is checked as a candidate is, and its refusal
 * is logged rather than raised. Catches a held secret reaching the remote on a
 * Fail, and a refusal that turns the Fail into the commit step's failure.
 */
test("a failing work attempt whose commit carries a held secret pushes nothing and still reports the Fail it ran to", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));
  const held = { kind: "the attempt's bearer", value: "bearer-0123456789ab" };
  await inCheckout(async (checkout) => {
    await writeFile(join(checkout.directory, "leaked"), held.value);

    const { refused, calls } = await finishedFrom(
      checkout,
      { scrub: (text) => text, held: () => [held] },
      held.value,
      "Fail",
    );

    assert.equal(refused.message, "pushed", "the kept work failed the attempt");
    assert.equal(await remoteRefs(checkout.remote), "");
    const reported = JSON.parse(reportedBody(calls));
    assert.equal(reported.verdict, "Fail");
    assert.equal(reported.source, undefined);
    assert.equal(reported.report, "done");
  });
  assert.equal(logged.length, 1);
  assert.match(
    logged[0],
    new RegExp(
      `^the failed attempt's changes could not be kept: commit [0-9a-f]{40} carries ${held.kind} in a file, so the attempt pushes nothing\n$`,
      "u",
    ),
  );
});

/** The base `checkout` was made with, amended to hold a change, as an attempt rewriting a commit it did not make leaves it. */
async function baseAmended({ directory }) {
  await writeFile(join(directory, "change"), "made\n");
  await git("git", ["add", "change"], { cwd: directory });
  await git(
    "git",
    [...author, "commit", "--quiet", "--amend", "-m", "amended"],
    {
      cwd: directory,
    },
  );
  return headOf(directory);
}

/**
 * Catches a passing attempt whose history no longer holds its base reported
 * as a candidate: the run fails, saying what the next attempt does instead,
 * and neither the remote nor the report hears of it.
 */
test("a passing work attempt that rewrote the history below its base fails and pushes nothing", async () => {
  await inCheckout(async (checkout) => {
    const amended = await baseAmended(checkout);

    const { refused, calls } = await finishedFrom(checkout, {
      scrub: (text) => text,
      held: () => [],
    });

    assert.equal(
      refused.message.split("\n")[0],
      `commit ${amended} does not descend from ${checkout.base}, the commit this attempt started from, so the attempt pushes nothing. A rebase does this, and so does checking out a different commit. Add commits on top of ${checkout.base} instead, merging the target in rather than rebasing onto it.`,
    );
    assert.equal(await remoteRefs(checkout.remote), "");
    assert.ok(!calls.some(({ path }) => path === "/v1/report"));
  });
});

/**
 * A failing attempt's branch is never read as a candidate, so what it keeps is
 * for a person whatever its history. Catches a Fail's changes lost because the
 * attempt rewrote the history below its base.
 */
test("a failing work attempt that rewrote the history below its base keeps its changes", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));
  await inCheckout(async (checkout) => {
    const amended = await baseAmended(checkout);

    const { refused, calls } = await finishedFrom(
      checkout,
      { scrub: (text) => text, held: () => [] },
      "bearer",
      "Fail",
    );

    assert.equal(refused.message, "pushed", "the kept work failed the attempt");
    const kept = `The failed attempt's changes are kept on ${ticketBranch(workAttempt)} at ${amended}.`;
    assert.deepEqual(logged, [`${kept}\n`]);
    const reported = JSON.parse(reportedBody(calls));
    assert.equal(reported.verdict, "Fail");
    assert.equal(reported.source, undefined);
    assert.equal(reported.report, `${kept} done`);
    const { stdout: pushed } = await git(
      "git",
      ["rev-parse", ticketBranch(workAttempt)],
      { cwd: checkout.remote },
    );
    assert.equal(pushed.trim(), amended);
  });
});

/**
 * The push a whole attempt makes is checked against what that attempt holds.
 * A commanded work attempt, launched from an envelope mounting the Claude
 * credential, copies that credential into its checkout: its commit is refused,
 * the attempt fails, and neither the remote nor the report hears of it.
 * Catches an attempt handing its push anything but the run's own secrets.
 */
test("a work attempt whose commit carries its Claude credential fails and pushes nothing", async () => {
  await inCheckout(async ({ remote, directory, base }) => {
    const root = await mkdtemp(join(tmpdir(), "chuggy-attempt-"));
    const providerCredentialFile = join(root, "claude-code");
    await writeFile(providerCredentialFile, `${secret}\n`);
    const plane = await servedPlane((route) => {
      switch (route) {
        case "task":
          return commandedTask([`cp ${providerCredentialFile} leaked`]);
        case "input":
          return inputAnswer(remote, base);
        case "credential":
          return {
            status: 200,
            body: { ...minted, expiresAtMs: 1_900_000_000_000 },
          };
        default:
          return { status: 204 };
      }
    });
    try {
      const served = {
        ...envelope,
        callbackUrl: plane.url,
        providerCredentialFile,
      };
      const { task } = await envelopeTask(served);
      const failed = await workerAttempt(envelopeLaunch(served, task), {
        minted: root,
        write: async () => undefined,
        clone: async () => directory,
      }).then(
        () => new Error("pushed"),
        (error) => error,
      );

      assert.match(
        failed.message,
        /^commit [0-9a-f]{40} carries a credential the launcher mounted in a file, so the attempt pushes nothing$/mu,
      );
      assert.ok(!failed.message.includes(secret));
      assert.equal(await remoteRefs(remote), "");
      assert.ok(!plane.asked.some(({ route }) => route === "report"));
    } finally {
      await plane.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});

/**
 * A stand-in for Claude Code that writes its process's whole environment to
 * `dump` and fails with `summary` read from the variable it names, so nothing
 * is pushed and the plane is told what it printed; where `init` is set, it
 * says first that it started, as Claude Code's init event does.
 */
function environmentDumpingAgent(dump, summary, init = false) {
  const script = [
    `const { writeFileSync } = await import("node:fs");`,
    `writeFileSync(process.argv[1], JSON.stringify(process.env));`,
    ...(init
      ? [`console.log(JSON.stringify({ type: "system", subtype: "init" }));`]
      : []),
    `const summary = String(process.env[process.argv[2]]);`,
    `console.log(JSON.stringify({ type: "result", structured_output: { verdict: "Fail", summary } }));`,
  ].join("\n");
  return {
    ...claudeAgent,
    executable: process.execPath,
    prepareShell: async () => ({ environment: {}, arguments: [] }),
    invocation: () => ["--input-type=module", "--eval", script, dump, summary],
  };
}

/**
 * One agent work attempt launched from an envelope mounting `credential` as
 * its Claude credential file, the pod holding `holds`: the environment its
 * agent was started with, as the agent read it, and everything the plane was
 * sent, as text. The pod names no credential or set of its own unless `holds`
 * does, as the suite's own may. Where `init` is set, its agent says it started.
 */
async function credentialAttempt(t, credential, holds, summary, init = false) {
  const root = await suiteDirectory(t, "chuggy-credential-attempt-");
  const providerCredentialFile = join(root, "claude-code");
  await writeFile(providerCredentialFile, credential);
  const temporary = join(root, "temporary");
  await mkdir(temporary);
  podHolds(t, {
    [agentCredentialNameVariable]: undefined,
    [agentCredentialsScrubbedVariable]: undefined,
    ...holds,
    TMPDIR: temporary,
  });
  const plane = await servedPlane((route) => {
    switch (route) {
      case "task":
        return {
          status: 200,
          body: workTaskAnswerSchema.parse({
            ...fetchedAnswer,
            authority: {
              ...fetchedAnswer.authority,
              credentials: ["forge", claudeAgent.credential],
            },
          }),
        };
      case "input":
        return inputAnswer("repository-1", "0".repeat(40));
      case "credential":
        return {
          status: 200,
          body: { ...minted, expiresAtMs: 1_900_000_000_000 },
        };
      case "report":
        return { status: 202, body: { action: "stop" } };
      default:
        return { status: 204 };
    }
  });
  t.after(() => plane.close());
  const served = {
    ...envelope,
    callbackUrl: plane.url,
    providerCredentialFile,
  };
  const { task: answered } = await envelopeTask(served);
  const dump = join(root, "agent.json");
  await inCheckout(({ directory }) =>
    workerAttempt(envelopeLaunch(served, answered), {
      minted: root,
      write: async () => undefined,
      clone: async () => directory,
      agent: environmentDumpingAgent(dump, summary, init),
    }),
  );
  return {
    providerCredentialFile,
    environment: JSON.parse(await readFile(dump, "utf8")),
    sent: plane.requests
      .map(({ body }) =>
        Buffer.isBuffer(body) ? body.toString("utf8") : JSON.stringify(body),
      )
      .join("\n"),
    reported: plane.requests.some(({ route }) => route === "report"),
  };
}

/**
 * Catches a site pool's agent, whose runner names no kind of credential,
 * started beside a key or an endpoint the pod's environment left, which would
 * outrank its token or send it elsewhere: it runs on the token as a
 * subscription's, the only credential in force.
 */
test("an agent whose runner names no kind of credential is started on its token alone", async (t) => {
  const run = await credentialAttempt(
    t,
    `${secret}\n`,
    { ...strayEnvironment, [claudeCredentialVariable]: undefined },
    "CLAUDE_CODE_OAUTH_TOKEN",
  );

  assert.deepEqual(run.environment, {
    ...workerEnvironmentWithout(
      workerAgentEnvironment(process.env),
      decidingFor("Subscription"),
    ),
    ...claudeEnvironment,
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
    CLAUDE_CODE_OAUTH_TOKEN: secret,
  });
  assert.deepEqual(strayLeftFor("Subscription", run.environment), []);
  assert.ok(run.reported);
  assert.ok(!run.sent.includes(secret));
});

/**
 * Catches a run that does not report the credential it ran on, or reports
 * more of it than its agent, type and name, and a secret of another
 * credential of its runner's sets, which a job on its runner's host could
 * read, reaching the plane.
 */
test("a run reports the credential it ran on by name, and every credential of its runner's sets is scrubbed", async (t) => {
  const other = await suiteDirectory(t, "chuggy-credential-set-");
  const otherKey = "sk-ant-api03-another-credential-of-the-set-0123";
  const otherFile = join(other, "api-key");
  await writeFile(otherFile, `${otherKey}\n`);
  const run = await credentialAttempt(
    t,
    `${secret}\n`,
    {
      ...strayEnvironment,
      [claudeCredentialVariable]: JSON.stringify({ kind: "Subscription" }),
      CHUG_WORKER_CREDENTIAL_NAME: "personal-1",
      CHUG_WORKER_CREDENTIALS_SCRUBBED: JSON.stringify([
        { agent: "Claude", type: "ApiKey", file: otherFile },
      ]),
      CHUG_SUITE_PROBE: otherKey,
    },
    "CHUG_SUITE_PROBE",
    true,
  );

  assert.ok(
    run.sent.includes(
      `"credential":${JSON.stringify({ agent: "Claude", type: "OAuth", name: "personal-1" })}`,
    ),
    run.sent,
  );
  assert.ok(!run.sent.includes(secret));
  assert.ok(!run.sent.includes(otherKey));
  assert.ok(run.sent.includes("[redacted credential]"));
  for (const name of [
    "CHUG_WORKER_CREDENTIAL_NAME",
    "CHUG_WORKER_CREDENTIALS_SCRUBBED",
  ])
    assert.ok(!Object.hasOwn(run.environment, name), name);
});

/**
 * Catches a credential the runner's environment left reaching an agent whose
 * runner named its kind, a variable that kind is read by left out, or one of
 * the secrets its file holds sent to the plane: an AWS key is in the mounted
 * file but is not the file, so only reading the file finds it.
 */
test("an agent whose runner names its kind is started on that credential alone, and every secret of its file is scrubbed", async (t) => {
  const awsSecret = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
  const run = await credentialAttempt(
    t,
    `[chuggy]\naws_access_key_id = AKIAIOSFODNN7EXAMPLE\naws_secret_access_key = ${awsSecret}\n`,
    {
      ...strayEnvironment,
      [claudeCredentialVariable]: JSON.stringify({
        kind: "Bedrock",
        region: "us-west-2",
        profile: "chuggy",
      }),
      CHUG_SUITE_PROBE: awsSecret,
    },
    "CHUG_SUITE_PROBE",
  );

  const expected = {
    ...workerEnvironmentWithout(
      workerAgentEnvironment(process.env),
      decidingFor("Bedrock"),
    ),
    ...claudeEnvironment,
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1",
    CLAUDE_CODE_USE_BEDROCK: "1",
    AWS_REGION: "us-west-2",
    AWS_SHARED_CREDENTIALS_FILE: run.providerCredentialFile,
    AWS_PROFILE: "chuggy",
    DISABLE_TELEMETRY: "1",
  };
  assert.deepEqual(run.environment, expected);
  assert.deepEqual(strayLeftFor("Bedrock", run.environment), []);
  assert.ok(!Object.hasOwn(run.environment, claudeCredentialVariable));
  assert.ok(run.reported);
  assert.ok(!run.sent.includes(awsSecret));
  assert.ok(run.sent.includes("[redacted credential]"));
});

/**
 * A plane serving one commanded work attempt that passes, its setup lines
 * installing `hooks` as the clone's hooks and then passing on
 * `setupPassedVariable`, which its command passes only where it is handed,
 * its block provisioning a file, and its input pinning `base` of `remote` as
 * where it starts and where its change started.
 */
function hookedPlane(remote, base, hooks) {
  return servedPlane((route) => {
    switch (route) {
      case "task":
        return {
          status: 200,
          body: workTaskAnswerSchema.parse({
            ...fetchedAnswer,
            worker: {
              mode: {
                type: "Commands",
                commands: [`[ "$${setupPassedVariable}" = on ]`],
              },
              setup: [
                `git config core.hooksPath '${hooks}'`,
                `echo ${setupPassedVariable}=on >> ${setupFile}`,
              ],
              files: [{ path: ".provisioned", content: "set up\n" }],
            },
          }),
        };
      case "input": {
        const input = inputAnswer(remote, base);
        input.body.references.push({
          ordinal: 3,
          kind: "ChangeBase",
          reference: base,
        });
        return input;
      }
      case "credential":
        return {
          status: 200,
          body: { ...minted, expiresAtMs: 1_900_000_000_000 },
        };
      case "report":
        return { status: 202, body: { action: "stop" } };
      default:
        return { status: 204 };
    }
  });
}

/**
 * A project's setup may install hooks, as husky does on `npm ci`, and an
 * image's git and those hooks may need a value `check.sh` moved aside. Catches
 * any git a work attempt runs itself, from its clone to its push, or a hook
 * one of them runs, handed the core's own environment: without that value,
 * with what the project's setup passed on in its place, or with the task
 * document, which carries the attempt's bearer; and a push that runs a hook
 * the setup installed.
 */
test("a work attempt's git, from its clone to its push, and the hooks its setup installs are handed the image's environment, nothing its setup passed on and no task document, and its push runs none", async (t) => {
  await inCheckout(async ({ remote, directory, base }) => {
    await git("git", ["push", remote, `${base}:refs/heads/main`], {
      cwd: directory,
    });
    const recording = await recordingGit(t);
    const root = await mkdtemp(join(tmpdir(), "chuggy-attempt-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const plane = await hookedPlane(remote, base, recording.hooks);
    t.after(() => plane.close());
    const served = {
      ...envelope,
      callbackUrl: plane.url,
      workspace: join(root, "workspace"),
    };
    const { task: answered } = await envelopeTask(served);
    recording.start();

    await workerAttempt(envelopeLaunch(served, answered), {
      minted: root,
      write: async () => undefined,
    });

    const records = await recording.records();
    for (const [label, ...handed] of records)
      assert.deepEqual(handed, handedAsTheImage, label);
    const labels = records.map(([label]) => label);
    for (const expected of [
      "git clone",
      "git checkout",
      "git cat-file",
      "git rev-parse",
      "git status",
      "git commit",
      "pre-commit",
      "git rev-list",
      "git init",
      "git push",
    ])
      assert.ok(labels.includes(expected), `${expected} was never recorded`);
    assert.ok(
      !labels.includes("pre-push"),
      "the push ran the hook setup installed",
    );
    assert.notEqual(await remoteRefs(remote), "");
    assert.ok(plane.asked.some(({ route }) => route === "report"));
  });
});

/**
 * Catches an attempt that writes its git credential, at its clone or at its
 * push, anywhere but the minted directory it was given, as a job its runner
 * started on its host is given its own.
 */
test("a host job's clone and push write the git credential in the job's own minted directory", async (t) => {
  await inCheckout(async ({ remote, directory, base }) => {
    await git("git", ["push", remote, `${base}:refs/heads/main`], {
      cwd: directory,
    });
    const root = await mkdtemp(join(tmpdir(), "chuggy-attempt-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const hooks = join(root, "hooks");
    await mkdir(hooks);
    const plane = await hookedPlane(remote, base, hooks);
    t.after(() => plane.close());
    const served = {
      ...envelope,
      callbackUrl: plane.url,
      workspace: join(root, "workspace"),
    };
    const { task: answered } = await envelopeTask(served);
    const mintedDirectory = join(root, "minted");
    await mkdir(mintedDirectory);
    const written = [];

    await workerAttempt(envelopeLaunch(served, answered), {
      minted: mintedDirectory,
      write: async (file) => written.push(file),
    });

    assert.equal(written.length, 2);
    for (const file of written) assert.equal(dirname(file), mintedDirectory);
  });
});

/** What the plane answers an attempt's mint, its report, and every route that only records. */
function attemptAnswered(route) {
  if (route === "credential")
    return { status: 200, body: { ...minted, expiresAtMs: 1_900_000_000_000 } };
  if (route === "report") return { status: 202, body: { action: "stop" } };
  return { status: 204 };
}

/** What an attempt's workspace record says, read from the workspace it describes. */
function workspaceRecordIn(workspace) {
  return JSON.parse(
    readFileSync(join(workspace, "chuggy-workspace.json"), "utf8"),
  );
}

/**
 * One commanded work attempt over a real checkout from an envelope naming a
 * workspace of its own, the remote refusing every push of it where `refused`
 * says: its workspace's record as it stood when the plane was asked for the
 * input, and as the attempt left it.
 */
async function recordedAttempt(
  t,
  { remote, directory, base },
  commands,
  refused = false,
) {
  await git("git", ["push", remote, `${base}:refs/heads/main`], {
    cwd: directory,
  });
  if (refused) await remoteRefuses(remote, "pre-receive", "exit 1");
  const root = await suiteDirectory(t, "chuggy-recorded-");
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  let atInput;
  const plane = await servedPlane((route) => {
    switch (route) {
      case "task":
        return commandedTask(commands);
      case "input":
        atInput = workspaceRecordIn(workspace);
        return inputAnswer(remote, base);
      default:
        return attemptAnswered(route);
    }
  });
  t.after(() => plane.close());
  const served = { ...envelope, callbackUrl: plane.url, workspace };
  const { task: answered } = await envelopeTask(served);
  await workerAttempt(envelopeLaunch(served, answered), {
    minted: root,
    write: async () => undefined,
  });
  return { atInput, left: workspaceRecordIn(workspace), workspace };
}

/** Whose work an attempt of `fetchedAnswer` in `remote`'s repository holds. */
const recordedWork = (remote) => ({
  ticket: fetchedAnswer.ticket,
  attempt: fetchedAnswer.attempt,
  stage: fetchedAnswer.stage,
  repository: remote,
});

/**
 * Catches a workspace whose record names no work until too late to be read
 * of a run killed early, or says its work is safe before a push landed it.
 */
test("a work attempt records whose work its workspace holds once it has its task, and records it safe once its pass has landed, never committing or pushing the record", async (t) => {
  await inCheckout(async (checkout) => {
    const { atInput, left, workspace } = await recordedAttempt(t, checkout, [
      "echo done > done.txt",
    ]);

    assert.deepEqual(atInput, {
      ticket: fetchedAnswer.ticket,
      attempt: fetchedAnswer.attempt,
      stage: fetchedAnswer.stage,
      safe: false,
    });
    assert.deepEqual(left, { ...recordedWork(checkout.remote), safe: true });
    const { stdout: refs } = await git(
      "git",
      ["for-each-ref", "--format=%(refname)"],
      { cwd: checkout.remote },
    );
    const pushed = refs.split("\n").filter((ref) => ref.includes("/attempts/"));
    assert.equal(pushed.length, 1);
    const { stdout: files } = await git(
      "git",
      ["ls-tree", "-r", "--name-only", pushed[0]],
      { cwd: checkout.remote },
    );
    assert.ok(files.split("\n").includes("done.txt"), files);
    assert.ok(!files.includes("chuggy-workspace.json"), files);
    const { stdout: status } = await git(
      "git",
      ["status", "--porcelain", "--ignored"],
      { cwd: join(workspace, "repository") },
    );
    assert.ok(!status.includes("chuggy-workspace.json"), status);
  });
});

test("a failed work attempt whose changes were kept, or that changed nothing, records its work safe", async (t) => {
  for (const commands of [["echo half > half.txt && exit 1"], ["exit 1"]])
    await inCheckout(async (checkout) => {
      const { left } = await recordedAttempt(t, checkout, commands);
      assert.deepEqual(
        left,
        { ...recordedWork(checkout.remote), safe: true },
        commands[0],
      );
    });
});

test("a failed work attempt whose changes could not be kept records nothing safe", async (t) => {
  await inCheckout(async (checkout) => {
    const { left } = await recordedAttempt(
      t,
      checkout,
      ["echo half > half.txt && exit 1"],
      true,
    );
    assert.deepEqual(left, { ...recordedWork(checkout.remote), safe: false });
  });
});

/** A plane serving one attempt `answer` as its task, an input bundle pinning `briefImage`, and that image. */
function imagePlane(answer, remote, base) {
  return servedPlane((route) => {
    switch (route) {
      case "task":
        return answer;
      case "input": {
        const input = inputAnswer(remote, base);
        input.body.references.push(briefImage.reference);
        return input;
      }
      case "inputArtifact":
        return { status: 200, body: briefImage.bytes };
      case "credential":
        return {
          status: 200,
          body: { ...minted, expiresAtMs: 1_900_000_000_000 },
        };
      case "runTurns":
        return { status: 200, body: { turnsRecorded: 0 } };
      case "report":
        return { status: 202, body: { action: "stop" } };
      default:
        return { status: 204 };
    }
  });
}

/**
 * One attempt from an envelope over `plane`, in a temporary directory of its
 * own, its agent `agent` and its credential mounted.
 */
async function imageAttempt(t, plane, directory, agent) {
  const root = await mkdtemp(join(tmpdir(), "chuggy-attempt-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const temporary = join(root, "temporary");
  await mkdir(temporary);
  podHolds(t, { TMPDIR: temporary });
  const providerCredentialFile = join(root, "claude-code");
  await writeFile(providerCredentialFile, `${secret}\n`);
  const served = {
    ...envelope,
    callbackUrl: plane.url,
    providerCredentialFile,
  };
  const { task: answered } = await envelopeTask(served);
  await workerAttempt(envelopeLaunch(served, answered), {
    minted: root,
    write: async () => undefined,
    clone: async () => directory,
    ...(agent === undefined ? {} : { agent }),
  });
  return temporary;
}

/**
 * Catches an attempt that starts its agent without reading the images its
 * bundle pins, or reads them without its own bearer: the wiring from the
 * workspace to the agent's run.
 */
test("an agent's attempt reads the images its bundle pins with its bearer before the agent starts", async (t) => {
  await inCheckout(async ({ remote, directory, base }) => {
    const plane = await imagePlane(
      {
        status: 200,
        body: workTaskAnswerSchema.parse({
          ...fetchedAnswer,
          authority: {
            ...fetchedAnswer.authority,
            credentials: ["forge", claudeAgent.credential],
          },
        }),
      },
      remote,
      base,
    );
    t.after(() => plane.close());
    const { briefs, agent } = await briefedAgent(t);

    const temporary = await imageAttempt(t, plane, directory, agent);

    const reads = plane.asked.filter(({ route }) => route === "inputArtifact");
    assert.deepEqual(reads, [
      { route: "inputArtifact", authorization: `Bearer ${envelope.bearer}` },
    ]);
    const [brief] = await briefs();
    const file = briefedFile(brief, "image/png:one");
    assert.equal(dirname(dirname(file)), temporary);
    assert.deepEqual(await readFile(file), briefImage.bytes);
  });
});

/**
 * Catches an agent's shell not told which job it is in, or told it as the pod
 * held it: what its checks read is what a check stage's would.
 */
test("an agent's shell is told which job it is in", async (t) => {
  podHolds(t, { [workerJobVariables.project]: "the pod's" });
  await inCheckout(async ({ remote, directory, base }) => {
    const plane = await imagePlane(
      {
        status: 200,
        body: workTaskAnswerSchema.parse({
          ...workAnswered,
          taskKind: "Evaluation",
          stage: 0,
          authority: {
            ...fetchedAnswer.authority,
            credentials: ["forge", claudeAgent.credential],
          },
        }),
      },
      remote,
      base,
    );
    t.after(() => plane.close());
    const preparedWith = [];
    const { agent } = await briefedAgent(t);

    await imageAttempt(t, plane, directory, {
      ...agent,
      prepareShell: async (handed) => {
        preparedWith.push(handed);
        return { environment: {}, arguments: [] };
      },
    });

    assert.equal(preparedWith.length, 1);
    assert.deepEqual(
      Object.fromEntries(
        Object.values(workerJobVariables).map((name) => [
          name,
          preparedWith[0][name],
        ]),
      ),
      {
        CHUG_TENANT: "tenant-1",
        CHUG_PROJECT: "project-1",
        CHUG_REPOSITORY: remote,
        CHUG_TICKET: "7",
        CHUG_ATTEMPT: "attempt-1",
        CHUG_STAGE: "Evaluation:1",
      },
    );
  });
});

/** Catches a check stage reading images nothing in it is briefed with. */
test("a commanded attempt never reads the images its bundle pins", async (t) => {
  await inCheckout(async ({ remote, directory, base }) => {
    const plane = await imagePlane(commandedTask(["true"]), remote, base);
    t.after(() => plane.close());

    await imageAttempt(t, plane, directory);

    assert.ok(plane.asked.some(({ route }) => route === "report"));
    assert.ok(!plane.asked.some(({ route }) => route === "inputArtifact"));
  });
});

test("a plane that stops minting mid-attempt fails it rather than pushing with a mount", async () => {
  let mints = 0;
  const { asked } = askedFor(() => {
    mints += 1;
    return mints === 1
      ? { status: 200, ok: true, json: async () => minted }
      : { status: 404, json: async () => ({ reason: "NotMinted" }) };
  });

  const resolved = await workerCredential(asked);

  await assert.rejects(resolved.refresh(), /mints no credential to push with/u);
});

/**
 * The repositories a project binds on the suite's forge: the job's own, one
 * its own names as a submodule, and one the project does not bind. The job's
 * own is named with the word git's username prompt begins with, which the
 * askpass must not read a password prompt naming it as.
 */
const projectRepositories = {
  own: "org/UsernameTools.git",
  lib: "org/lib.git",
  unbound: "org/unbound.git",
};

/** The credential the plane mints the job's own repository where the pod names none, which is a work attempt's push. */
const ownCredential = {
  username: "x-access-token",
  password: "ghs_ownWrite0123456789abcdefghijklmnop",
};

/**
 * A forge holding a project's repositories: its own names the library as a
 * submodule at the forge's ssh address, and the one the project does not
 * bind accepts the job's own credential, so a fallback to it would succeed.
 */
async function projectForge(t) {
  const forge = await forgeServed(t, Object.values(projectRepositories));
  const libHead = await forge.seed(projectRepositories.lib, {
    "lib.txt": "the library\n",
  });
  await forge.seed(projectRepositories.unbound, { "x.txt": "unbound\n" });
  const base = await forge.seed(
    projectRepositories.own,
    {
      "README.md": "# own\n",
      ".gitmodules": `[submodule "lib"]\n\tpath = lib\n\turl = git@127.0.0.1:${projectRepositories.lib}\n`,
    },
    { lib: libHead },
  );
  forge.accept(projectRepositories.own, ownCredential.password);
  forge.accept(projectRepositories.unbound, ownCredential.password);
  return { forge, base };
}

/**
 * A plane serving `answer` as one attempt's task, its input the forge's own
 * repository at `base`. It mints the job's own credential where the pod names
 * no repository; a fresh read of the job's own repository at every ask naming
 * it, which from then on is the only one the forge accepts to read it, leaving
 * the job's own credential the only one that pushes it; a fresh read of the
 * library at every ask naming it, which from then on is the only one the forge
 * accepts for it; and nothing for any other. `reads` is every read of the
 * library it minted and `ownReads` every read of the job's own, in order.
 */
async function readsPlane(forge, answer, base) {
  const reads = [];
  const ownReads = [];
  const expiresAtMs = 1_900_000_000_000;
  const plane = await servedPlane((route, request) => {
    switch (route) {
      case "task":
        return answer;
      case "input":
        return inputAnswer(forge.url(projectRepositories.own), base);
      case "credential": {
        const named = request.body?.repository;
        if (named === undefined)
          return { status: 200, body: { ...ownCredential, expiresAtMs } };
        if (named === forge.url(projectRepositories.own)) {
          const password = `ghs_readOfOwn${String(ownReads.length).padStart(24, "0")}`;
          ownReads.push(password);
          forge.acceptRead(projectRepositories.own, password);
          return {
            status: 200,
            body: { username: "x-access-token", password, expiresAtMs },
          };
        }
        if (named !== forge.url(projectRepositories.lib))
          return { status: 404, body: { reason: "NotMinted" } };
        const password = `ghs_readOfLib${String(reads.length).padStart(24, "0")}`;
        reads.push(password);
        forge.accept(projectRepositories.lib, password);
        return {
          status: 200,
          body: { username: "x-access-token", password, expiresAtMs },
        };
      }
      case "runTurns":
        return { status: 200, body: { turnsRecorded: 0 } };
      case "report":
        return { status: 202, body: { action: "stop" } };
      default:
        return { status: 204 };
    }
  });
  return { ...plane, reads, ownReads };
}

/** Every repository a credential request named, the job's own named by nothing. */
function credentialAsks(plane) {
  return plane.requests
    .filter(({ route }) => route === "credential")
    .map(({ body }) => body?.repository);
}

/** The passwords each repository on the forge was presented, for `service` alone where it names one. */
function presentedTo(forge, name, service) {
  return forge.presented
    .filter(
      (presented) =>
        presented.repository === name &&
        (service === undefined || presented.service === service),
    )
    .map(({ password }) => password);
}

/**
 * The `node_modules` this suite's own imports resolve from: the checkout's, or
 * the runtime's above it where an image runs the suites.
 */
function resolvingModules() {
  const entry = fileURLToPath(
    import.meta.resolve("@chuggy/worker-contract/workerEnvironment"),
  );
  const contract = join("node_modules", "@chuggy", "worker-contract");
  return join(entry.slice(0, entry.lastIndexOf(contract)), "node_modules");
}

/**
 * A copy of the shipped set under `root`, its askpass executable as an image
 * installs it, reading the packages it imports from where this suite does.
 */
async function shippedCore(root) {
  const core = join(root, "core");
  await mkdir(core);
  const { files } = JSON.parse(
    await readFile(join(here, "package.json"), "utf8"),
  );
  for (const file of [...files, "package.json"])
    await copyFile(join(here, file), join(core, file));
  await chmod(join(core, "git-askpass.sh"), 0o555);
  await symlink(resolvingModules(), join(core, "node_modules"));
  return core;
}

/** A directory of the suite's own until `t` ends. */
async function suiteDirectory(t, prefix) {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

/** A pre-commit and a pre-push under `hooks` that each read `lib`, writing what it read under `dumps`. */
async function libReadingHooks(hooks, dumps, lib) {
  await mkdir(hooks);
  for (const hook of ["pre-commit", "pre-push"]) {
    await writeFile(
      join(hooks, hook),
      `#!/bin/sh\ngit ls-remote --exit-code '${lib}' main > '${dumps}/${hook}'\n`,
    );
    await chmod(join(hooks, hook), 0o755);
  }
}

/**
 * The commanded work task a launched attempt reads its project's repositories
 * in: a setup line cloning the library and fetching its own repository, checks
 * fetching its own repository, updating its own submodules and failing to read
 * the repository the project does not bind, and the hooks under `hooks`
 * installed. Its setup line and its checks each write their environment under
 * `dumps`.
 */
function projectReadingTask(forge, dumps, hooks) {
  const lib = forge.url(projectRepositories.lib);
  return {
    status: 200,
    body: workTaskAnswerSchema.parse({
      ...fetchedAnswer,
      worker: {
        mode: {
          type: "Commands",
          commands: [
            "git fetch --quiet origin",
            "git submodule update --init --recursive",
            "test -f lib/lib.txt",
            `! git ls-remote '${forge.url(projectRepositories.unbound)}'`,
            `env > '${dumps}/check.env'`,
          ],
        },
        setup: [
          `git clone --quiet '${lib}' '${dumps}/lib-by-setup'`,
          "git fetch --quiet origin",
          `env > '${dumps}/setup.env'`,
          `git config core.hooksPath '${hooks}'`,
        ],
        files: [],
      },
    }),
  };
}

/**
 * Catches a read kept and presented again after the plane minted another; any
 * credential presented to a repository the plane minted nothing for; the job's
 * own credential presented anywhere but its own push, or anything else
 * presented to that push; and the plane asked for the job's own credential
 * more than once, or before any read of the job's own repository it served.
 */
function assertReadsOnly(forge, plane) {
  const own = projectRepositories.own;
  assert.ok(plane.reads.length >= 2, "the library was never minted again");
  assert.deepEqual(
    [...new Set(presentedTo(forge, projectRepositories.lib))],
    plane.reads,
  );
  assert.ok(plane.ownReads.length >= 3, "its own was read only by its clone");
  assert.deepEqual(
    [...new Set(presentedTo(forge, own, forgeServices.read))],
    plane.ownReads,
  );
  assert.deepEqual(
    [...new Set(presentedTo(forge, own, forgeServices.write))],
    [ownCredential.password],
  );
  assert.deepEqual(presentedTo(forge, projectRepositories.unbound), []);
  const asks = credentialAsks(plane);
  assert.ok(asks.includes(forge.url(projectRepositories.unbound)));
  assert.equal(asks.filter((named) => named === undefined).length, 1);
  assert.ok(
    asks.indexOf(undefined) > asks.lastIndexOf(forge.url(own)),
    "the job's own credential was asked for before a read of its own",
  );
}

/**
 * A work attempt launched as a pool launches its pod reads its project's
 * repositories from a setup line and from its checks, its own and a submodule
 * written at the forge's ssh address among them, and others from the hook its
 * commit runs; and pushes its own with what the plane mints for its task kind,
 * running no hook. Catches a git the attempt runs that cannot reach a
 * repository its project binds, what `assertReadsOnly` catches, the bearer
 * reaching a setup line's or a check's environment, and a push that runs the
 * hook the setup installed for it.
 */
test("a launched work attempt reads every repository its project binds and pushes only its own", async (t) => {
  const { forge, base } = await projectForge(t);
  const root = await suiteDirectory(t, "chuggy-reads-attempt-");
  const dumps = join(root, "dumps");
  const hooks = join(root, "hooks");
  await mkdir(dumps);
  await libReadingHooks(hooks, dumps, forge.url(projectRepositories.lib));
  const plane = await readsPlane(
    forge,
    projectReadingTask(forge, dumps, hooks),
    base,
  );
  t.after(() => plane.close());
  const served = {
    ...envelope,
    callbackUrl: plane.url,
    workspace: join(root, "workspace"),
  };

  const ran = await launched(
    {
      [workerTaskVariable]: JSON.stringify(served),
      HOME: root,
      ...forgeGitIsolated,
    },
    root,
    await shippedCore(root),
  );

  assert.equal(ran.code, 0, ran.stderr);
  assert.equal(
    await readFile(join(dumps, "lib-by-setup", "lib.txt"), "utf8"),
    "the library\n",
  );
  assert.match(
    await readFile(join(dumps, "pre-commit"), "utf8"),
    /^[0-9a-f]{40}\trefs\/heads\/main$/mu,
  );
  await assert.rejects(readFile(join(dumps, "pre-push")), { code: "ENOENT" });
  assert.match(
    await remoteRefs(forge.bare(projectRepositories.own)),
    new RegExp(`\t${ticketBranch(fetchedAnswer)}$`, "mu"),
  );
  assertReadsOnly(forge, plane);
  for (const dump of ["setup.env", "check.env"]) {
    const text = await readFile(join(dumps, dump), "utf8");
    assert.ok(!text.includes(served.bearer), `${dump} holds the bearer`);
    assert.match(text, /^GIT_CONFIG_COUNT=5$/mu, dump);
  }
});

/**
 * Catches a read the attempt was minted for another repository left out of
 * what its push is checked for: a check that writes one into the work has it
 * committed, and the push refuses it by kind, never printing it.
 */
test("a work attempt whose commit carries a read of another repository pushes nothing", async (t) => {
  podHolds(t, forgeGitIsolated);
  const { forge, base } = await projectForge(t);
  const root = await suiteDirectory(t, "chuggy-reads-leak-");
  const lib = forge.url(projectRepositories.lib);
  const plane = await readsPlane(
    forge,
    commandedTask([
      `printf 'url=%s\\n\\n' '${lib}' | git credential fill | sed -n 's/^password=//p' > leaked`,
    ]),
    base,
  );
  t.after(() => plane.close());
  const workspace = await ownCheckout(forge, root);
  const served = { ...envelope, callbackUrl: plane.url };
  const { task: answered } = await envelopeTask(served);

  const failed = await workerAttempt(envelopeLaunch(served, answered), {
    minted: root,
    write: async () => undefined,
    clone: async () => workspace,
  }).then(
    () => new Error("pushed"),
    (error) => error,
  );

  assert.equal(plane.reads.length, 1);
  assert.equal(
    (await readFile(join(workspace, "leaked"), "utf8")).trim(),
    plane.reads[0],
  );
  assert.match(
    failed.message,
    /^commit [0-9a-f]{40} carries a read the plane minted for a repository in a file, so the attempt pushes nothing$/mu,
  );
  assert.ok(!failed.message.includes(plane.reads[0]));
  assert.doesNotMatch(
    await remoteRefs(forge.bare(projectRepositories.own)),
    /ticket/u,
  );
  assert.ok(!plane.asked.some(({ route }) => route === "report"));
});

/** An agent's command that clones the library and fails to read the repository the project does not bind, writing `outcome` where both went as they should. */
const libReadingLine = `git clone --quiet "$1" "$3/lib-by-agent" && ! git ls-remote "$2" 2>/dev/null && echo read > "$3/outcome"`;

/** An agent's command that fetches its own repository and then writes the password git's helpers answer for it to `own-password`. */
const ownReadingLine = `git fetch --quiet "$4" && printf 'url=%s\\n\\n' "$4" | git credential fill | sed -n 's/^password=//p' > "$3/own-password"`;

/**
 * A stand-in for Claude Code under `root` whose one command is `line`, given
 * the library, the repository the project does not bind, `root` and the job's
 * own repository as its arguments, in a shell that first sources what Claude
 * Code's Bash tool does. It writes its process's environment and its shell's
 * under `root`, and fails, so nothing is pushed.
 */
function readingAgent(root, forge, line) {
  const script = [
    `env > "$3/agent.env"`,
    `. "$CLAUDE_ENV_FILE"`,
    `env > "$3/shell.env"`,
    line,
    `printf '{"type":"result","structured_output":{"verdict":"Fail","summary":"read"}}\\n'`,
  ].join("\n");
  return {
    ...claudeAgent,
    executable: "/bin/sh",
    prepareShell: (handed) =>
      prepareClaudeShell(handed, join(root, "claude-shell.sh")),
    invocation: () => [
      "-c",
      script,
      "agent",
      forge.url(projectRepositories.lib),
      forge.url(projectRepositories.unbound),
      root,
      forge.url(projectRepositories.own),
    ],
  };
}

/** A checkout of the forge's own repository under `root`, which an in-process attempt's clone stands in with. */
async function ownCheckout(forge, root) {
  const workspace = join(root, "workspace");
  await git("git", [
    "clone",
    "--quiet",
    forge.bare(projectRepositories.own),
    workspace,
  ]);
  return workspace;
}

/**
 * One work attempt run in this process over the project's forge, its agent
 * the stand-in running `line` and its clone a checkout of the job's own
 * repository; `write` is handed every password the attempt writes where git's
 * askpass reads it.
 */
async function agentReadingAttempt(t, prefix, line, write) {
  const { forge, base } = await projectForge(t);
  const root = await suiteDirectory(t, prefix);
  const temporary = join(root, "temporary");
  await mkdir(temporary);
  const providerCredentialFile = join(root, "claude-code");
  await writeFile(providerCredentialFile, `${secret}\n`);
  const plane = await readsPlane(
    forge,
    {
      status: 200,
      body: workTaskAnswerSchema.parse({
        ...fetchedAnswer,
        authority: {
          ...fetchedAnswer.authority,
          credentials: ["forge", claudeAgent.credential],
        },
      }),
    },
    base,
  );
  t.after(() => plane.close());
  const served = {
    ...envelope,
    callbackUrl: plane.url,
    providerCredentialFile,
  };
  podHolds(t, {
    ...forgeGitIsolated,
    TMPDIR: temporary,
    [workerTaskVariable]: JSON.stringify(served),
  });
  const workspace = await ownCheckout(forge, root);
  const { task: answered } = await envelopeTask(served);

  await workerAttempt(envelopeLaunch(served, answered), {
    minted: root,
    write,
    clone: async () => workspace,
    agent: readingAgent(root, forge, line),
  });
  return { forge, root, plane, served };
}

/**
 * An agent's shell reaches the project's other repositories as a check's
 * does, through what Claude Code's Bash tool sources before each command.
 * Catches an agent's git left without the attempt's configuration, or the
 * agent's process or its shell holding the bearer.
 */
test("an agent's shell reads another repository its project binds, and holds no bearer", async (t) => {
  const { forge, root, plane, served } = await agentReadingAttempt(
    t,
    "chuggy-reads-agent-",
    libReadingLine,
    async () => undefined,
  );

  assert.equal(await readFile(join(root, "outcome"), "utf8"), "read\n");
  assert.deepEqual(
    [...new Set(presentedTo(forge, projectRepositories.lib))],
    plane.reads,
  );
  assert.deepEqual(presentedTo(forge, projectRepositories.unbound), []);
  for (const dump of ["agent.env", "shell.env"]) {
    const text = await readFile(join(root, dump), "utf8");
    assert.ok(!text.includes(served.bearer), `${dump} holds the bearer`);
  }
});

/**
 * An agent's shell reaches the job's own repository as it reaches any other,
 * and git is handed only a read of it until the harness's push, which comes
 * after the agent has exited and which this attempt, failed, never makes.
 * Catches the clone minted what the task kind needs and left where the
 * askpass reads it, an agent's git answered anything but a read of its own
 * repository, and the job's own credential asked for by an attempt that does
 * not push.
 */
test("an agent's git is handed only a read of its own repository, and the clone leaves no write credential on disk", async (t) => {
  const written = [];
  const { forge, root, plane } = await agentReadingAttempt(
    t,
    "chuggy-reads-own-",
    ownReadingLine,
    async (_file, password) => {
      written.push(password);
    },
  );

  const answered = (await readFile(join(root, "own-password"), "utf8")).trim();
  assert.ok(plane.ownReads.includes(answered), "git was answered no read");
  assert.ok(written.length > 0, "the clone wrote nothing");
  for (const password of written)
    assert.ok(plane.ownReads.includes(password), "a write was written");
  const fetched = presentedTo(forge, projectRepositories.own);
  assert.ok(fetched.length > 0, "the agent never fetched its own");
  for (const password of fetched)
    assert.ok(plane.ownReads.includes(password), "a write was presented");
  assert.ok(!credentialAsks(plane).includes(undefined));
});

/**
 * An evaluation whose configuration lists and whose grant names `trackRecord`
 * beside the forge, which no launcher mounted, running `commands` after the
 * setup lines `setup`.
 */
function trackRecordTask(commands, setup = []) {
  return {
    status: 200,
    body: workTaskAnswerSchema.parse({
      ...fetchedAnswer,
      taskKind: "Evaluation",
      authority: {
        ...fetchedAnswer.authority,
        credentials: ["forge", trackRecord.credential],
      },
      credentialsListed: ["forge", trackRecord.credential],
      worker: { mode: { type: "Commands", commands }, setup, files: [] },
    }),
  };
}

/**
 * A job in a container and one on its runner's host each write a held
 * credential where they write the git credential, and ask for every listed
 * name no launcher mounted. Catches the file written anywhere else, readable
 * past the pod's user, or a name mounted asked for.
 */
test("a held credential is written privately in the minted directory, in a container and on a runner's host", async (t) => {
  const plane = await servedPlane(
    (route) => {
      switch (route) {
        case "task":
          return trackRecordTask(["true"]);
        case "input":
          return inputAnswer("repository-1", "0".repeat(40));
        case "credential":
          return { status: 404 };
        default:
          return { status: 204 };
      }
    },
    planes.job,
    trackRecordHeld,
  );
  t.after(() => plane.close());
  const job = {
    [workerTaskVariable]: JSON.stringify({
      ...envelope,
      callbackUrl: plane.url,
    }),
  };
  const container = await suiteDirectory(t, "chuggy-minted-");
  const host = await suiteDirectory(t, "chuggy-host-job-");
  await mkdir(join(host, "minted"));

  for (const [ran, minted] of [
    [await launched(job, container), container],
    [await launched({ ...job, CHUGGY_HOST_JOB: host }), join(host, "minted")],
  ]) {
    assert.equal(ran.code, 1, ran.stderr);
    assert.ok(!ran.stderr.includes(trackRecord.secret), ran.stderr);
    const file = join(minted, "held-track-record");
    assert.equal(await readFile(file, "utf8"), trackRecord.secret);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
  }
  assert.deepEqual(
    plane.requests
      .filter(({ route }) => route === "heldCredentials")
      .map(({ body }) => body),
    [
      { credentials: ["forge", trackRecord.credential] },
      { credentials: ["forge", trackRecord.credential] },
    ],
  );
});

/** A shell line printing the variable `trackRecord` is handed under, and what the file it names holds. */
const printsTrackRecord = `printf "%s|%s" "$${trackRecord.variable}" "$(cat "$${trackRecord.variable}")"`;

/**
 * Catches a held credential's file not reaching a job's setup lines or its
 * commands, reaching them under the pod's own value, or its secret reaching
 * the report a command that printed it fails with.
 */
test("a job's shells are handed a held credential's file over the pod's own value, and its secret is scrubbed from the report", async (t) => {
  podHolds(t, { [trackRecord.variable]: trackRecordRunners });
  const mintedDirectory = await suiteDirectory(t, "chuggy-minted-");
  await inCheckout(async ({ directory, base }) => {
    const plane = await servedPlane(
      (route) => {
        switch (route) {
          case "task":
            return trackRecordTask(
              [`${printsTrackRecord} > told; ${printsTrackRecord}; false`],
              [`${printsTrackRecord} > set-up`],
            );
          case "input":
            return inputAnswer("repository-1", base);
          case "credential":
            return {
              status: 200,
              body: { ...minted, expiresAtMs: 1_900_000_000_000 },
            };
          case "report":
            return { status: 202, body: { action: "stop" } };
          default:
            return { status: 204 };
        }
      },
      planes.job,
      trackRecordHeld,
    );
    try {
      const served = { ...envelope, callbackUrl: plane.url };
      const { task: answered } = await envelopeTask(served);
      await workerAttempt(envelopeLaunch(served, answered), {
        minted: mintedDirectory,
        write: async () => undefined,
        clone: async () => directory,
      });

      const told = `${join(mintedDirectory, "held-track-record")}|${trackRecord.secret}`;
      assert.equal(await readFile(join(directory, "set-up"), "utf8"), told);
      assert.equal(await readFile(join(directory, "told"), "utf8"), told);
      const report = JSON.stringify(
        plane.requests.find(({ route }) => route === "report")?.body,
      );
      assert.ok(!report.includes(trackRecord.secret), report);
      assert.match(report, /\[redacted credential\]/u);
    } finally {
      await plane.close();
    }
  });
});

/**
 * Catches a credential served with an expiry never being refreshed, its
 * refresh set before it is delivered, or a refresh timer outliving the
 * attempt.
 */
test("an attempt sets a held credential's refresh once it is delivered, and clears it when the attempt ends", async (t) => {
  const mintedDirectory = await suiteDirectory(t, "chuggy-minted-");
  const expiresAtMs = 1_900_000_000_000;
  const nowMs = 1_800_000_000_000;
  const timers = [];
  const cleared = [];
  await inCheckout(async ({ directory, base }) => {
    const plane = await servedPlane(
      (route) => {
        switch (route) {
          case "task":
            return trackRecordTask(["true"]);
          case "input":
            return inputAnswer("repository-1", base);
          case "credential":
            return {
              status: 200,
              body: { ...minted, expiresAtMs: 1_900_000_000_000 },
            };
          case "report":
            return { status: 202, body: { action: "stop" } };
          default:
            return { status: 204 };
        }
      },
      planes.job,
      {
        ...trackRecordHeld,
        body: { credentials: [{ ...trackRecord, expiresAtMs }] },
      },
    );
    try {
      const served = { ...envelope, callbackUrl: plane.url };
      const { task: answered } = await envelopeTask(served);
      await workerAttempt(envelopeLaunch(served, answered), {
        minted: mintedDirectory,
        write: async () => undefined,
        clone: async () => directory,
        heldCredentialRefresh: {
          now: () => nowMs,
          setTimeout: (callback, delayMs) => {
            assert.equal(
              plane.requests.filter(({ route }) => route === "heldCredentials")
                .length,
              1,
              "the refresh is set after the first delivery",
            );
            timers.push(delayMs);
            return timers.length;
          },
          clearTimeout: (handle) => cleared.push(handle),
        },
      });
      assert.deepEqual(timers, [
        heldCredentialRefreshDelayMs(expiresAtMs, nowMs),
      ]);
      assert.deepEqual(cleared, [1], "no refresh timer outlives the attempt");
    } finally {
      await plane.close();
    }
  });
});

/**
 * Catches a held credential's file not reaching an agent's shell, for Claude
 * through what its Bash tool sources and for Codex through the table its
 * shell is set, or reaching it under the pod's own value.
 */
test("an agent's shell is handed a held credential's file over the pod's own value, for Claude and for Codex", async (t) => {
  podHolds(t, { [trackRecord.variable]: trackRecordRunners });
  const root = await suiteDirectory(t, "chuggy-held-agent-");
  const file = join(root, "held-track-record");
  const context = {
    task,
    directory: process.cwd(),
    heldCredentials: { [trackRecord.variable]: file },
    agentEnvironment: {},
    evidence: evidenceIdle,
  };
  const ended = (summary) =>
    `printf '{"type":"result","structured_output":{"verdict":"Pass","summary":"%s"}}\\n' ${summary}`;

  const claude = await runWorkerTask({
    ...context,
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: (handed) =>
        prepareClaudeShell(handed, join(root, "claude-shell.sh")),
      invocation: () => [
        "-c",
        `. "$CLAUDE_ENV_FILE"; ${ended(`"$${trackRecord.variable}"`)}`,
      ],
    },
  });
  assert.equal(claude.result.summary, file);

  const argued = [];
  await runWorkerTask({
    ...context,
    agent: {
      ...claudeAgent,
      executable: "/bin/sh",
      prepareShell: codexAgent.prepareShell,
      invocation: (_, prepared) => {
        argued.push(prepared.shellArguments);
        return ["-c", ended("set")];
      },
    },
  });
  assert.equal(argued.length, 1);
  assert.ok(
    argued[0][1].includes(`${trackRecord.variable} = ${JSON.stringify(file)}`),
    argued[0][1],
  );
  assert.ok(!argued[0][1].includes(trackRecordRunners), argued[0][1]);
});

/**
 * Catches a held credential's variable the pod already holds overridden
 * without a word, or the word printing either value.
 */
test("a held credential's variable the pod already holds is overridden, and the log names it and neither value", async (t) => {
  const minted = await suiteDirectory(t, "chuggy-minted-");
  const handedFor = async (environment) => {
    const warned = [];
    const handed = await workerHeldCredentials({
      task: { ...task, authority: { credentials: [trackRecord.credential] } },
      bearer: envelope.bearer,
      credentialFiles: {},
      minted,
      keepSecret: () => undefined,
      request: async () => ({ json: async () => trackRecordHeld.body }),
      environment,
      warn: (text) => warned.push(text),
    });
    return { handed, warned };
  };
  const file = join(minted, "held-track-record");

  const over = await handedFor({ [trackRecord.variable]: trackRecordRunners });
  assert.deepEqual(over.handed, { [trackRecord.variable]: file });
  assert.equal(over.warned.length, 1);
  assert.ok(over.warned[0].includes(trackRecord.variable), over.warned[0]);
  for (const value of [trackRecordRunners, trackRecord.secret, file])
    assert.ok(!over.warned[0].includes(value), over.warned[0]);

  assert.deepEqual(await handedFor({}), {
    handed: { [trackRecord.variable]: file },
    warned: [],
  });
});

/** Catches a credential the plane names absent failing the attempt, or kept from the attempt's log. */
test("to a plane before RunCredentialAbsent, a held credential named absent is logged, and fails nothing", async (t) => {
  const minted = await suiteDirectory(t, "chuggy-minted-");
  const warned = [];
  const handed = await workerHeldCredentials({
    task: { ...task, authority: { credentials: [trackRecord.credential] } },
    bearer: envelope.bearer,
    credentialFiles: {},
    minted,
    keepSecret: () => undefined,
    request: async () => ({
      headers: new Map([[workerContractHeader, releaseBeforeCredentialAbsent]]),
      json: async () => ({
        credentials: [],
        absent: [{ credential: trackRecord.credential, reason: "NotHeld" }],
      }),
    }),
    environment: {},
    warn: (text) => warned.push(text),
  });

  assert.deepEqual(handed, {});
  assert.equal(warned.length, 1);
  assert.ok(warned[0].includes(trackRecord.credential), warned[0]);
  assert.ok(warned[0].includes("NotHeld"), warned[0]);
});

/**
 * Catches a name the configuration lists beyond the grant left unasked, a
 * mounted name asked, or a task from before listed names asking anything but
 * its granted ones.
 */
test("the names asked are those the task lists, its granted ones where it lists none, less those mounted", async () => {
  const asked = [];
  const request = async (_task, _bearer, _path, init) => {
    asked.push(JSON.parse(init.body).credentials);
    return {
      headers: new Map([[workerContractHeader, workerContractRelease]]),
      json: async () => ({ credentials: [], absent: [] }),
    };
  };
  const authority = { credentials: ["claude-code", "forge"] };
  for (const listed of [
    { credentialsListed: ["claude-code", "forge", "registry"] },
    {},
  ])
    await workerHeldCredentials({
      task: { ...task, authority, ...listed },
      bearer: envelope.bearer,
      credentialFiles: { "claude-code": "/c" },
      minted: "/m",
      keepSecret: () => undefined,
      request,
      environment: {},
    });

  assert.deepEqual(asked, [["forge", "registry"], ["forge"]]);
});

/**
 * Catches a listed credential not delivered letting the attempt clone or run,
 * ended under any label but its own, or ended without the credential and why.
 */
test("a listed credential the plane does not deliver ends the attempt as RunCredentialAbsent, naming it, before the clone", async (t) => {
  const absent = { credential: trackRecord.credential, reason: "NotHeld" };
  const plane = await servedPlane(
    (route) => (route === "task" ? trackRecordTask(["true"]) : { status: 204 }),
    planes.job,
    { status: 200, body: { credentials: [], absent: [absent] } },
  );
  t.after(() => plane.close());
  const minted = await suiteDirectory(t, "chuggy-minted-");

  const ran = await launched(
    {
      [workerTaskVariable]: JSON.stringify({
        ...envelope,
        callbackUrl: plane.url,
      }),
    },
    minted,
  );

  assert.equal(ran.code, 1, ran.stderr);
  assert.ok(ran.stderr.includes(trackRecord.credential), ran.stderr);
  assert.deepEqual(planeBodies(plane, "runEnded"), [
    { evidence: "RunCredentialAbsent", absent },
  ]);
  const routes = plane.requests.map(({ route }) => route);
  assert.ok(!routes.includes("input"), routes.join());
  assert.ok(!routes.includes("credential"), routes.join());
});

/**
 * Catches a credential served as a bundle reaching a job's shells as anything
 * but its variables: a Path variable as the path its file was written at, and
 * a Value variable as its value with that path filled in.
 */
test("a held credential served as a bundle reaches a job's shells as its variables", async (t) => {
  const minted = await suiteDirectory(t, "chuggy-minted-");
  const bundle = {
    credential: "forge",
    files: [
      {
        file: "token",
        content: { kind: "Secret", secret: "forge-0123456789" },
      },
    ],
    variables: [
      { kind: "Path", variable: "FORGE_TOKEN_FILE", file: "token" },
      {
        kind: "Value",
        variable: "FORGE_ARGUMENTS",
        value: `--token=${heldCredentialFilePlaceholder("token")}`,
      },
    ],
  };
  const kept = [];
  const handed = await workerHeldCredentials({
    task: { ...task, authority: { credentials: ["forge"] } },
    bearer: envelope.bearer,
    credentialFiles: {},
    minted,
    keepSecret: (secret) => kept.push(secret),
    request: async () => ({
      headers: new Map([[workerContractHeader, workerContractRelease]]),
      json: async () => ({ credentials: [bundle] }),
    }),
    environment: {},
  });

  const token = join(minted, "held-forge", "token");
  assert.deepEqual(kept, [
    { kind: "a credential the plane holds", value: "forge-0123456789" },
  ]);
  assert.equal(await readFile(token, "utf8"), "forge-0123456789");
  const shells = workerShellEnvironment({}, { heldCredentials: handed });
  assert.equal(shells.FORGE_TOKEN_FILE, token);
  assert.equal(shells.FORGE_ARGUMENTS, `--token=${token}`);
});

/**
 * Catches an attempt run on without the credential its grant names where the
 * plane refused to say whether it holds it or was away past the retries.
 */
test("an attempt whose held credentials the plane refuses, or is away for past the retries, fails before it clones", async (t) => {
  for (const status of [400, 401, 409, 503]) {
    const plane = planeFetch(planes.job, (route) => {
      switch (route) {
        case "task":
          return trackRecordTask(["true"]);
        case "heldCredentials":
          return { status };
        default:
          return { status: 204 };
      }
    });
    const request = overPlane(workerRequest, plane.fetch);
    const { task: answered } = await envelopeTask(envelope, request);
    const minted = await suiteDirectory(t, "chuggy-minted-");

    await assert.rejects(
      workerAttempt(envelopeLaunch(envelope, answered), {
        minted,
        request,
        clone: async () => {
          throw new Error("cloned");
        },
      }),
      (failure) => failure.message.includes(`answered ${String(status)}`),
      String(status),
    );
    assert.ok(
      !plane.asked.some(({ route }) => route === "input"),
      String(status),
    );
    assert.deepEqual(await readdir(minted), [], String(status));
  }
});

/** The verdict frame of a run that finished, in the conversation the limit left. */
function verdictFrame(verdict = "Pass") {
  return {
    type: "result",
    subtype: "success",
    session_id: limitSession,
    num_turns: 2,
    total_cost_usd: 2.5,
    usage: { input_tokens: 1, output_tokens: 2 },
    structured_output: { verdict, summary: "ended" },
  };
}

/** A process that wrote `file` in the tree and was stopped by the limit. */
function limitRun(file = "half.txt") {
  return { work: `echo half > ${file}`, frames: limitFrames, exit: 1 };
}

/** A process that wrote `file` in the tree and gave `verdict`. */
function verdictRun(file = "done.txt", verdict = "Pass") {
  return { work: `echo done > ${file}`, frames: [verdictFrame(verdict)] };
}

/** A process that wrote `file` and ended the way the real revoked token did. */
function revokedRun(file = "half.txt") {
  return {
    work: `echo half > ${file}`,
    frames: [
      {
        type: "result",
        subtype: "success",
        is_error: true,
        result: revokedSentence,
        session_id: limitSession,
      },
    ],
    exit: 1,
  };
}

/** The source of `standInRuntime`'s executable, its runs and its records under `root`. */
function standInRuntimeScript(root) {
  return `#!${process.execPath}
const { execSync, spawn } = require("node:child_process");
const { appendFileSync, readFileSync } = require("node:fs");
const { createInterface } = require("node:readline");
const root = ${JSON.stringify(root)};
const log = readFileSync(root + "/started", "utf8");
const at = log === "" ? 0 : log.trimEnd().split("\\n").length;
const run = JSON.parse(readFileSync(root + "/runs.json", "utf8"))[at];
const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const answer = (request) =>
  process.stdout.write(
    JSON.stringify({
      type: "control_response",
      response:
        run.context === undefined
          ? { subtype: "error", request_id: request.request_id, error: "none" }
          : { subtype: "success", request_id: request.request_id, response: run.context },
    }) + "\\n",
  );
(async () => {
  const first = process.argv.includes("--input-format")
    ? await input.next()
    : { done: true };
  appendFileSync(
    root + "/started",
    JSON.stringify({
      pid: process.pid,
      argv: process.argv.slice(2),
      ...(first.done ? {} : { brief: JSON.parse(first.value).message.content }),
    }) + "\\n",
  );
  if (run.work !== undefined) execSync(run.work, { stdio: "ignore" });
  if (run.holder !== undefined)
    spawn("sh", ["-c", run.holder], { stdio: ["ignore", "inherit", "ignore"] }).unref();
  for (const frame of run.frames)
    process.stdout.write(
      (typeof frame === "string" ? frame : JSON.stringify(frame)) + "\\n",
    );
  if (run.linger === true) {
    setTimeout(() => undefined, 300000);
    return;
  }
  if (!first.done && run.frames.some((frame) => frame?.type === "result")) {
    for (let line = await input.next(); !line.done; line = await input.next()) {
      const message = JSON.parse(line.value);
      appendFileSync(root + "/asked", JSON.stringify(message) + "\\n");
      if (message.type === "control_request" && run.silent !== true)
        answer(message);
    }
    appendFileSync(root + "/closed", String(at) + "\\n");
  }
  process.stdin.destroy();
  process.exitCode = run.exit ?? 0;
})();
`;
}

/**
 * A stand-in for the runtime: an executable that, each time it is started,
 * records its pid, its argv and, started to read its input as Claude Code's
 * stream, the brief its stdin opens with, runs that
 * start's `work` in the workspace, writes that start's `frames`, stays alive
 * where told to `linger`, and exits as told. As Claude Code does, a start that
 * wrote a result answers each control request on its stdin, with that start's
 * `context` where it has one, nothing where it is `silent`, and an error
 * otherwise, and exits only once
 * its stdin closes, which it records. A start past the last of `runs` fails, so
 * a run started once too often does not pass for one that was not. It is found
 * as `name`.
 */
async function standInRuntime(t, runs, name = "claude") {
  const root = await suiteDirectory(t, "chuggy-stand-in-");
  const executable = join(root, name);
  const started = join(root, "started");
  await writeFile(started, "");
  await writeFile(join(root, "runs.json"), JSON.stringify(runs));
  await writeFile(executable, standInRuntimeScript(root));
  await chmod(executable, 0o755);
  const lines = async (file) =>
    (await readFile(join(root, file), "utf8").catch(() => ""))
      .split("\n")
      .filter((line) => line !== "");
  return {
    directory: root,
    executable,
    starts: async () =>
      (await lines("started")).map((line) => JSON.parse(line)),
    /** Every message a start that wrote a result read after its brief. */
    asked: async () => (await lines("asked")).map((line) => JSON.parse(line)),
    /** Each start that saw its stdin close after its result. */
    closed: async () => (await lines("closed")).map(Number),
  };
}

/** A plane serving one attempt of `answer` at `base` of `remote`. */
function standInPlane(
  answer,
  remote,
  base,
  reported = { status: 202, body: { action: "stop" } },
) {
  return servedPlane((route, asked) => {
    switch (route) {
      case "task":
        return { status: 200, body: workTaskAnswerSchema.parse(answer) };
      case "input":
        return inputAnswer(remote, base);
      case "credential":
        return {
          status: 200,
          body: {
            ...minted,
            password:
              asked?.body?.repository === undefined ? pushToken : readToken,
            expiresAtMs: 1_900_000_000_000,
          },
        };
      case "runTurns":
        return { status: 200, body: { turnsRecorded: 0 } };
      case "report":
        return reported;
      default:
        return { status: 204 };
    }
  });
}

/** A work task whose agent reads its credential, as a real one does, over `fields`, naming no `handoffPaths`, which only a command evaluation is sent. */
function agentAnswer(fields = {}) {
  const answer = { ...fetchedAnswer };
  delete answer.handoffPaths;
  return {
    ...answer,
    ...fields,
    authority: {
      ...fetchedAnswer.authority,
      credentials: ["forge", claudeAgent.credential],
    },
  };
}

/** When a run the limit stopped before it reopens is at. */
const limitStoppedMs = limitResetsAtSecs * 1_000 - 1_200_000;

/** How long that run waits, up to a margin past the reset. */
const limitWaitMs = 1_200_000 + runHoldMarginMs;

/** Time enough for that wait and the reserve. */
const limitFitsSecs = 7_200;

/** How long the paused clock says this process had already run. */
const limitUptimeSecs = 600;

/**
 * `run` in a home and a temporary directory of its own, where an agent's
 * prepared shell lands, so no attempt finds another's and none writes in the
 * home of whoever is running the suite.
 */
async function withOwnDirectories(t, run) {
  const directory = await suiteDirectory(t, "chuggy-own-");
  const saved = { HOME: process.env["HOME"], TMPDIR: process.env["TMPDIR"] };
  process.env["HOME"] = directory;
  process.env["TMPDIR"] = directory;
  try {
    return await run();
  } finally {
    for (const [name, value] of Object.entries(saved))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
}

/**
 * One attempt cloned from `checkout`'s remote for real, on a paused clock,
 * running `runs` through the real Claude agent with only its executable a
 * stand-in, and an envelope bound of `timeoutSecsMax`. What it failed with, if
 * it did, comes back as `failure`.
 */
async function standInAttempt(
  t,
  { remote, base },
  runs,
  { answer = agentAnswer(), timeoutSecsMax = limitFitsSecs, ...seams } = {},
) {
  const root = await suiteDirectory(t, "chuggy-attempt-");
  const providerCredentialFile = join(root, "claude-code");
  await writeFile(providerCredentialFile, `${secret}\n`);
  const plane = await standInPlane(answer, remote, base, seams.reported);
  t.after(() => plane.close());
  const runtime = await standInRuntime(
    t,
    typeof runs === "function" ? runs(root) : runs,
  );
  const clock = pausedClock(limitStoppedMs);
  const prepared = { times: 0 };
  const agent = {
    ...claudeAgent,
    executable: runtime.executable,
    prepareShell: (...handed) => {
      prepared.times += 1;
      return claudeAgent.prepareShell(...handed);
    },
    ...seams.agent,
  };
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const served = {
    ...envelope,
    callbackUrl: plane.url,
    providerCredentialFile,
    workspace,
    timeoutSecsMax,
  };
  const { task: answered } = await envelopeTask(served);
  const failure = await withOwnDirectories(t, () =>
    workerAttempt(envelopeLaunch(served, answered), {
      minted: root,
      write: seams.write ?? (async () => undefined),
      ...(seams.request === undefined ? {} : { request: seams.request }),
      agent,
      ...(seams.asideCapMs === undefined
        ? {}
        : { asideCapMs: seams.asideCapMs }),
      clock: {
        now: seams.now?.(clock, plane) ?? clock.now,
        wait: seams.wait?.(clock) ?? clock.wait,
        uptimeSecs: () => seams.uptimeSecs ?? limitUptimeSecs,
      },
    }).then(
      () => undefined,
      (raised) => raised,
    ),
  );
  return { failure, plane, runtime, clock, prepared, workspace };
}

/** The same remote with `base` as its main, as a real target is. */
async function targetPushed({ remote, directory, base }) {
  await git("git", ["push", remote, `${base}:refs/heads/main`], {
    cwd: directory,
  });
}

/** What the remote's `path` holds at `reference`, or nothing where it holds none. */
async function remoteFile(remote, reference, path) {
  return git("git", ["show", `${reference}:${path}`], { cwd: remote }).then(
    ({ stdout }) => stdout,
    () => undefined,
  );
}

/** The bodies of every request `route` was asked, in order. */
function planeBodies(plane, route) {
  return plane.requests
    .filter((request) => request.route === route)
    .map(({ body }) => body);
}

/** The transcript as the plane was sent it. */
function transcriptSent(plane) {
  return planeBodies(plane, "runTranscript")
    .map((body) => Buffer.from(body).toString("utf8"))
    .join("");
}

const checkpointRef = ticketCheckpoint(fetchedAnswer);

/** What the plane mints an attempt for what its task kind needs, and for a read. */
const pushToken = "ghs_push0123456789abcdefghijklmnop";
const readToken = "ghs_read0123456789abcdefghijklmnop";

/**
 * Catches a run that reached no verdict losing what it did, the error text
 * naming no place to find it, and a keep that changes the failure into a step's
 * label: a run with no verdict is reported with the label it always was.
 */
test("a work run that ends without a verdict leaves its work on the ticket's checkpoint, its text says where, and its workspace record says its work is safe", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, workspace } = await standInAttempt(t, checkout, [
      revokedRun(),
    ]);

    assert.equal(workspaceRecordIn(workspace).safe, true);
    assert.ok(!(failure instanceof RunStepFailure), String(failure));
    const { stdout: commit } = await git("git", ["rev-parse", checkpointRef], {
      cwd: checkout.remote,
    });
    assert.equal(
      failure.message,
      [
        "Claude Code exited 1",
        revokedSentence,
        `The run's work is kept on ${checkpointRef} at ${commit.trim()}.`,
      ].join("\n"),
    );
    assert.equal(
      await remoteFile(checkout.remote, checkpointRef, "half.txt"),
      "half\n",
    );
    assert.ok(!(await remoteRefs(checkout.remote)).includes("/attempts/"));
  });
});

test("a run that exited clean with no verdict leaves its work too, and says what the runtime said", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure } = await standInAttempt(t, checkout, [
      { ...revokedRun(), exit: 0 },
    ]);

    assert.match(
      failure.message,
      /^Claude Code returned no structured verdict$/mu,
    );
    assert.ok(failure.message.includes(revokedSentence));
    assert.equal(
      await remoteFile(checkout.remote, checkpointRef, "half.txt"),
      "half\n",
    );
  });
});

/**
 * A stream that cannot be read stops its process. Catches a checkpoint taken
 * while an agent is still writing to the tree, and a process outliving its
 * attempt.
 */
test(
  "a run whose stream cannot be read is stopped before its work is kept",
  { timeout: 30_000 },
  async (t) => {
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);

      const { failure, runtime } = await standInAttempt(t, checkout, [
        { work: "echo half > half.txt", frames: ["not a frame"], linger: true },
      ]);

      assert.match(failure.message, /emitted invalid streaming JSON/u);
      assert.equal(
        await remoteFile(checkout.remote, checkpointRef, "half.txt"),
        "half\n",
      );
      const [{ pid }] = await runtime.starts();
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    });
  },
);

/** `script` installed as the remote's `hook`, which is how a forge's own checks refuse a push. */
async function remoteRefuses(remote, hook, script) {
  const file = join(remote, "hooks", hook);
  await writeFile(file, `#!/bin/sh\n${script}\n`);
  await chmod(file, 0o755);
}

/** What a remote's hook runs to say `bytes` of nothing, in lines. */
function remoteSays(bytes) {
  return `head -c ${String(bytes)} /dev/zero | tr '\\0' x | fold -w 500 >&2`;
}

/** Catches a failure to keep that masks why the run ended, or moves its label to the push's. */
test("a run whose work could not be kept still ends as it ended, says so, and records nothing safe", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await remoteRefuses(checkout.remote, "pre-receive", "exit 1");

    const { failure, workspace } = await standInAttempt(t, checkout, [
      revokedRun(),
    ]);

    assert.equal(workspaceRecordIn(workspace).safe, false);
    assert.ok(!(failure instanceof RunStepFailure), String(failure));
    assert.match(failure.message, /^Claude Code exited 1$/mu);
    assert.ok(failure.message.includes(revokedSentence));
    assert.match(failure.message, /^The run's work could not be kept: /mu);
  });
});

test("a run that changed nothing keeps nothing, its text says so, and its workspace record says its work is safe", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, workspace } = await standInAttempt(t, checkout, [
      { frames: [], exit: 1 },
    ]);

    assert.equal(workspaceRecordIn(workspace).safe, true);
    assert.equal(
      failure.message,
      "Claude Code exited 1\nThe run changed nothing, so nothing is kept.",
    );
    assert.ok(!(await remoteRefs(checkout.remote)).includes("checkpoint"));
  });
});

/**
 * The next attempt is a fresh clone, so this is the whole of the claim. Catches
 * a clone that never sees the branch, a briefing that does not say the tree
 * holds someone else's work, and a candidate without what the first run did.
 */
test("the next work attempt starts from what the last left, and is told", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun("half.txt")]);
    const seen = await suiteDirectory(t, "chuggy-seen-");
    const next = verdictRun("done.txt");

    const { failure, plane, runtime } = await standInAttempt(t, checkout, [
      {
        ...next,
        work: `git status --porcelain=v1 > '${seen}/status'; git rev-parse HEAD > '${seen}/head'; ${next.work}`,
      },
    ]);

    assert.equal(failure, undefined, String(failure));
    const [{ brief }] = await runtime.starts();
    assert.match(brief, /## Unfinished work from an earlier attempt/u);
    assert.equal(await readFile(join(seen, "status"), "utf8"), "?? half.txt\n");
    assert.equal(
      await readFile(join(seen, "head"), "utf8"),
      `${checkout.base}\n`,
    );
    const [{ source }] = planeBodies(plane, "report");
    assert.equal(
      await remoteFile(checkout.remote, source.commit, "half.txt"),
      "half\n",
    );
    assert.equal(
      await remoteFile(checkout.remote, source.commit, "done.txt"),
      "done\n",
    );
  });
});

test("an attempt with nothing to start from is told nothing of it", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { runtime } = await standInAttempt(t, checkout, [verdictRun()]);

    const [{ brief }] = await runtime.starts();
    assert.ok(!brief.includes("Unfinished work"));
  });
});

/** A commit with no parent is no checkpoint this core made, and undoing it fails. */
test("a checkpoint that cannot be restored leaves the attempt to run from its base", async (t) => {
  await inCheckout(async (checkout) => {
    const { directory, remote } = checkout;
    await targetPushed(checkout);
    const { stdout: tree } = await git("git", ["rev-parse", "HEAD^{tree}"], {
      cwd: directory,
    });
    const { stdout: orphan } = await git(
      "git",
      [...author, "commit-tree", tree.trim(), "-m", "no parent"],
      { cwd: directory },
    );
    await git("git", ["push", remote, `${orphan.trim()}:${checkpointRef}`], {
      cwd: directory,
    });

    const { failure, runtime } = await standInAttempt(t, checkout, [
      verdictRun(),
    ]);

    assert.equal(failure, undefined, String(failure));
    const [{ brief }] = await runtime.starts();
    assert.ok(!brief.includes("Unfinished work"));
  });
});

/** An evaluator reads the candidate it was given, and has no work of its own to keep. */
test("an evaluation neither restores a checkpoint nor leaves one", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);
    const { stdout: before } = await git("git", ["rev-parse", checkpointRef], {
      cwd: checkout.remote,
    });
    const evaluation = agentAnswer({ taskKind: "Evaluation", stage: 1 });

    const { failure, runtime } = await standInAttempt(
      t,
      checkout,
      [revokedRun("evaluator.txt")],
      { answer: evaluation },
    );

    assert.match(failure.message, /^Claude Code exited 1$/mu);
    assert.ok(!failure.message.includes("kept"));
    const [{ brief }] = await runtime.starts();
    assert.ok(!brief.includes("Unfinished work"));
    const { stdout: after } = await git("git", ["rev-parse", checkpointRef], {
      cwd: checkout.remote,
    });
    assert.equal(after, before);
  });
});

/**
 * Exhausted credits through the real path, beside a window that would
 * otherwise be waited out. Catches the run held for a reset that cannot bring
 * its credits back, ended under another label, or ended with a text naming no
 * credential.
 */
test(
  "a Claude run whose credits ran out is not held, ends RunCreditsExhausted, and its text names the credential",
  { timeout: 60_000 },
  async (t) => {
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const reopenedSecs = Math.floor(Date.now() / 1_000) - 120;
      const rejected = {
        ...limitRejected,
        rate_limit_info: {
          ...limitRejected.rate_limit_info,
          resetsAt: reopenedSecs,
        },
      };
      const carried = envelopeCarried({ timeoutSecsMax: limitFitsSecs });

      const { ran, plane, runtime } = await launchedStandIn(
        t,
        checkout,
        [
          { ...limitRun(), frames: [rejected, creditsRefused, creditsResult] },
          verdictRun(),
        ],
        async (given) => ({
          ...(await carried(given)),
          CHUG_WORKER_CREDENTIAL_NAME: "max-1",
        }),
      );

      assert.equal(ran.code, 1, ran.stderr);
      assert.equal((await runtime.starts()).length, 1);
      assert.deepEqual(planeBodies(plane, "runEnded"), [
        { evidence: "RunCreditsExhausted" },
      ]);
      assert.ok(!ran.stderr.includes("chuggy_run_held"));
      const [uploaded] = planeBodies(plane, "artifact");
      assert.deepEqual(
        Buffer.from(uploaded).toString("utf8").split("\n").slice(0, 3),
        [
          "Claude Code exited 1",
          creditsResult.result,
          "The credits of the credential max-1 are exhausted, so the run was not held.",
        ],
      );
    });
  },
);

/**
 * The whole of a hold through the real path. Catches a run not held, a second
 * `prepareClaudeShell`, which refuses a file that is already there, a resume
 * with no session or with the briefing again, a wait for the wrong length, no
 * line in the transcript, and work not kept before the wait, which is the point
 * of keeping it then: the wait is when a deadline or a restart can land.
 */
test("a run the limit stopped waits it out, its work kept first, and carries on in its conversation", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const atWait = {};

    const { failure, plane, runtime, clock, prepared } = await standInAttempt(
      t,
      checkout,
      [limitRun("half.txt"), verdictRun("done.txt")],
      {
        wait: (clock) => async (milliseconds) => {
          atWait.kept = await remoteFile(
            checkout.remote,
            checkpointRef,
            "half.txt",
          );
          return clock.wait(milliseconds);
        },
      },
    );

    assert.equal(failure, undefined, String(failure));
    assert.equal(atWait.kept, "half\n");
    assert.deepEqual(clock.pauses, [limitWaitMs]);
    assert.equal(prepared.times, 1);
    const [first, second] = await runtime.starts();
    assert.equal(first.argv.indexOf("--resume"), -1);
    assert.deepEqual(second.argv, [...first.argv, "--resume", limitSession]);
    assert.match(first.brief, /^## Your role\nImplement one task/u);
    assert.match(second.brief, /has reset/u);
    assert.deepEqual(await runtime.closed(), [0, 1]);
    const held = transcriptSent(plane)
      .split("\n")
      .filter((line) => line.includes("chuggy_run_held"))
      .map((line) => JSON.parse(line));
    assert.deepEqual(held, [
      {
        type: "chuggy_run_held",
        until: new Date(limitStoppedMs + limitWaitMs).toISOString(),
        window: "five_hour",
      },
    ]);
    const [{ verdict, source }] = planeBodies(plane, "report");
    assert.equal(verdict, "Pass");
    assert.equal(
      await remoteFile(checkout.remote, source.commit, "half.txt"),
      "half\n",
    );
    assert.equal(
      await remoteFile(checkout.remote, source.commit, "done.txt"),
      "done\n",
    );
  });
});

/** Catches a run charged only for the process that finished it, since each result overwrites the one before. */
test("a held run's totals are of both its processes", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { plane } = await standInAttempt(t, checkout, [
      limitRun(),
      verdictRun(),
    ]);

    const [totals] = planeBodies(plane, "runTotals");
    assert.equal(totals.turns, limitResult.num_turns + 2);
    assert.equal(totals.costUsdMicros, 2_500_000);
    assert.deepEqual(
      totals.usage,
      limitUsage(Math.floor(limitStoppedMs / 1_000)),
    );
  });
});

/** What `limitRejected`'s windows read as, seen at `observedAt`. */
function limitUsage(observedAt) {
  return Object.fromEntries(
    Object.entries(limitRejected.rate_limit_info.unifiedWindows).map(
      ([window, reading]) => [window, { ...reading, observedAt }],
    ),
  );
}

/** Catches a resumed process uploading its configuration again, which the plane refuses: `captured` lived for one read of the stream. */
test("a held run's configuration is uploaded once", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const init = { type: "system", subtype: "init", session_id: limitSession };

    const { failure, plane } = await standInAttempt(t, checkout, [
      { ...limitRun(), frames: [init, ...limitFrames] },
      { ...verdictRun(), frames: [init, verdictFrame()] },
    ]);

    assert.equal(failure, undefined, String(failure));
    assert.equal(planeBodies(plane, "runConfiguration").length, 1);
  });
});

/** A compaction as Claude Code's stream marks one. */
const compactFrame = {
  type: "system",
  subtype: "compact_boundary",
  compact_metadata: {
    trigger: "auto",
    pre_tokens: 167_000,
    post_tokens: 9_000,
  },
};

/**
 * Catches a run whose window is read at none of its start, its compaction or
 * its end, a reading asked for in more than summary, its brief kept nowhere
 * now its argv does not carry it, or a stdin left open past the result, which
 * Claude Code waits on.
 */
test("a Claude run's window is read at its start, after a compaction and at its end, and its stdin closes after its result", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const init = { type: "system", subtype: "init", session_id: limitSession };

    const { failure, plane, runtime } = await standInAttempt(t, checkout, [
      {
        ...verdictRun(),
        frames: [init, compactFrame, verdictFrame()],
        context: contextUsage,
      },
    ]);

    assert.equal(failure, undefined, String(failure));
    const readings = planeBodies(plane, "runContext").flatMap(
      (body) => body.readings,
    );
    const window = contextWindow(contextUsage, (text) => text);
    assert.deepEqual(readings, [
      { ordinal: 1, afterTurn: 0, cause: "Start", window },
      {
        ordinal: 2,
        afterTurn: 0,
        cause: "Compaction",
        compaction: {
          trigger: "Auto",
          tokensBefore: 167_000,
          tokensAfter: 9_000,
        },
        window,
      },
      { ordinal: 3, afterTurn: 0, cause: "End", window },
    ]);
    assert.ok(workerRunContextSchema.safeParse({ readings }).success);
    const asked = await runtime.asked();
    assert.equal(asked.length, 3);
    for (const { type, request } of asked) {
      assert.equal(type, "control_request");
      assert.deepEqual(request, {
        subtype: "get_context_usage",
        detail: "summary",
      });
    }
    assert.deepEqual(await runtime.closed(), [0]);
    const [configuration] = planeBodies(plane, "runConfiguration").map((body) =>
      JSON.parse(Buffer.from(body).toString("utf8")),
    );
    const [{ brief }] = await runtime.starts();
    assert.equal(configuration.brief, brief);
    assert.ok(!configuration.argv.includes(brief));
    assert.ok(!transcriptSent(plane).includes("control_"));
  });
});

/**
 * Catches a run held on a reading its runtime never answers. The bound is
 * waited out on a pause that ends at once, so what is proved is that the run
 * goes on when it ends, and the bound's length is `claudeControlWaitMs`.
 */
test("a reading the runtime never answers does not hold the run past its bound", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const init = { type: "system", subtype: "init", session_id: limitSession };
    const asked = [];

    const { failure, plane, runtime } = await standInAttempt(
      t,
      checkout,
      [{ ...verdictRun(), frames: [init, verdictFrame()], silent: true }],
      {
        agent: {
          channel: (input, given) =>
            claudeControlChannel(input, {
              ...given,
              pause: async (milliseconds) => {
                asked.push(milliseconds);
              },
            }),
        },
      },
    );

    assert.equal(failure, undefined, String(failure));
    assert.deepEqual(asked, [claudeControlWaitMs, claudeControlWaitMs]);
    assert.deepEqual(planeBodies(plane, "runContext"), []);
    assert.deepEqual(await runtime.closed(), [0]);
    assert.equal(planeBodies(plane, "report")[0]?.verdict, "Pass");
  });
});

/** Catches a permission prompt or a hook callback left unanswered, which a run would wait on with its stdin open. */
test("a control request the runtime sends a run is answered with an error", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const prompt = {
      type: "control_request",
      request_id: "cli-1",
      request: { subtype: "can_use_tool", tool_name: "Bash", input: {} },
    };

    const { failure, runtime } = await standInAttempt(t, checkout, [
      { ...verdictRun(), frames: [prompt, verdictFrame()] },
    ]);

    assert.equal(failure, undefined, String(failure));
    const answers = (await runtime.asked()).filter(
      ({ type }) => type === "control_response",
    );
    assert.deepEqual(answers, [
      {
        type: "control_response",
        response: {
          subtype: "error",
          request_id: "cli-1",
          error: claudeControlRefusal,
        },
      },
    ]);
  });
});

/**
 * A process past its hold that fails for a reason of its own is that failure.
 * Catches `refused` staying sticky across the resume, which would hold it again
 * for a limit that was over.
 */
test("a resumed process that fails for its own reason is not held for the limit it came back from", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, runtime, clock } = await standInAttempt(t, checkout, [
      limitRun(),
      revokedRun("second.txt"),
    ]);

    assert.equal((await runtime.starts()).length, 2);
    assert.equal(clock.pauses.length, 1);
    assert.match(failure.message, /^Claude Code exited 1$/mu);
    assert.ok(!failure.message.includes("not held"));
  });
});

/** Catches a run given up on after one hold, and an account refusing for ever keeping a slot for ever. */
test("a run the limit keeps stopping is held a bounded number of times", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const runs = Array.from({ length: runHoldsMax + 1 }, () => limitRun());

    const { failure, runtime, clock } = await standInAttempt(t, checkout, runs);

    assert.equal((await runtime.starts()).length, runHoldsMax + 1);
    assert.equal(clock.pauses.length, runHoldsMax);
    assert.match(
      failure.message,
      /^The run was not held: the run has already held /mu,
    );
  });
});

/** A verdict is what the run was for: a frame that says the account was refused at some point changes nothing about it. */
test("a run that gave its verdict is never held, whatever its frames said", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane, runtime, clock } = await standInAttempt(
      t,
      checkout,
      [{ ...verdictRun(), frames: [...limitFrames, verdictFrame()] }],
    );

    assert.equal(failure, undefined, String(failure));
    assert.deepEqual(clock.pauses, []);
    assert.equal((await runtime.starts()).length, 1);
    assert.equal(planeBodies(plane, "report")[0].verdict, "Pass");
  });
});

test("a process that gave a verdict and exited 1 is not held either", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, clock } = await standInAttempt(t, checkout, [
      { ...verdictRun(), frames: [...limitFrames, verdictFrame()], exit: 1 },
    ]);

    assert.deepEqual(clock.pauses, []);
    assert.match(failure.message, /^Claude Code exited 1$/mu);
  });
});

/**
 * Each way a limit is not waited out, through the real path: nothing wrong with
 * the rest of the text, and work still kept. Catches a run that holds into its
 * own deadline, or holds on a session or a reset it was never given.
 */
test("a limit that cannot be waited out ends the run, saying the limit, its reset, why and where the work is", async (t) => {
  const sessionless = { ...limitResult, session_id: undefined };
  const resetless = {
    ...limitRejected.rate_limit_info,
    resetsAt: undefined,
  };
  const cases = [
    {
      why: /deadline .* leaves no time to finish after the reset/u,
      options: { timeoutSecsMax: 1_800 },
    },
    {
      why: /the result gave no session to resume/u,
      frames: [limitRejected, limitRefused, sessionless],
    },
    {
      why: /the frames gave no reset time/u,
      frames: [
        { ...limitRejected, rate_limit_info: resetless },
        limitRefused,
        limitResult,
      ],
      noReset: true,
    },
    {
      why: /this agent cannot resume a conversation/u,
      options: { agent: { resumeInvocation: undefined } },
    },
  ];
  for (const { why, frames = limitFrames, options, noReset } of cases)
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);

      const { failure, runtime, clock } = await standInAttempt(
        t,
        checkout,
        [{ ...limitRun(), frames }],
        options,
      );

      assert.equal((await runtime.starts()).length, 1, String(why));
      assert.deepEqual(clock.pauses, [], String(why));
      assert.match(failure.message, /^Claude Code exited 1$/mu);
      assert.ok(failure.message.includes(limitSentence), String(why));
      assert.equal(
        failure.message.includes(
          `The five_hour limit resets at ${new Date(limitResetsAtSecs * 1_000).toISOString()}.`,
        ),
        noReset !== true,
        String(why),
      );
      assert.match(failure.message, why);
      assert.match(failure.message, /^The run's work is kept on /mu);
    });
});

/**
 * A pod launched for real at `checkout`, `carried` naming its task, its runtime
 * the stand-in running `runs` and found on PATH as a host job finds it, in
 * directories of its own. `agent` is the task's answer, its credential and the
 * name its runtime is found by, which are Claude's unless it says otherwise.
 */
async function launchedStandIn(t, checkout, runs, carried, agent = {}) {
  const {
    answer = agentAnswer(),
    credential = secret,
    runtime: name = "claude",
  } = agent;
  const root = await suiteDirectory(t, "chuggy-launched-");
  await mkdir(join(root, "minted"));
  const providerCredentialFile = join(root, "claude-code");
  await writeFile(providerCredentialFile, `${credential}\n`);
  const plane = await standInPlane(answer, checkout.remote, checkout.base);
  t.after(() => plane.close());
  const runtime = await standInRuntime(t, runs, name);
  const ran = await launched(
    {
      ...(await carried({ root, plane, providerCredentialFile })),
      CHUGGY_HOST_JOB: root,
      HOME: root,
      TMPDIR: root,
      PATH: `${runtime.directory}:${process.env["PATH"] ?? ""}`,
    },
    root,
  );
  return { ran, plane, runtime };
}

/** What a pool's envelope sets in a launched pod's environment, over `fields`. */
function envelopeCarried(fields = {}) {
  return ({ root, plane, providerCredentialFile }) => ({
    [workerTaskVariable]: JSON.stringify({
      ...envelope,
      callbackUrl: plane.url,
      providerCredentialFile,
      workspace: join(root, "workspace"),
      ...fields,
    }),
  });
}

/**
 * A pod's task run by Codex, its credential an auth.json, and its runtime found
 * as Codex is.
 */
const codexLaunched = {
  answer: {
    ...fetchedAnswer,
    worker: {
      ...fetchedAnswer.worker,
      mode: {
        type: "SingleAgent",
        agent: "Codex",
        model: "gpt-5.3-codex",
        arguments: [],
      },
    },
    authority: {
      ...fetchedAnswer.authority,
      credentials: ["forge", codexAgent.credential],
    },
  },
  credential: JSON.stringify({ OPENAI_API_KEY: secret }),
  runtime: "codex",
};

/** `text` as one POSIX shell word. */
function shellWord(text) {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

/**
 * The starts of a Codex run: its `--version`, then a process that wrote
 * half.txt in the tree and the rollout `lines` under its Codex home, wrote
 * `frames` and exited as told.
 */
function codexRuns({ lines, frames = usageLimitFrames, exit = 1 }) {
  const folder = `"$CODEX_HOME/sessions/${rolloutFolder.join("/")}"`;
  const rollout =
    lines === undefined
      ? []
      : [
          `mkdir -p ${folder}`,
          `printf '%s\\n' ${lines.map(shellWord).join(" ")} > ${folder}/${rolloutName()}`,
        ];
  return [
    { frames: ["codex-cli 0.165.0"] },
    { work: ["echo half > half.txt", ...rollout].join(" && "), frames, exit },
  ];
}

/**
 * A pod launched for real on the Codex `runs`: the label, and the limit beside
 * it, it ended its run with, the usage its totals carried, and the text it
 * ended with.
 */
async function codexLaunchedEnded(t, runs) {
  let ended;
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const { ran, plane } = await launchedStandIn(
      t,
      checkout,
      runs,
      envelopeCarried(),
      codexLaunched,
    );
    assert.equal(ran.code, 1, ran.stderr);
    const [{ evidence, limit }] = planeBodies(plane, "runEnded");
    const [{ usage }] = planeBodies(plane, "runTotals");
    const [uploaded] = planeBodies(plane, "artifact");
    ended = {
      evidence,
      limit,
      usage,
      lines: Buffer.from(uploaded).toString("utf8").split("\n"),
      stderr: ran.stderr,
    };
  });
  return ended;
}

/** What `limitSnapshot` reads as from a rollout line. */
const limitSnapshotUsage = {
  five_hour: {
    utilization: 1,
    resetsAt: fiveHourResetsAtSecs,
    observedAt: rolloutObservedAtSecs,
  },
  seven_day: {
    utilization: 1,
    resetsAt: weeklyResetsAtSecs,
    observedAt: rolloutObservedAtSecs,
  },
};

/**
 * The Codex limit through a real pod. Catches the run that exited 1 ending
 * failed and spending a retry, a text that says neither which limit nor when
 * it resets, Codex's own message dropped, and the plane told neither the limit
 * nor the account's usage.
 */
test("a Codex run its limit stopped ends rate-limited, saying the window, its reset and Codex's message", async (t) => {
  const { evidence, limit, usage, lines } = await codexLaunchedEnded(
    t,
    codexRuns({
      lines: [
        rolloutLine(tokenCount(ordinarySnapshot)),
        rolloutLine(tokenCount(limitSnapshot)),
        rolloutLine(usageLimitComplete),
      ],
    }),
  );

  assert.equal(evidence, "RunRateLimited");
  assert.deepEqual(limit, {
    window: "seven_day",
    resetsAt: weeklyResetsAtSecs,
  });
  assert.deepEqual(usage, limitSnapshotUsage);
  assert.deepEqual(lines.slice(0, 4), [
    "Codex exited 1",
    usageLimitSentence,
    `The seven_day limit resets at ${new Date(weeklyResetsAtSecs * 1_000).toISOString()}.`,
    "The run was not held: this agent cannot resume a conversation.",
  ]);
  assert.match(lines[4], /^The run's work is kept on /u);
});

test("a Codex limit whose rollout named no reset ends rate-limited, saying the reset is unknown", async (t) => {
  const { evidence, limit, usage, lines } = await codexLaunchedEnded(
    t,
    codexRuns({
      lines: [
        rolloutLine(tokenCount(windowlessSnapshot)),
        rolloutLine(usageLimitComplete),
      ],
    }),
  );

  assert.equal(evidence, "RunRateLimited");
  assert.equal(limit, undefined);
  assert.equal(usage, undefined);
  assert.deepEqual(lines.slice(0, 4), [
    "Codex exited 1",
    usageLimitSentence,
    "When the limit resets is unknown.",
    "The run was not held: this agent cannot resume a conversation.",
  ]);
});

/**
 * A workspace's depleted Codex credits through a real pod. Catches the run
 * ended as a limit to wait out, or with a text naming no credential.
 */
test("a Codex run whose workspace credits are depleted ends RunCreditsExhausted, its text naming the credential", async (t) => {
  for (const reached of creditsDepletedTypes)
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const carried = envelopeCarried();
      const { ran, plane } = await launchedStandIn(
        t,
        checkout,
        codexRuns({
          lines: [
            rolloutLine(tokenCount(creditsDepletedSnapshot(reached))),
            rolloutLine(usageLimitComplete),
          ],
        }),
        async (given) => ({
          ...(await carried(given)),
          CHUG_WORKER_CREDENTIAL_NAME: "codex-1",
        }),
        codexLaunched,
      );

      assert.equal(ran.code, 1, ran.stderr);
      assert.deepEqual(planeBodies(plane, "runEnded"), [
        { evidence: "RunCreditsExhausted" },
      ]);
      const [uploaded] = planeBodies(plane, "artifact");
      assert.deepEqual(
        Buffer.from(uploaded).toString("utf8").split("\n").slice(0, 3),
        [
          "Codex exited 1",
          usageLimitSentence,
          "The credits of the credential codex-1 are exhausted, so the run was not held.",
        ],
        reached,
      );
    });
});

/** Catches a missing rollout failing the run in its own way, or read as a limit. */
test("a Codex run with no rollout ends failed as it always did, and the log says why", async (t) => {
  const { evidence, lines, stderr } = await codexLaunchedEnded(
    t,
    codexRuns({}),
  );

  assert.equal(evidence, "RunFailed");
  assert.deepEqual(lines.slice(0, 2), ["Codex exited 1", usageLimitSentence]);
  assert.match(lines[2], /^The run's work is kept on /u);
  assert.match(stderr, /Codex's rollout of thread .* was not found/u);
});

/**
 * Catches a run that gave a verdict folded as a hold, and its account's usage
 * left unsent: a verdict wins, so its rollout is read for usage alone.
 */
test("a Codex run that gave a verdict is not made rate-limited by its rollout, and sends its usage", async (t) => {
  const { evidence, limit, usage, lines } = await codexLaunchedEnded(
    t,
    codexRuns({
      lines: [
        rolloutLine(tokenCount(limitSnapshot)),
        rolloutLine(usageLimitComplete),
      ],
      frames: [usageLimitFrames[0], codexVerdict("Fail")],
    }),
  );

  assert.equal(evidence, "RunFailed");
  assert.equal(limit, undefined);
  assert.deepEqual(usage, limitSnapshotUsage);
  assert.equal(lines[0], "Codex exited 1");
  assert.ok(!lines.some((line) => line.includes("limit")), lines.join("\n"));
});

/** Codex's last message, giving `verdict`. */
function codexVerdict(verdict) {
  return {
    type: "item.completed",
    item: {
      type: "agent_message",
      text: JSON.stringify({ verdict, summary: "ended" }),
    },
  };
}

/** Catches a passed run's rollout left unread, which would send the plane no reading of an account it spent. */
test("a Codex run that passed sends its account's usage on its totals", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const { ran, plane } = await launchedStandIn(
      t,
      checkout,
      codexRuns({
        lines: [rolloutLine(tokenCount(ordinarySnapshot))],
        frames: [usageLimitFrames[0], codexVerdict("Pass")],
        exit: 0,
      }),
      envelopeCarried(),
      codexLaunched,
    );

    assert.equal(ran.code, 0, ran.stderr);
    assert.equal(planeBodies(plane, "report")[0]?.verdict, "Pass");
    assert.deepEqual(planeBodies(plane, "runTotals")[0]?.usage, {
      seven_day: {
        utilization: 0.125,
        resetsAt: ordinarySnapshot.secondary.resets_at,
        observedAt: rolloutObservedAtSecs,
      },
    });
  });
});

/** What a pushed pod's launcher sets in its environment instead. */
async function documentCarried({ root, plane, providerCredentialFile }) {
  const capabilityFile = join(root, "bearer");
  await writeFile(capabilityFile, "the-bearer\n");
  return {
    [workerTaskVariable]: JSON.stringify({
      ...pushed,
      authority: {
        ...pushed.authority,
        credentials: ["forge", claudeAgent.credential],
      },
      workerPlane: { ...pushed.workerPlane, url: plane.url, capabilityFile },
    }),
    [workerCredentialFilesVariable]: JSON.stringify({
      [claudeAgent.credential]: providerCredentialFile,
    }),
    [workerWorkspaceVariable]: join(root, "workspace"),
  };
}

/**
 * Catches the name a runner told the run left off what the run posts, which
 * keeps every credential's usage of an agent under one name. Launched for real
 * from a task document, so the run is not held.
 */
test(
  "a launched run told its credential's name names it beside its usage and its limit",
  { timeout: 60_000 },
  async (t) => {
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);

      const { ran, plane } = await launchedStandIn(
        t,
        checkout,
        [limitRun()],
        async (paths) => ({
          ...(await documentCarried(paths)),
          [agentCredentialNameVariable]: "work-2",
        }),
      );

      assert.equal(ran.code, 1, ran.stderr);
      const [totals] = planeBodies(plane, "runTotals");
      assert.equal(totals?.credential, "work-2");
      assert.ok(totals?.usage?.five_hour !== undefined);
      const [{ limit }] = planeBodies(plane, "runEnded");
      assert.equal(limit?.credential, "work-2");
    });
  },
);

/**
 * A pushed pod's document names no time at all, so nothing can say a wait fits.
 * Launched for real, since nothing else reaches that carrier, and with a real
 * clock, which is safe: a run wrongly held here would wait out a reset hours
 * away and the test would time out rather than pass.
 */
test(
  "a run launched from a task document is not held, having no deadline to hold against",
  { timeout: 60_000 },
  async (t) => {
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);

      const launchedSecs = Math.floor(Date.now() / 1_000);
      const { ran, plane, runtime } = await launchedStandIn(
        t,
        checkout,
        [limitRun()],
        documentCarried,
      );
      const endedSecs = Math.floor(Date.now() / 1_000);

      assert.equal(ran.code, 1, ran.stderr);
      assert.equal((await runtime.starts()).length, 1);
      assert.deepEqual(planeBodies(plane, "runEnded"), [
        {
          evidence: "RunRateLimited",
          limit: { window: "five_hour", resetsAt: limitResetsAtSecs },
        },
      ]);
      const [{ usage }] = planeBodies(plane, "runTotals");
      const observedAt = usage?.five_hour?.observedAt ?? 0;
      assert.ok(
        observedAt >= launchedSecs && observedAt <= endedSecs,
        String(observedAt),
      );
      assert.deepEqual(usage, limitUsage(observedAt));
      const [uploaded] = planeBodies(plane, "artifact");
      assert.match(
        Buffer.from(uploaded).toString("utf8"),
        /^The run was not held: this launch names no deadline\.$/mu,
      );
    });
  },
);

/**
 * The boundary, to the second. Catches a deadline measured from the moment of
 * the decision rather than from the process's start, which is when the pool's
 * count began and would have a run hold past when it is stopped.
 */
test("a run's deadline is the envelope's, counted from when this process started", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const exactlySecs =
      (limitWaitMs + runHoldReserveMs) / 1_000 + limitUptimeSecs;

    const tooClose = await standInAttempt(t, checkout, [limitRun()], {
      timeoutSecsMax: exactlySecs,
    });
    const fits = await standInAttempt(t, checkout, [limitRun(), verdictRun()], {
      timeoutSecsMax: exactlySecs + 1,
    });

    assert.equal((await tooClose.runtime.starts()).length, 1);
    assert.match(tooClose.failure.message, /no time to finish/u);
    assert.equal(fits.failure, undefined, String(fits.failure));
    assert.equal((await fits.runtime.starts()).length, 2);
  });
});

/**
 * Half-done work may well fail a setup that passes on the base: a lockfile out
 * of step, a broken build step. Restored before setup, it would fail every
 * attempt after it, for ever. Catches that.
 */
test("a setup that half-done work would fail still runs, since the work is restored after it", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const answer = agentAnswer({
      worker: { ...fetchedAnswer.worker, setup: ["test ! -e half.txt"] },
    });
    await standInAttempt(t, checkout, [revokedRun("half.txt")], { answer });

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [verdictRun("done.txt")],
      { answer },
    );

    assert.equal(failure, undefined, String(failure));
    const [{ source }] = planeBodies(plane, "report");
    assert.equal(
      await remoteFile(checkout.remote, source.commit, "half.txt"),
      "half\n",
    );
  });
});

/** An evaluator is stopped by the same limit and has its own conversation to finish, and nothing to keep. */
test("an evaluation the limit stopped is held too, leaving no checkpoint", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, runtime, clock } = await standInAttempt(
      t,
      checkout,
      [limitRun("evaluator.txt"), { frames: [verdictFrame()] }],
      { answer: agentAnswer({ taskKind: "Evaluation", stage: 1 }) },
    );

    assert.equal(failure, undefined, String(failure));
    assert.equal((await runtime.starts()).length, 2);
    assert.deepEqual(clock.pauses, [limitWaitMs]);
    assert.ok(!(await remoteRefs(checkout.remote)).includes("checkpoint"));
  });
});

/** The runtime's sentence is text an agent's session can put a credential in, and it leaves the pod. */
test("what the runtime said goes through the scrub before it is reported", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const leaked = {
      ...revokedRun(),
      frames: [
        { ...revokedRun().frames[0], result: `token ${secret} was revoked` },
      ],
    };

    const { failure } = await standInAttempt(t, checkout, [leaked]);

    assert.match(failure.message, /^token .* was revoked$/mu);
    assert.ok(!failure.message.includes(secret));
  });
});

/** A push refused by anything, for an attempt's branch alone. */
const attemptPushRefused = 'case "$1" in */attempts/*) exit 1;; esac';

/**
 * A pass whose commit landed on `HEAD` is the case where a clean tree must not
 * read as nothing. Catches that, the checkpoint masking the push's label, and
 * the next attempt not finding the work in its tree.
 */
test("a pass whose push failed leaves its work on the checkpoint, its label its own, and the next attempt starts from it", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await remoteRefuses(remote, "update", attemptPushRefused);

    const { failure, plane } = await standInAttempt(t, checkout, [
      verdictRun("work.txt"),
    ]);

    assert.ok(failure instanceof RunStepFailure, String(failure));
    assert.equal(failure.evidence, runPushFailed);
    assert.match(failure.message, /^The run's work is kept on /mu);
    assert.equal(planeBodies(plane, "report").length, 0);
    assert.equal(await remoteFile(remote, checkpointRef, "work.txt"), "done\n");

    await remoteRefuses(remote, "update", "exit 0");
    const next = await standInAttempt(t, checkout, [verdictRun("more.txt")]);

    assert.equal(next.failure, undefined, String(next.failure));
    const [{ brief }] = await next.runtime.starts();
    assert.match(brief, /## Unfinished work from an earlier attempt/u);
    const [{ source }] = planeBodies(next.plane, "report");
    assert.equal(await remoteFile(remote, source.commit, "work.txt"), "done\n");
    assert.equal(await remoteFile(remote, source.commit, "more.txt"), "done\n");
  });
});

/** The project's hook is what refused the commit, and it does not get a say over keeping the work. */
test("a pass whose commit failed leaves its work on the checkpoint, its label its own", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    const hooks = await suiteDirectory(t, "chuggy-hooks-");
    await writeFile(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n");
    await chmod(join(hooks, "pre-commit"), 0o755);
    const answer = agentAnswer({
      worker: {
        ...fetchedAnswer.worker,
        setup: [`git config core.hooksPath '${hooks}'`],
      },
    });

    const { failure } = await standInAttempt(
      t,
      checkout,
      [verdictRun("work.txt")],
      { answer },
    );

    assert.ok(failure instanceof RunStepFailure, String(failure));
    assert.equal(failure.evidence, runCommitFailed);
    assert.match(failure.message, /^The run's work is kept on /mu);
    assert.equal(await remoteFile(remote, checkpointRef, "work.txt"), "done\n");
  });
});

test("a pass carrying a held secret keeps nothing, its refusal standing", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);

    const { failure } = await standInAttempt(t, checkout, [
      { work: `echo ${secret} > leak.txt`, frames: [verdictFrame()] },
    ]);

    assert.equal(failure.evidence, runCommitFailed);
    assert.match(failure.message, /^The run's work could not be kept: /mu);
    assert.ok(!failure.message.includes(secret));
    assert.equal(await remoteFile(remote, "main", "leak.txt"), undefined);
    assert.ok(!(await remoteRefs(remote)).includes("chuggy/tickets"));
  });
});

/** What a forge answers a push that touches a workflow without the permission to. */
const workflowsRefusal = `while read -r _ new _; do
  if git log --format= --name-only "$new" --not --all | grep -q '^.github/workflows/'; then
    echo "refusing to allow a GitHub App to create or update workflow without workflows permission" >&2
    exit 1
  fi
done`;

/**
 * The checkpoint carries the same tree the candidate did, so the same forge
 * refuses it. Catches paths stripped to get it through, which would hand the
 * next attempt a tree that is not what the run left, and that refusal taking
 * the place of the push failure the run is reported as.
 */
test("a pass whose push and checkpoint a forge both refuse ends as the push failed, nothing stripped", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await remoteRefuses(remote, "pre-receive", workflowsRefusal);

    const { failure } = await standInAttempt(t, checkout, [
      {
        work: "mkdir -p .github/workflows && echo on > .github/workflows/ci.yml && echo done > work.txt",
        frames: [verdictFrame()],
      },
    ]);

    assert.equal(failure.evidence, runPushFailed);
    assert.match(failure.message, /^The run's work could not be kept: /mu);
    assert.match(failure.message, /refusing to allow a GitHub App/u);
    assert.ok(!(await remoteRefs(remote)).includes("chuggy/tickets"));
  });
});

/** A failed attempt's own branch is what a Fail leaves, and it is not a checkpoint: only a run with no result needs one. */
test("a run that failed its task leaves its kept branch and no checkpoint", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure } = await standInAttempt(t, checkout, [
      verdictRun("work.txt", "Fail"),
    ]);

    assert.equal(failure, undefined, String(failure));
    assert.ok(!(await remoteRefs(checkout.remote)).includes("checkpoint"));
  });
});

/**
 * The pod as a pool launches it, so the text and the label are the ones the
 * plane is really sent, read off the requests. Uses the host job's way of
 * finding its runtime, on PATH.
 */
test("the error text a real pod uploads carries what the runtime said and where the work is, under the label it always had", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { ran, plane } = await launchedStandIn(
      t,
      checkout,
      [revokedRun()],
      envelopeCarried(),
    );

    assert.equal(ran.code, 1, ran.stderr);
    const [uploaded] = planeBodies(plane, "artifact");
    const { stdout: commit } = await git("git", ["rev-parse", checkpointRef], {
      cwd: checkout.remote,
    });
    assert.equal(
      Buffer.from(uploaded).toString("utf8"),
      [
        "Claude Code exited 1",
        revokedSentence,
        `The run's work is kept on ${checkpointRef} at ${commit.trim()}.`,
        "",
      ].join("\n"),
    );
    assert.equal(planeBodies(plane, "runEnded")[0].evidence, "RunFailed");
  });
});

/**
 * A hold through nothing but the real process: `main`, the real clock, the log.
 * The window reopened a moment ago, so the wait is over as soon as it starts.
 * Catches the default clock not being one a held run can wait on, which every
 * suite above replaces, and a hold nothing in the pod's log says happened.
 */
test(
  "a real pod held at a limit says so in its log and finishes",
  { timeout: 60_000 },
  async (t) => {
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const reopenedSecs = Math.floor(Date.now() / 1_000) - 120;
      const rejected = {
        ...limitRejected,
        rate_limit_info: {
          ...limitRejected.rate_limit_info,
          resetsAt: reopenedSecs,
        },
      };

      const { ran, plane, runtime } = await launchedStandIn(
        t,
        checkout,
        [
          { ...limitRun(), frames: [rejected, limitRefused, limitResult] },
          verdictRun(),
        ],
        envelopeCarried({ timeoutSecsMax: limitFitsSecs }),
      );

      assert.equal(ran.code, 0, ran.stderr);
      assert.match(ran.stderr, /"type":"chuggy_run_held"/u);
      assert.equal((await runtime.starts()).length, 2);
      assert.equal(planeBodies(plane, "report")[0].verdict, "Pass");
    });
  },
);

/** An `update` hook line doing `script` for the checkpoint's ref alone. */
function forCheckpoint(script) {
  return `case "$1" in */checkpoint) ${script};; esac`;
}

/** A hook that writes to `file` for a while, so a suite can see it stop. */
function beating(file) {
  return `i=0; while [ "$i" -lt 100 ]; do echo beat >> '${file}'; sleep 0.05; i=$((i+1)); done`;
}

/**
 * The run that resumes after a hold, leaving in `seen` each file under `root`
 * holding the push's token, and beside it what the attempt's own file holds.
 */
function resumedLooking(root, seen) {
  return {
    ...verdictRun(),
    work: `grep -rlF '${pushToken}' '${root}' > '${seen}' || true; cp '${root}/chuggy-git-credential' '${seen}.own'; echo done > done.txt`,
  };
}

/** A real file write, recording each password it wrote. */
function writtenFor(passwords) {
  return async (file, password, options) => {
    passwords.push(password);
    await writeFile(file, password, options);
  };
}

/** How a keep's push ended, each of which must leave a resumed agent nothing to read. */
const keepEnds = [
  ["was pushed", undefined, {}],
  ["was refused", forCheckpoint("exit 1"), {}],
  ["was stopped partway", forCheckpoint("sleep 3"), { asideCapMs: 1_500 }],
];

/**
 * A hold's keep mints the write of a run that has an agent still to come, and
 * this is the file that reads what it wrote. Catches the mint left where the
 * attempt's read is, or anywhere else a resumed agent can reach, on any way a
 * keep can end.
 */
for (const [how, hook, seams] of keepEnds)
  test(`a resumed agent finds only its read on disk, where the keep before its hold ${how}`, async (t) => {
    await inCheckout(async (checkout) => {
      const { remote } = checkout;
      await targetPushed(checkout);
      if (hook !== undefined) await remoteRefuses(remote, "update", hook);
      const seen = join(await suiteDirectory(t, "chuggy-seen-"), "holding");
      const written = [];

      const { failure, runtime } = await standInAttempt(
        t,
        checkout,
        (root) => [limitRun(), resumedLooking(root, seen)],
        { write: writtenFor(written), ...seams },
      );

      assert.equal(failure, undefined, String(failure));
      assert.equal((await runtime.starts()).length, 2);
      assert.deepEqual(written.slice(0, 2), [readToken, pushToken]);
      assert.equal(await readFile(seen, "utf8"), "");
      assert.equal(await readFile(`${seen}.own`, "utf8"), readToken);
    });
  });

/**
 * Fails closed. Catches a resume that goes ahead past a credential nothing could
 * remove, and the run's end pushing a second time.
 */
test(
  "a write credential that cannot be removed ends the run rather than resume it",
  { skip: process.getuid?.() === 0 },
  async (t) => {
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const locked = [];
      const write = async (file, password, options) => {
        await writeFile(file, password, options);
        if (password !== pushToken) return;
        locked.push(dirname(file));
        await chmod(dirname(file), 0o555);
      };

      const { failure, plane, runtime } = await standInAttempt(
        t,
        checkout,
        [limitRun(), verdictRun()],
        { write },
      );
      await Promise.all(locked.map((directory) => chmod(directory, 0o755)));

      assert.equal((await runtime.starts()).length, 1);
      assert.match(
        failure.message,
        /^The run was not held: the push's write credential could not be removed\.$/mu,
      );
      assert.match(failure.message, /^The run's work is kept on /mu);
      assert.equal(credentialAsks(plane).filter((r) => !r).length, 1);
    });
  },
);

/** Catches a target fetch's read credential, left behind, logged as a push's write credential. */
test(
  "a target fetch's read credential that cannot be removed is logged as what it is",
  { skip: process.getuid?.() === 0 },
  async (t) => {
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const locked = [];
      let reads = 0;
      const write = async (file, password, options) => {
        await writeFile(file, password, options);
        if (password !== readToken || (reads += 1) === 1) return;
        locked.push(dirname(file));
        await chmod(dirname(file), 0o555);
      };
      const logged = [];
      t.mock.method(process.stderr, "write", (text) => logged.push(text));

      const { failure, plane } = await standInAttempt(
        t,
        checkout,
        [verdictRun()],
        { write },
      );
      await Promise.all(locked.map((directory) => chmod(directory, 0o755)));

      passStands(failure, plane);
      assert.ok(locked.length > 0);
      const said = logged.join("");
      assert.match(
        said,
        /^a target fetch's read credential could not be removed: /mu,
      );
      assert.doesNotMatch(said, /write credential could not be removed/u);
    });
  },
);

/**
 * A remote that stalls must not move the run's end to the pool's deadline, where
 * it would read as timed out. Catches a bound that merely stops waiting, which
 * leaves the push and the remote's hook running, and one that replaces the
 * run's own failure.
 */
test("a keep past its bound is stopped, git and all, and the run ends as it ended", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    const beat = join(remote, "beat");
    await remoteRefuses(remote, "pre-receive", beating(beat));
    const began = Date.now();

    const { failure } = await standInAttempt(t, checkout, [revokedRun()], {
      asideCapMs: 1_000,
    });

    assert.ok(Date.now() - began < 4_000, "the keep ran on past its bound");
    assert.ok(!(failure instanceof RunStepFailure), String(failure));
    assert.match(failure.message, /^Claude Code exited 1$/mu);
    assert.match(
      failure.message,
      /^The run's work could not be kept: it was stopped after 1000 ms$/mu,
    );
    const stopped = (await stat(beat)).size;
    await wait(400);
    assert.equal((await stat(beat)).size, stopped, "the remote's hook ran on");
  });
});

/** Catches a keep that runs into the time the run needs to report what became of it. */
test("a keep ends soon enough before the run's deadline to report", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await remoteRefuses(remote, "pre-receive", beating(join(remote, "beat")));
    const leftMs = 1_000;

    const { failure } = await standInAttempt(t, checkout, [revokedRun()], {
      timeoutSecsMax:
        (workerPlaneAwayMillisecondsMax + leftMs) / 1_000 + limitUptimeSecs,
    });

    assert.match(
      failure.message,
      new RegExp(`could not be kept: it was stopped after ${leftMs} ms$`, "mu"),
    );
  });
});

/** Catches a bound past the deadline read as one to wait for, or as an error of its own. */
test("a run with no time left to keep anything ends as it ended", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure } = await standInAttempt(t, checkout, [revokedRun()], {
      timeoutSecsMax: limitUptimeSecs + 1,
    });

    assert.match(failure.message, /^Claude Code exited 1$/mu);
    assert.match(
      failure.message,
      /could not be kept: it was stopped after 0 /u,
    );
    assert.ok(!(await remoteRefs(checkout.remote)).includes("checkpoint"));
  });
});

/**
 * The directory is what makes a mint answered late harmless: it has nowhere left
 * to write. Catches a keep that waits for a plane that has gone quiet, and a
 * late answer leaving a write token behind.
 */
test("a mint answered after its keep was stopped writes nothing", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    let answer;
    const answered = new Promise((settled) => {
      answer = settled;
    });
    const request = async (task, bearer, path, init, transport) => {
      if (path === workerCredentialPath && init?.body === undefined)
        await answered;
      return workerRequest(task, bearer, path, init, transport);
    };
    const writes = [];
    const write = (file, password, options) => {
      const writing = writeFile(file, password, options);
      if (password === pushToken) writes.push(writing);
      return writing;
    };

    const { failure, workspace } = await standInAttempt(
      t,
      checkout,
      [revokedRun()],
      { request, write, asideCapMs: 2_000 },
    );

    assert.match(failure.message, /could not be kept: it was stopped after/u);
    answer();
    for (let polls = 0; writes.length === 0 && polls < 3_000; polls += 1)
      await wait(10);
    assert.equal(writes.length, 1, "the late mint's answer was never written");
    await assert.rejects(writes[0], { code: "ENOENT" });
    assert.deepEqual(
      (await readdir(dirname(workspace))).filter((name) =>
        name.startsWith("chuggy-aside-"),
      ),
      [],
    );
  });
});

/**
 * A keep slow enough to spend the reserve leaves nothing a hold can finish in.
 * Catches the hold taken on the first reading, and the run's end pushing that
 * keep a second time.
 */
test("a keep that spends the reserve ends the run rather than hold it", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const spent = (clock, plane) => () =>
      clock.now() +
      (credentialAsks(plane).includes(undefined) ? limitFitsSecs * 1_000 : 0);

    const { failure, plane, runtime } = await standInAttempt(
      t,
      checkout,
      [limitRun(), verdictRun()],
      { now: spent },
    );

    assert.equal((await runtime.starts()).length, 1);
    assert.match(
      failure.message,
      /^The run was not held: .*no time to finish/mu,
    );
    assert.match(failure.message, /^The run's work is kept on /mu);
    assert.equal(credentialAsks(plane).filter((r) => !r).length, 1);
  });
});

/** A hook logging each ref a push updates, as the new value it was sent and the ref. */
function updatesLogged(file) {
  return `while read -r _ new ref; do echo "$new $ref" >> '${file}'; done`;
}

/** Each update `updatesLogged` wrote to `file`. */
async function updatesIn(file) {
  const logged = await readFile(file, "utf8");
  return logged
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split(" "));
}

/**
 * Catches a checkpoint left where a rework could be handed it, a delete before
 * the push that carries its work on, which could lose the work, and either
 * touching what the pass reports.
 */
test("a pass deletes the checkpoint it carried on, after its candidate is pushed", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);
    assert.ok((await remoteRefs(remote)).includes(checkpointRef));
    const updates = join(remote, "updates");
    await remoteRefuses(remote, "pre-receive", updatesLogged(updates));

    const { failure, plane } = await standInAttempt(t, checkout, [
      verdictRun(),
    ]);

    assert.equal(failure, undefined, String(failure));
    assert.ok(!(await remoteRefs(remote)).includes(checkpointRef));
    const [{ verdict, source }] = planeBodies(plane, "report");
    assert.equal(verdict, "Pass");
    const [candidate, deleted, ...more] = await updatesIn(updates);
    assert.deepEqual(candidate, [source.commit, source.ref]);
    assert.equal(deleted[1], checkpointRef);
    assert.match(deleted[0], /^0+$/u);
    assert.deepEqual(more, []);
  });
});

/** A checkpoint is only what a run left: a ticket with none must cost a pass nothing. */
test("a pass of a ticket with no checkpoint reaches no remote for one and says nothing of one", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    const updates = join(remote, "updates");
    await remoteRefuses(remote, "pre-receive", updatesLogged(updates));
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));

    const { failure, plane } = await standInAttempt(t, checkout, [
      verdictRun(),
    ]);

    assert.equal(failure, undefined, String(failure));
    assert.equal((await updatesIn(updates)).length, 1);
    assert.equal(credentialAsks(plane).filter((r) => !r).length, 1);
    assert.doesNotMatch(logged.join(""), /The ticket's checkpoint/u);
  });
});

/** That a run passed and says so, whatever became of its checkpoint. */
function passStands(failure, plane) {
  assert.equal(failure, undefined, String(failure));
  const [{ verdict, source }] = planeBodies(plane, "report");
  assert.equal(verdict, "Pass");
  assert.notEqual(source, undefined);
  assert.equal(planeBodies(plane, "runEnded").length, 0);
}

/** A delete is the checkpoint's concern alone, and a pass is never harmed by it. */
test("a pass whose checkpoint cannot be deleted stands, and the refusal is logged", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);
    await remoteRefuses(remote, "update", forCheckpoint("exit 1"));
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));

    const { failure, plane } = await standInAttempt(t, checkout, [
      verdictRun(),
    ]);

    passStands(failure, plane);
    assert.ok((await remoteRefs(remote)).includes(checkpointRef));
    assert.ok(
      logged.some((line) =>
        line.startsWith("The ticket's checkpoint could not be deleted: "),
      ),
    );
  });
});

/** Catches a delete that a stalled remote can hold a pass up behind. */
test("a pass whose checkpoint's delete stalls stands once its bound lands", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);
    await remoteRefuses(remote, "update", forCheckpoint("sleep 3"));
    const began = Date.now();

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [verdictRun()],
      { asideCapMs: 300 },
    );

    assert.ok(Date.now() - began < 2_500, "the delete held the pass up");
    passStands(failure, plane);
  });
});

/** A hold's keep leaves a checkpoint no clone saw. Catches it outliving the pass that followed. */
test("a pass deletes the checkpoint its own hold left", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane } = await standInAttempt(t, checkout, [
      limitRun(),
      verdictRun(),
    ]);

    passStands(failure, plane);
    assert.ok(!(await remoteRefs(checkout.remote)).includes(checkpointRef));
  });
});

/** A Fail carries nothing on, so what it started from is still the way back to the work. */
test("a failing attempt leaves the checkpoint it started from", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);

    await standInAttempt(t, checkout, [verdictRun("done.txt", "Fail")]);

    assert.ok((await remoteRefs(checkout.remote)).includes(checkpointRef));
  });
});

/**
 * An attempt that restored a checkpoint and threw part of it away, then a rework
 * of what it passed, whose base is that checkpoint's parent. Catches the rework
 * being handed the work back.
 */
test("a rework is not handed what an earlier attempt threw away", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    const commitAndLeave =
      "echo one > committed.txt && git add committed.txt && " +
      "git -c user.name=s -c user.email=s@chuggy.invalid commit -qm one && " +
      "echo no > rejected.txt";
    await standInAttempt(t, checkout, [
      { ...revokedRun(), work: commitAndLeave },
    ]);
    const passed = await standInAttempt(t, checkout, [
      { ...verdictRun(), work: "rm rejected.txt" },
    ]);
    const [{ source }] = planeBodies(passed.plane, "report");

    const rework = await standInAttempt(
      t,
      { ...checkout, base: source.commit },
      [verdictRun()],
    );

    const [{ brief }] = await rework.runtime.starts();
    assert.ok(!brief.includes("Unfinished work"));
    const [{ source: reworked }] = planeBodies(rework.plane, "report");
    assert.equal(
      await remoteFile(remote, reworked.commit, "rejected.txt"),
      undefined,
    );
  });
});

/** `base` with a directory `ro` tracked, the agent's setup leaving it read-only. */
async function readOnlyBase(checkout) {
  const { directory, remote } = checkout;
  await mkdir(join(directory, "ro"));
  await writeFile(join(directory, "ro", "a"), "a\n");
  await git("git", ["add", "ro"], { cwd: directory });
  await git("git", [...author, "commit", "-qm", "ro"], { cwd: directory });
  const base = await headOf(directory);
  const carried = { remote, directory, base };
  await targetPushed(carried);
  return carried;
}

/** The first attempt at `carried`, its stop leaving a checkpoint holding `work`. */
function stoppedWith(t, carried, work) {
  return standInAttempt(t, carried, [{ ...revokedRun(), work }]);
}

/**
 * The real way a restore stops partway: git has already written what it could
 * reach, in no index. Catches any of that left in a tree the attempt is told is
 * its base.
 */
test(
  "a restore git stops partway leaves the attempt at its base, what it wrote gone",
  { skip: process.getuid?.() === 0 },
  async (t) => {
    await inCheckout(async (checkout) => {
      const carried = await readOnlyBase(checkout);
      await stoppedWith(
        t,
        carried,
        "echo aa > ro/a; echo b > ro/b; echo z > aaa-new.txt; echo y > zzz-new.txt",
      );
      const seen = await suiteDirectory(t, "chuggy-seen-");

      const { failure, runtime } = await standInAttempt(
        t,
        carried,
        [
          {
            ...verdictRun("done.txt", "Fail"),
            work: `chmod 755 ro; git status --porcelain=v1 > '${seen}/status'; ls > '${seen}/listed'; git rev-parse HEAD > '${seen}/head'`,
          },
        ],
        {
          answer: agentAnswer({
            worker: { ...fetchedAnswer.worker, setup: ["chmod 555 ro"] },
          }),
        },
      );

      assert.equal(failure, undefined, String(failure));
      assert.equal(await readFile(join(seen, "status"), "utf8"), "");
      assert.equal(
        await readFile(join(seen, "listed"), "utf8"),
        "README.md\nro\n",
      );
      assert.equal(
        (await readFile(join(seen, "head"), "utf8")).trim(),
        carried.base,
      );
      const [{ brief }] = await runtime.starts();
      assert.ok(!brief.includes("Unfinished work"));
    });
  },
);

/** Catches an attempt run on a tree nothing can vouch for, or one failed under any other label. */
test(
  "a workspace that cannot be put back after a failed restore fails the attempt as setup",
  { skip: process.getuid?.() === 0 },
  async (t) => {
    await inCheckout(async (checkout) => {
      const carried = await readOnlyBase(checkout);
      await stoppedWith(t, carried, "echo aa > ro/a");

      const { failure, runtime, workspace } = await standInAttempt(
        t,
        carried,
        [verdictRun()],
        {
          answer: agentAnswer({
            worker: {
              ...fetchedAnswer.worker,
              setup: ["echo setup > ro/a; chmod 555 ro"],
            },
          }),
        },
      );
      await chmod(join(jobRepositoryDirectory(workspace), "ro"), 0o755);

      assert.ok(failure instanceof RunStepFailure, String(failure));
      assert.equal(failure.evidence, runSetupFailed);
      assert.equal((await runtime.starts()).length, 0);
    });
  },
);

/** The line saying a keep failed is uploaded, so what a remote echoed must not get out through it. */
test("a keep's failure is scrubbed of what a remote said", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await remoteRefuses(remote, "pre-receive", `echo ${secret} >&2; exit 1`);

    const { failure } = await standInAttempt(t, checkout, [revokedRun()]);

    assert.match(failure.message, /^The run's work could not be kept: /mu);
    assert.ok(!failure.message.includes(secret));
  });
});

/** The line saying a restore failed names what git could not write, which a held secret can be. */
test(
  "a restore's failure is scrubbed of what git said",
  { skip: process.getuid?.() === 0 },
  async (t) => {
    await inCheckout(async (checkout) => {
      const carried = await readOnlyBase(checkout);
      const { directory, remote, base } = carried;
      await writeFile(join(directory, "ro", secret), "named\n");
      await git("git", ["add", "ro"], { cwd: directory });
      await git("git", [...author, "commit", "-qm", "checkpoint"], {
        cwd: directory,
      });
      await git("git", ["push", "-q", remote, `HEAD:${checkpointRef}`], {
        cwd: directory,
      });
      await git("git", ["reset", "-q", "--hard", base], { cwd: directory });
      const logged = [];
      t.mock.method(process.stderr, "write", (text) => logged.push(text));

      await standInAttempt(
        t,
        carried,
        [{ ...verdictRun("done.txt", "Fail"), work: "chmod 755 ro" }],
        {
          answer: agentAnswer({
            worker: { ...fetchedAnswer.worker, setup: ["chmod 555 ro"] },
          }),
        },
      );

      const said = logged.filter((line) =>
        line.startsWith("the checkpoint could not be restored"),
      );
      assert.equal(said.length, 1);
      assert.ok(!said[0].includes(secret));
    });
  },
);

/**
 * A push cut off can still have landed, so a clone that only trusted a push it
 * saw finish would leave this checkpoint behind for a rework to be handed.
 */
test("a pass deletes a checkpoint whose own push was cut off after it landed", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await remoteRefuses(
      remote,
      "post-receive",
      `read -r _ new ref; case "$ref:$new" in *checkpoint:*[!0]*) ${remoteSays(20_000_000)};; esac`,
    );
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));

    const { failure, plane } = await standInAttempt(t, checkout, [
      limitRun(),
      verdictRun(),
    ]);

    passStands(failure, plane);
    assert.match(logged.join(""), /could not be kept: stderr maxBuffer/u);
    assert.ok(!(await remoteRefs(remote)).includes(checkpointRef));
  });
});

/**
 * A bound can land before there is anything to race it against. Catches a push
 * begun then, whose failure nothing reads, which would end the process before it
 * reported, on a pass or anywhere else.
 */
/** A credential taken slowly enough for a bound of `asideCapMs: 1` to land first, saying when it is minted. */
function apartLate(minted) {
  return {
    context: { asideCapMs: 1 },
    workspace: {
      refreshApart: async () => {
        await wait(50);
        return {
          refresh: async () => {
            minted.push("minted");
            return process.env;
          },
          discard: async () => {},
        };
      },
    },
  };
}

test("a delete whose bound landed before it began takes no credential and pushes nothing", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));
  const minted = [];

  const { runs, reported } = await workPublished(
    commandedWorker,
    commandedRun(0),
    undefined,
    apartLate(minted),
  );

  await wait(100);
  assert.equal(reported.verdict, "Pass");
  assert.deepEqual(minted, []);
  assert.equal(runs.filter(({ args }) => args.includes("push")).length, 1);
  assert.ok(
    logged.some((line) =>
      line.includes(
        "checkpoint could not be deleted: it was stopped after 1 ms",
      ),
    ),
  );
});

/**
 * `git` heeds no signal, so what stops this keep is its own check and nothing
 * after it. Catches a keep that goes on to a mint once its bound has landed.
 */
test("a keep whose bound landed before it began takes no credential", async (t) => {
  t.mock.method(process.stderr, "write", () => true);
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await remoteRefuses(checkout.remote, "update", attemptPushRefused);
    await writeFile(join(checkout.directory, "work"), "the work\n");
    const minted = [];
    const { context, workspace } = apartLate(minted);

    const { refused } = await finishedFrom(
      checkout,
      {
        scrub: (text) => text,
        held: () => [],
        context: { ...context, command: git },
        workspace,
      },
      "bearer",
    );

    assert.equal(refused.evidence, runPushFailed);
    assert.match(
      refused.message,
      /^The run's work could not be kept: it was stopped after 1 ms$/mu,
    );
    await wait(500);
    assert.deepEqual(minted, []);
    assert.ok(!(await remoteRefs(checkout.remote)).includes(checkpointRef));
  });
});

test("a delete pushes with the credential it took before the report", async () => {
  const taken = { CHUG_WORKER_GIT_CREDENTIAL_FILE: "/minted/for-the-delete" };

  const { runs } = await workPublished(
    commandedWorker,
    commandedRun(0),
    undefined,
    {
      workspace: {
        refreshApart: async () => ({
          refresh: async () => taken,
          discard: async () => {},
        }),
      },
    },
  );

  const [, deleted] = runs.filter(({ args }) => args.includes("push"));
  assert.equal(
    deleted.options.env.CHUG_WORKER_GIT_CREDENTIAL_FILE,
    taken.CHUG_WORKER_GIT_CREDENTIAL_FILE,
  );
});

/** Catches a keep answered from the one before the hold, which leaves out the rest. */
test("a keep after a hold keeps what the resumed agent did as well", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);

    const { failure, runtime } = await standInAttempt(t, checkout, [
      limitRun("first.txt"),
      revokedRun("second.txt"),
    ]);

    assert.equal((await runtime.starts()).length, 2);
    assert.match(failure.message, /^The run's work is kept on /mu);
    const { stdout } = await git(
      "git",
      ["ls-tree", "--name-only", checkpointRef],
      { cwd: remote },
    );
    assert.deepEqual(
      stdout.split("\n").filter((name) => name.endsWith(".txt")),
      ["first.txt", "second.txt"],
    );
  });
});

/**
 * `git` on the path, for the secret check alone: it waits, then leaves `marker`.
 * Nothing kills the check's own child but what it was told to stop by.
 */
async function secretCheckStalls(t, directory, marker) {
  const { PATH } = process.env;
  await writeFile(
    join(directory, "git"),
    `#!/bin/sh
case " $* " in
  *" --no-object-names "*) sleep 1; echo outlived > '${marker}' ;;
esac
PATH='${PATH}' exec git "$@"
`,
    { mode: 0o755 },
  );
  process.env.PATH = `${directory}:${PATH}`;
  t.after(() => {
    process.env.PATH = PATH;
  });
}

test("a keep past its bound stops its secret check too", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const shim = await suiteDirectory(t, "chuggy-shim-");
    const marker = join(shim, "outlived");
    await secretCheckStalls(t, shim, marker);

    const { failure } = await standInAttempt(t, checkout, [revokedRun()], {
      asideCapMs: 200,
    });

    assert.match(failure.message, /could not be kept: it was stopped after/u);
    await wait(1_200);
    await assert.rejects(stat(marker), { code: "ENOENT" });
  });
});

test("a command whose signal has gone begins nothing, and one that finished is never killed", async (t) => {
  const directory = await suiteDirectory(t, "chuggy-stopped-");
  const marker = join(directory, "began");
  const kill = t.mock.method(process, "kill", () => true);
  const running = new globalThis.AbortController();

  const { stdout } = await commandStopped(running.signal)("git", ["--version"]);
  running.abort();

  assert.match(stdout, /^git version/u);
  assert.equal(kill.mock.callCount(), 0);
  await assert.rejects(commandStopped(running.signal)("touch", [marker]), {
    name: "AbortError",
  });
  await assert.rejects(stat(marker), { code: "ENOENT" });
});

test("a command that cannot begin is a failure the caller is handed", async () => {
  await assert.rejects(
    commandStopped(new globalThis.AbortController().signal)("/no/such/git", []),
    { code: "ENOENT" },
  );
});

/** Where the deadline sets a keep's bound, on an uptime as fractional as a real pod's. */
const nearDeadline = { timeoutSecsMax: 1_000, uptimeSecs: 1.2345678 };

test("a pass near its deadline is reported, its uptime a fraction", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [verdictRun()],
      nearDeadline,
    );

    passStands(failure, plane);
    assert.ok(!(await remoteRefs(checkout.remote)).includes(checkpointRef));
  });
});

test("a failed run near its deadline keeps its work, its uptime a fraction", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure } = await standInAttempt(
      t,
      checkout,
      [revokedRun()],
      nearDeadline,
    );

    assert.match(failure.message, /^Claude Code exited 1$/mu);
    assert.match(failure.message, /^The run's work is kept on /mu);
  });
});

test("a pass whose push failed near its deadline keeps its label, its uptime a fraction", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await remoteRefuses(checkout.remote, "update", attemptPushRefused);

    const { failure } = await standInAttempt(
      t,
      checkout,
      [verdictRun()],
      nearDeadline,
    );

    assert.equal(failure.evidence, runPushFailed);
    assert.match(failure.message, /^The run's work is kept on /mu);
  });
});

/** Catches a bound only the stand-in's whole uptime could reach: a real one is a fraction. */
test("a launched pass near its deadline reports its pass", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { ran, plane } = await launchedStandIn(
      t,
      checkout,
      [verdictRun()],
      envelopeCarried({ timeoutSecsMax: nearDeadline.timeoutSecsMax }),
    );

    assert.equal(ran.code, 0, ran.stderr);
    assert.equal(planeBodies(plane, "report")[0].verdict, "Pass");
  });
});

/**
 * With no deadline to clamp it, a cap reaches the timer as it is. Catches a
 * refusal there escaping the bound and ending a pass that has already pushed.
 */
test("a bound no timer takes is a delete that failed and a pass that stands", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));

  const { runs, reported } = await workPublished(
    commandedWorker,
    commandedRun(0),
    undefined,
    { context: { asideCapMs: -1 } },
  );

  assert.equal(reported.verdict, "Pass");
  assert.equal(runs.filter(({ args }) => args.includes("push")).length, 1);
  assert.match(logged.join(""), /could not be deleted: .*out of range/u);
});

/** The directories push credentials were written in that a run left behind. */
async function asidesLeft({ workspace }) {
  return (await readdir(dirname(workspace))).filter((name) =>
    name.startsWith("chuggy-aside-"),
  );
}

test("a pass whose report is refused leaves its checkpoint to the next attempt", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);

    const refused = await standInAttempt(t, checkout, [verdictRun()], {
      reported: { status: 400, body: { action: "stop" } },
    });

    assert.match(String(refused.failure), /answered 400/u);
    assert.ok((await remoteRefs(remote)).includes(checkpointRef));
    assert.deepEqual(await asidesLeft(refused), []);

    const next = await standInAttempt(t, checkout, [verdictRun("more.txt")], {
      answer: agentAnswer({ attempt: `${fetchedAnswer.attempt}-next` }),
    });

    assert.equal(next.failure, undefined, String(next.failure));
    const [{ brief }] = await next.runtime.starts();
    assert.match(brief, /## Unfinished work from an earlier attempt/u);
    assert.ok(!(await remoteRefs(remote)).includes(checkpointRef));
  });
});

test("a pass takes its delete's credential before its report and deletes after it", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);

    const ended = await standInAttempt(t, checkout, [verdictRun()]);

    const routes = ended.plane.requests.map(({ route }) => route);
    assert.ok(routes.lastIndexOf("credential") < routes.indexOf("report"));
    assert.ok(!(await remoteRefs(checkout.remote)).includes(checkpointRef));
    assert.deepEqual(await asidesLeft(ended), []);
  });
});

test("a delete's credential that cannot be had leaves the checkpoint and the pass", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));
    const pushing = [];

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [verdictRun()],
      {
        write: async (file, password, options) => {
          if (password === pushToken && pushing.push(file) > 1)
            throw new Error("no room to write");
          await writeFile(file, password, options);
        },
      },
    );

    passStands(failure, plane);
    assert.ok((await remoteRefs(checkout.remote)).includes(checkpointRef));
    assert.ok(
      logged.some((line) =>
        line.includes("could not be deleted: no room to write"),
      ),
    );
  });
});

test("a stream unreadable after its result still says what the runtime said, scrubbed", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const [frame] = revokedRun().frames;
    const said = { ...frame, result: `${frame.result} ${secret}` };

    const { failure } = await standInAttempt(t, checkout, [
      { work: "echo half > half.txt", frames: [said, "not a frame"], exit: 1 },
    ]);

    assert.match(
      failure.message,
      /^Claude Code emitted invalid streaming JSON$/mu,
    );
    assert.match(failure.message, /OAuth access token has been revoked/u);
    assert.ok(!failure.message.includes(secret));
    assert.match(failure.message, /^The run's work is kept on /mu);
  });
});

/** Catches a resumed process read by the frame the one before it ended on. */
test("a resumed process whose stream breaks says nothing the last process said", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const sentence = "what the limited process said";
    const [rejected, refused, result] = limitFrames;

    const { failure } = await standInAttempt(t, checkout, [
      {
        frames: [rejected, refused, { ...result, result: sentence }],
        exit: 1,
      },
      { frames: ["not a frame"], exit: 1 },
    ]);

    assert.match(failure.message, /emitted invalid streaming JSON/u);
    assert.ok(!failure.message.includes(sentence), failure.message);
  });
});

/** Catches a stopped runtime's end waiting on whatever it left holding its pipe. */
test("a run whose stream breaks ends at once, whatever still holds its pipe", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const began = Date.now();

    const { failure } = await standInAttempt(t, checkout, [
      { holder: "sleep 6", frames: ["not a frame"], exit: 1 },
    ]);

    assert.match(failure.message, /emitted invalid streaming JSON/u);
    assert.ok(Date.now() - began < 4_500, "the run waited on its pipe");
  });
});

test("a held line goes through the scrub, in the transcript and in the log", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));
    const [rejected, ...rest] = limitFrames;
    const named = {
      ...rejected,
      rate_limit_info: { ...rejected.rate_limit_info, rateLimitType: secret },
    };

    const { failure, plane } = await standInAttempt(t, checkout, [
      { frames: [named, ...rest], exit: 1 },
      verdictRun(),
    ]);

    passStands(failure, plane);
    assert.ok(
      logged.some((line) => line.includes("held")),
      logged.join(""),
    );
    assert.ok(!logged.join("").includes(secret));
    assert.ok(!transcriptSent(plane).includes(secret));
  });
});

test("a command saying more than a buffer holds is stopped and fails as `command` does", async (t) => {
  const directory = await suiteDirectory(t, "chuggy-stopped-");
  const marker = join(directory, "outlived");

  await assert.rejects(
    commandStopped(new globalThis.AbortController().signal)("sh", [
      "-c",
      `head -c 20000000 /dev/zero; sleep 1; touch '${marker}'`,
    ]),
    { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" },
  );

  await wait(1_200);
  await assert.rejects(stat(marker), { code: "ENOENT" });
});

/** Catches an evaluator deleting what a ticket's next work attempt goes on from. */
test("an evaluation that passes leaves the ticket's checkpoint", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await standInAttempt(t, checkout, [revokedRun()]);
    const { stdout: before } = await git("git", ["rev-parse", checkpointRef], {
      cwd: checkout.remote,
    });

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [verdictRun("evaluator.txt")],
      { answer: agentAnswer({ taskKind: "Evaluation", stage: 1 }) },
    );

    assert.equal(failure, undefined, String(failure));
    assert.equal(planeBodies(plane, "report")[0].verdict, "Pass");
    const { stdout: after } = await git("git", ["rev-parse", checkpointRef], {
      cwd: checkout.remote,
    });
    assert.equal(after, before);
  });
});

/** A workspace whose push aside takes its credential from `refresh`. */
function apartMinting(refresh, discard = async () => {}) {
  return { refreshApart: async () => ({ refresh, discard }) };
}

/** Catches a mint the bound gave up on arming the delete while the report was out. */
test("a mint answered after its bound deletes nothing", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));
  const refreshed = [];

  const { runs, reported } = await workPublished(
    commandedWorker,
    commandedRun(0),
    undefined,
    {
      context: { asideCapMs: 20 },
      reporting: () => wait(150),
      workspace: apartMinting(async () => {
        await wait(60);
        refreshed.push("minted");
        return process.env;
      }),
    },
  );

  assert.equal(reported.verdict, "Pass");
  assert.deepEqual(refreshed, ["minted"]);
  assert.equal(runs.filter(({ args }) => args.includes("push")).length, 1);
  assert.match(
    logged.join(""),
    /could not be deleted: it was stopped after 20 ms/u,
  );
});

/**
 * An upload past its size keeps only the end of an error text. Catches what a
 * remote said pushing the run's own failure out of it, and the line saying why
 * the push failed going with the rest of the flood.
 */
test("a flood from a remote leaves the run's failure in what is uploaded, and says why", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await remoteRefuses(
      checkout.remote,
      "pre-receive",
      `${remoteSays(6_000_000)}; exit 1`,
    );

    const { failure } = await standInAttempt(t, checkout, [revokedRun()]);

    const uploaded = (await uploadedError(failure.message)).toString("utf8");
    assert.match(uploaded, /^Claude Code exited 1$/mu);
    assert.ok(uploaded.includes(revokedSentence));
    assert.match(
      uploaded,
      /^The run's work could not be kept: ! \[remote rejected\]/mu,
    );
  });
});

/** Catches a cut made first, which leaves the start of a secret no scrub can match. */
test("a failure is scrubbed before it is cut", async (t) => {
  const logged = [];
  t.mock.method(process.stderr, "write", (text) => logged.push(text));
  const pushes = [];

  await workPublished(
    commandedWorker,
    commandedRun(0),
    async () => {
      if (pushes.push("push") === 1) return { stdout: "" };
      throw new Error(
        `${"x".repeat(workFailureSaidCharsMax - 4)}${secret}xxxxxxxx`,
      );
    },
    { context: { scrub: (text) => text.replaceAll(secret, "held") } },
  );

  assert.match(logged.join(""), /could not be deleted: x+held\n\(the rest/u);
  assert.ok(!logged.join("").includes(secret.slice(0, 4)));
});

/**
 * A mint for the delete can stall for its whole bound. Catches the lease stopped
 * before it, when a plane that hears no beat can take a pass's lease away.
 */
test("the lease beats through a stalled mint for the delete and stops before the report", async () => {
  const order = [];
  let beat;
  const stopLease = keepWorkerLease(task, "bearer", {
    request: async () => order.push("beat"),
    setInterval: (heartbeat) => {
      beat = heartbeat;
    },
    clearInterval: () => {
      beat = undefined;
      order.push("lease stopped");
    },
  });

  await workPublished(commandedWorker, commandedRun(0), undefined, {
    context: { stopLease },
    reporting: async () => order.push("report"),
    workspace: apartMinting(async () => {
      order.push("mint stalls");
      beat?.();
      await wait(20);
      order.push("mint answers");
      return process.env;
    }),
  });

  assert.deepEqual(order, [
    "mint stalls",
    "beat",
    "mint answers",
    "lease stopped",
    "report",
  ]);
});

/** Catches a lease refused at its stop leaving behind what the delete took. */
test("a lease refused at its stop still removes the delete's credential", async () => {
  const discarded = [];

  await assert.rejects(
    workPublished(commandedWorker, commandedRun(0), undefined, {
      context: {
        stopLease: async () => {
          throw new Error("the lease is gone");
        },
      },
      workspace: apartMinting(
        async () => process.env,
        async () => discarded.push("credential"),
      ),
    }),
    /the lease is gone/u,
  );

  assert.deepEqual(discarded, ["credential"]);
});

/**
 * A writer the group's kill cannot reach says on past the bound, and a string
 * holds only so much. Catches that being held, which ends the whole process with
 * an error nothing catches, so this runs in a process of its own. The writer is
 * done once it has said more than a string holds, so no clock is involved.
 */
test("what a writer outside the group says past the bound is dropped", async () => {
  const writer = `require("node:child_process").spawn("sh", ["-c", "head -c ${String(constants.MAX_STRING_LENGTH + 1)} /dev/zero >&2"], { detached: true, stdio: ["ignore", "ignore", "inherit"] }).unref()`;
  const entrypoint = new URL("./entrypoint.mjs", import.meta.url).href;

  const { stdout } = await git(process.execPath, [
    "--input-type=module",
    "--eval",
    `import { commandStopped } from ${JSON.stringify(entrypoint)};
     const failed = await commandStopped(new AbortController().signal)(
       process.execPath,
       ["--eval", ${JSON.stringify(writer)}],
     ).catch((failure) => failure);
     process.stdout.write(failed.code);`,
  ]);

  assert.equal(stdout, "ERR_CHILD_PROCESS_STDIO_MAXBUFFER");
});

/** Catches a hook left in the workspace refusing the keep, or the restore after it. */
test("a hook setup installs refuses neither a keep nor the restore after it", async (t) => {
  await inCheckout(async (checkout) => {
    const { remote } = checkout;
    await targetPushed(checkout);
    const hook = ".git/hooks/reference-transaction";
    const worker = {
      ...fetchedAnswer.worker,
      setup: [`printf '#!/bin/sh\\nexit 1\\n' > ${hook} && chmod +x ${hook}`],
    };

    const kept = await standInAttempt(t, checkout, [revokedRun()], {
      answer: agentAnswer({ worker }),
    });

    assert.match(kept.failure.message, /^The run's work is kept on /mu);
    assert.ok((await remoteRefs(remote)).includes(checkpointRef));

    const { runtime } = await standInAttempt(t, checkout, [revokedRun()], {
      answer: agentAnswer({
        attempt: `${fetchedAnswer.attempt}-next`,
        worker,
      }),
    });

    const [{ brief }] = await runtime.starts();
    assert.match(brief, /## Unfinished work from an earlier attempt/u);
  });
});

/** The ref every work task below names as what its core merges in. */
const targetRef = fetchedAnswer.targetMerge.ref;

/**
 * `path` written as `content` and committed on top of the remote's `ref`, the
 * target where named no other, from `checkout`'s own directory: the target
 * moving on, as another ticket's landing moves it. Its commit.
 */
async function targetMoved(
  { remote, directory },
  path,
  content,
  ref = targetRef,
) {
  await git("git", ["fetch", "--quiet", remote, ref], { cwd: directory });
  await git("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], {
    cwd: directory,
  });
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), content);
  await git("git", ["add", path], { cwd: directory });
  await git("git", [...author, "commit", "--quiet", "-m", "target"], {
    cwd: directory,
  });
  await git("git", ["push", "--quiet", remote, `HEAD:${ref}`], {
    cwd: directory,
  });
  return headOf(directory);
}

/** The shell lines a stand-in's work runs to move the target as `targetMoved` does. */
function targetMovedWork(
  { remote, directory },
  path,
  content,
  ref = targetRef,
) {
  const at = (args) => `git -C ${shellWord(directory)} ${args}`;
  return [
    at(`fetch --quiet ${shellWord(remote)} ${ref}`),
    at("checkout --quiet --detach FETCH_HEAD"),
    `mkdir -p ${shellWord(dirname(join(directory, path)))}`,
    `printf %s ${shellWord(content)} > ${shellWord(join(directory, path))}`,
    at(`add ${shellWord(path)}`),
    at(`${author.join(" ")} commit --quiet -m target`),
    at(`push --quiet ${shellWord(remote)} HEAD:${ref}`),
  ].join(" && ");
}

/** The commit the remote's target is at. */
async function targetTip(remote) {
  const { stdout } = await git("git", ["rev-parse", targetRef], {
    cwd: remote,
  });
  return stdout.trim();
}

/** The candidate a passing attempt pushed: its commit, and the merges between `base` and it. */
async function candidatePushed(remote, base) {
  const refs = await remoteRefs(remote);
  const [commit, ref] =
    refs
      .split("\n")
      .find((line) => line.includes("/attempts/"))
      ?.split(/\s+commit\s+/u) ?? [];
  assert.ok(ref !== undefined, refs);
  const { stdout: merges } = await git(
    "git",
    ["rev-list", "--merges", `${base}..${commit}`],
    { cwd: remote },
  );
  return { commit, merges: merges.split("\n").filter((line) => line !== "") };
}

/** Whether `ancestor` is in `commit`'s history on `remote`. */
async function remoteHolds(remote, ancestor, commit) {
  return git("git", ["merge-base", "--is-ancestor", ancestor, commit], {
    cwd: remote,
  }).then(
    () => true,
    () => false,
  );
}

/** A stand-in's work resolving README.md to `both` and marking it resolved. */
const readmeResolved = "printf 'both\\n' > README.md && git add README.md";

/**
 * Catches a target merged before the agent runs left out of what it builds on,
 * merged by a fast-forward or a rebase, or a candidate that no longer descends
 * from where the attempt started.
 */
test("a target that moved before the attempt is merged in before the agent runs, and the candidate builds on it", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const tip = await targetMoved(checkout, "target.txt", "landed\n");

    const { failure, plane } = await standInAttempt(t, checkout, [
      { work: "cp target.txt seen.txt", frames: [verdictFrame()] },
    ]);

    passStands(failure, plane);
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.equal(merges.length, 1);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    assert.ok(await remoteHolds(checkout.remote, checkout.base, commit));
    assert.equal(
      await remoteFile(checkout.remote, commit, "seen.txt"),
      "landed\n",
    );
  });
});

/**
 * The start's conflict, as a rework sees it: the attempt's base is the ticket's
 * own earlier work on README.md, and the target changed README.md too.
 */
async function reworkConflicting(checkout) {
  const { remote, directory } = checkout;
  await targetPushed(checkout);
  await writeFile(join(directory, "README.md"), "ours\n");
  await git("git", [...author, "commit", "--quiet", "-am", "ours"], {
    cwd: directory,
  });
  const base = await headOf(directory);
  await git("git", ["push", "--quiet", remote, "HEAD:refs/heads/ticket"], {
    cwd: directory,
  });
  const tip = await targetMoved(checkout, "README.md", "theirs\n");
  return { base, tip };
}

/**
 * Catches a conflict at the start aborted, pushed with its markers, or left to
 * an agent never told it is there.
 */
test("a start whose merge conflicts leaves it to the agent, briefed, and pushes what the agent resolved", async (t) => {
  await inCheckout(async (checkout) => {
    const { base, tip } = await reworkConflicting(checkout);

    const { failure, plane, runtime } = await standInAttempt(
      t,
      { remote: checkout.remote, base },
      [{ work: readmeResolved, frames: [verdictFrame()] }],
    );

    passStands(failure, plane);
    const [{ brief }] = await runtime.starts();
    assert.match(brief, /## A merge of the target branch is in progress/u);
    assert.ok(brief.includes(`${targetRef} at ${tip}`), brief);
    assert.match(brief, /^- README\.md$/mu);
    const { commit, merges } = await candidatePushed(checkout.remote, base);
    assert.equal(merges.length, 1);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    assert.equal(
      await remoteFile(checkout.remote, commit, "README.md"),
      "both\n",
    );
  });
});

/**
 * Catches the work of an attempt whose start conflicted committed with the
 * merge, past the project's hooks, rather than in the candidate's own commit.
 */
test("a start conflict's merge commits its resolution alone, and the rest of the work meets the project's hooks", async (t) => {
  await inCheckout(async (checkout) => {
    const { base } = await reworkConflicting(checkout);
    const work = `${readmeResolved} && echo done > work.txt && git add --all`;

    const { failure, plane } = await standInAttempt(
      t,
      { remote: checkout.remote, base },
      [{ work, frames: [verdictFrame()] }],
    );

    passStands(failure, plane);
    const { commit, merges } = await candidatePushed(checkout.remote, base);
    assert.equal(merges.length, 1);
    assert.notEqual(merges[0], commit);
    assert.equal(
      await remoteFile(checkout.remote, merges[0], "README.md"),
      "both\n",
    );
    assert.equal(
      await remoteFile(checkout.remote, merges[0], "work.txt"),
      undefined,
    );
    assert.equal(
      await remoteFile(checkout.remote, commit, "work.txt"),
      "done\n",
    );

    const hooks = await suiteDirectory(t, "chuggy-hooks-");
    await writeFile(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n");
    await chmod(join(hooks, "pre-commit"), 0o755);
    const refused = await standInAttempt(
      t,
      { remote: checkout.remote, base },
      [{ work, frames: [verdictFrame()] }],
      {
        answer: agentAnswer({
          attempt: `${fetchedAnswer.attempt}-next`,
          worker: {
            ...fetchedAnswer.worker,
            setup: [`git config core.hooksPath '${hooks}'`],
          },
        }),
      },
    );

    assert.ok(
      refused.failure instanceof RunStepFailure,
      String(refused.failure),
    );
    assert.equal(refused.failure.evidence, runCommitFailed);
  });
});

/** Catches a target that moved during the run left unmerged, or merged without the work committed under it. */
test("a target that moved while the agent worked is merged on top of the work before the push", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane, runtime } = await standInAttempt(t, checkout, [
      {
        work: `echo done > done.txt && ${targetMovedWork(checkout, "target.txt", "landed\n")}`,
        frames: [verdictFrame()],
      },
    ]);

    passStands(failure, plane);
    assert.equal((await runtime.starts()).length, 1);
    const tip = await targetTip(checkout.remote);
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.deepEqual(merges, [commit]);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    for (const [path, content] of [
      ["done.txt", "done\n"],
      ["target.txt", "landed\n"],
    ])
      assert.equal(
        await remoteFile(checkout.remote, commit, path),
        content,
        path,
      );
  });
});

/**
 * Catches the end's commit of the work, made where the target moved, failing
 * as no step, so that whether the target moved decides how a refusal of the
 * project's hooks is labelled.
 */
test("a target that moved while the agent worked is merged on a work commit that is the commit step", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const hooks = await suiteDirectory(t, "chuggy-hooks-");
    await writeFile(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n");
    await chmod(join(hooks, "pre-commit"), 0o755);

    const { failure } = await standInAttempt(
      t,
      checkout,
      [
        {
          work: `echo done > done.txt && ${targetMovedWork(checkout, "target.txt", "landed\n")}`,
          frames: [verdictFrame()],
        },
      ],
      {
        answer: agentAnswer({
          worker: {
            ...fetchedAnswer.worker,
            setup: [`git config core.hooksPath '${hooks}'`],
          },
        }),
      },
    );

    assert.ok(failure instanceof RunStepFailure, String(failure));
    assert.equal(failure.evidence, runCommitFailed);
    const refs = await remoteRefs(checkout.remote);
    assert.ok(!refs.includes("/attempts/"), refs);
  });
});

/** Catches a target that cannot be fetched, at the start or the end, ending the attempt rather than being logged. */
test("a target that cannot be fetched is logged at the start and the end, and the work is pushed without it", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [verdictRun()],
      {
        answer: agentAnswer({
          targetMerge: {
            ...fetchedAnswer.targetMerge,
            ref: "refs/heads/never-pushed",
          },
        }),
      },
    );

    passStands(failure, plane);
    const said = logged.join("");
    assert.match(
      said,
      /the target refs\/heads\/never-pushed could not be fetched, so this attempt runs without merging it/u,
    );
    assert.match(
      said,
      /the target refs\/heads\/never-pushed could not be fetched, so the work is pushed without merging it/u,
    );
    const { merges } = await candidatePushed(checkout.remote, checkout.base);
    assert.deepEqual(merges, []);
  });
});

/** Catches a check stage fetching or merging the target its work task names, at its start or its end. */
test("a Commands work task naming a target that moved fetches and merges nothing", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await targetMoved(checkout, "target.txt", "landed\n");
    const commanded = {
      ...fetchedAnswer,
      worker: {
        ...fetchedAnswer.worker,
        mode: { type: "Commands", commands: ["test ! -e target.txt"] },
      },
    };

    const { failure, plane, workspace } = await standInAttempt(
      t,
      checkout,
      [],
      { answer: commanded },
    );

    assert.equal(failure, undefined, String(failure));
    assert.equal(planeBodies(plane, "report")[0].verdict, "Pass");
    const { stdout: fetched } = await git(
      "git",
      ["for-each-ref", "refs/chuggy/"],
      { cwd: jobRepositoryDirectory(workspace) },
    );
    assert.equal(fetched, "");
  });
});

/** A run that changes README.md while the target changes it too, and passes. */
function conflictingRun(checkout) {
  return {
    work: `echo ours > README.md && ${targetMovedWork(checkout, "README.md", "theirs\n")}`,
    frames: [verdictFrame()],
  };
}

/**
 * Catches an end conflict pushed with its markers, a resume in another
 * conversation or told the limit's prompt, and a nudge naming neither the
 * target, its commit nor the files.
 */
test("an end merge that conflicts resumes the agent's conversation, naming the target, its commit and the files, and pushes what it resolved", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane, runtime } = await standInAttempt(t, checkout, [
      conflictingRun(checkout),
      { work: readmeResolved, frames: [verdictFrame()] },
    ]);

    passStands(failure, plane);
    const tip = await targetTip(checkout.remote);
    const [, resumed] = await runtime.starts();
    assert.deepEqual(resumed.argv.slice(-2), ["--resume", limitSession]);
    assert.equal(
      resumed.brief,
      targetMergeMovedNudge({ named: targetRef, tip, paths: ["README.md"] }),
    );
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.deepEqual(merges, [commit]);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    assert.equal(
      await remoteFile(checkout.remote, commit, "README.md"),
      "both\n",
    );
  });
});

/** A verdict frame that passes, having spent `turns` turns and `input` input tokens to `costUsd` in all. */
function spentFrame(turns, input, costUsd) {
  return {
    ...verdictFrame(),
    num_turns: turns,
    total_cost_usd: costUsd,
    usage: { input_tokens: input, output_tokens: turns },
  };
}

/** Catches a resumed turn's result replacing the run's totals rather than adding to them. */
test("an end merge that conflicts reports the totals of its first turn and the resumed one", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane } = await standInAttempt(t, checkout, [
      { ...conflictingRun(checkout), frames: [spentFrame(5, 500, 1)] },
      { work: readmeResolved, frames: [spentFrame(1, 100, 1.25)] },
    ]);

    passStands(failure, plane);
    const [totals] = planeBodies(plane, "runTotals");
    assert.equal(totals.turns, 6);
    assert.equal(totals.tokensInput, 600);
    assert.equal(totals.tokensOutput, 6);
    assert.equal(totals.costUsdMicros, 1_250_000);
  });
});

/** Catches a run carrying only the turn before its last resumed one. */
test("an end conflict resolved on a later nudge reports the totals of every turn", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane, runtime } = await standInAttempt(t, checkout, [
      { ...conflictingRun(checkout), frames: [spentFrame(5, 500, 1)] },
      { frames: [spentFrame(2, 20, 1.5)] },
      { work: readmeResolved, frames: [spentFrame(1, 100, 1.75)] },
    ]);

    passStands(failure, plane);
    assert.equal((await runtime.starts()).length, 3);
    const [totals] = planeBodies(plane, "runTotals");
    assert.equal(totals.turns, 8);
    assert.equal(totals.tokensInput, 620);
    assert.equal(totals.tokensOutput, 8);
    assert.equal(totals.costUsdMicros, 1_750_000);
  });
});

/** That an attempt ended lost, reported no verdict, and pushed nothing at all. */
async function lostPushingNothing(failure, plane, remote) {
  assert.ok(failure instanceof Error, String(failure));
  assert.equal(planeBodies(plane, "report").length, 0);
  const refs = await remoteRefs(remote);
  assert.ok(!refs.includes("/attempts/"), refs);
  assert.ok(!refs.includes(checkpointRef), refs);
}

/**
 * Catches an unresolved conflict pushed, kept on a checkpoint or reported as a
 * failed task, a resume past the cap, and a second nudge that says the target
 * moved again rather than that conflicts are left.
 */
test("an end conflict the agent never resolves resumes it up to the cap and then loses the attempt, pushing nothing", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const idle = Array.from({ length: targetMergeNudgesMax }, () => ({
      frames: [verdictFrame()],
    }));

    const { failure, plane, runtime } = await standInAttempt(t, checkout, [
      conflictingRun(checkout),
      ...idle,
    ]);

    await lostPushingNothing(failure, plane, checkout.remote);
    assert.match(
      failure.message,
      new RegExp(
        `unresolved in README\\.md after ${String(targetMergeNudgesMax)} resumed turns`,
        "u",
      ),
    );
    const starts = await runtime.starts();
    assert.equal(starts.length, 1 + targetMergeNudgesMax);
    const tip = await targetTip(checkout.remote);
    assert.equal(
      starts[2].brief,
      targetMergeConflictNudge({
        named: targetRef,
        tip,
        paths: ["README.md"],
      }),
    );
  });
});

/** Catches a resumed turn that did not pass being pushed because the files it left are resolved. */
test("an end conflict whose resumed turn does not pass loses the attempt, pushing nothing", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane, runtime } = await standInAttempt(t, checkout, [
      conflictingRun(checkout),
      { work: readmeResolved, frames: [verdictFrame("Fail")] },
    ]);

    await lostPushingNothing(failure, plane, checkout.remote);
    assert.ok(failure instanceof TargetMergeUnresolved, String(failure));
    assert.match(failure.message, /resumed turn ended Fail/u);
    assert.equal((await runtime.starts()).length, 2);
  });
});

/** The thread a Codex stand-in's runs say they run in. */
const codexThread = "019a0000-0000-7000-8000-0000000000aa";

/** A Codex process's frames: its thread started, then `verdict`. */
function codexThreadFrames(verdict = "Pass") {
  return [
    { type: "thread.started", thread_id: codexThread },
    codexVerdict(verdict),
  ];
}

/**
 * Catches a Codex thread lost to an end conflict, resumed in a new thread or
 * told nothing, or its resumed turn's resolution not pushed.
 */
test("a Codex run whose end merge conflicts resumes its thread with the nudge, and the resumed turn resolves it", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const { ran, runtime } = await launchedStandIn(
      t,
      checkout,
      [
        { frames: ["codex-cli 0.169.0"] },
        {
          work: `echo ours > README.md && ${targetMovedWork(checkout, "README.md", "theirs\n")}`,
          frames: codexThreadFrames(),
        },
        { work: readmeResolved, frames: codexThreadFrames() },
      ],
      envelopeCarried(),
      codexLaunched,
    );

    assert.equal(ran.code, 0, ran.stderr);
    const tip = await targetTip(checkout.remote);
    const starts = await runtime.starts();
    assert.equal(starts.length, 3);
    const { argv } = starts[2];
    assert.equal(argv[0], "exec");
    assert.deepEqual(argv.slice(-4), [
      "resume",
      "--",
      codexThread,
      targetMergeMovedNudge({ named: targetRef, tip, paths: ["README.md"] }),
    ]);
    assert.ok(argv.includes("--output-schema"), argv.join(" "));
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.deepEqual(merges, [commit]);
    assert.equal(
      await remoteFile(checkout.remote, commit, "README.md"),
      "both\n",
    );
  });
});

/** Catches a Codex thread resumed past the cap, or its unresolved conflict pushed. */
test("a Codex end conflict the agent never resolves resumes it up to the cap and then loses the attempt, pushing nothing", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const idle = Array.from({ length: targetMergeNudgesMax }, () => ({
      frames: codexThreadFrames(),
    }));
    const { ran, plane, runtime } = await launchedStandIn(
      t,
      checkout,
      [
        { frames: ["codex-cli 0.169.0"] },
        {
          work: `echo ours > README.md && ${targetMovedWork(checkout, "README.md", "theirs\n")}`,
          frames: codexThreadFrames(),
        },
        ...idle,
      ],
      envelopeCarried(),
      codexLaunched,
    );

    assert.notEqual(ran.code, 0);
    assert.match(
      ran.stderr,
      new RegExp(
        `unresolved in README\\.md after ${String(targetMergeNudgesMax)} resumed turns`,
        "u",
      ),
    );
    assert.equal((await runtime.starts()).length, 2 + targetMergeNudgesMax);
    await lostPushingNothing(new Error(ran.stderr), plane, checkout.remote);
  });
});

/** Catches a merge made where the work already holds the target, which would add an empty merge to every candidate. */
test("a workspace already holding the target's tip merges nothing, at the start or the end", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, plane } = await standInAttempt(t, checkout, [
      verdictRun(),
    ]);

    passStands(failure, plane);
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.deepEqual(merges, []);
    const { stdout: parent } = await git("git", ["rev-parse", `${commit}^`], {
      cwd: checkout.remote,
    });
    assert.equal(parent.trim(), checkout.base);
  });
});

/** Catches a task naming no `targetMerge` merging its `targetRef`, or the remote's default branch, in its place. */
test("a work task naming only a targetRef fetches and merges nothing", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await targetMoved(checkout, "target.txt", "landed\n");
    const unnamed = agentAnswer();
    delete unnamed.targetMerge;
    assert.equal(unnamed.targetRef, targetRef);

    const { failure, plane, workspace } = await standInAttempt(
      t,
      checkout,
      [verdictRun()],
      { answer: unnamed },
    );

    passStands(failure, plane);
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.deepEqual(merges, []);
    assert.equal(
      await remoteFile(checkout.remote, commit, "target.txt"),
      undefined,
    );
    const { stdout: fetched } = await git(
      "git",
      ["for-each-ref", "refs/chuggy/"],
      { cwd: jobRepositoryDirectory(workspace) },
    );
    assert.equal(fetched, "");
  });
});

/** A work task whose `targetMerge` is the fixture's over `fields`, naming no `pushPathsRefused`. */
function mergeAnswer(fields) {
  const answer = agentAnswer({
    targetMerge: { ...fetchedAnswer.targetMerge, ...fields },
  });
  delete answer.pushPathsRefused;
  return answer;
}

/** A path GitHub refuses a push changing where the job may not write pipelines. */
const workflowPath = ".github/workflows/ci.yml";

/** How a worker's own merge of a commit is run, as a briefing tells the agent to. */
const workerMerge = "git -c user.name=worker -c user.email=worker@invalid";

/**
 * A failed landing's change: `path` written as `content` on top of `from`, on
 * a branch of its own the remote holds, as the attempt that made it left it.
 * Its commit.
 */
async function landingChange({ remote, directory }, from, path, content) {
  await git("git", ["checkout", "--quiet", "--detach", from], {
    cwd: directory,
  });
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), content);
  await git("git", ["add", path], { cwd: directory });
  await git("git", [...author, "commit", "--quiet", "-m", "the change"], {
    cwd: directory,
  });
  await git(
    "git",
    ["push", "--quiet", remote, "HEAD:refs/heads/earlier-attempt"],
    { cwd: directory },
  );
  return headOf(directory);
}

/** The parent `commit` merged in, on `remote`. */
async function mergedIn(remote, commit) {
  const { stdout } = await git("git", ["rev-parse", `${commit}^2`], {
    cwd: remote,
  });
  return stdout.trim();
}

/**
 * Catches `targetRef` merged where `targetMerge.ref` names another ref, and
 * `HEAD` read as a branch of that name rather than the one the remote
 * defaults to, at the start or the end, or named as `HEAD` in the log.
 */
test("a targetMerge naming HEAD merges origin's default branch at the start and the end, whatever targetRef names", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const trunk = "refs/heads/trunk";
    await git(
      "git",
      ["push", "--quiet", checkout.remote, `${checkout.base}:${trunk}`],
      { cwd: checkout.directory },
    );
    await git("git", ["symbolic-ref", "HEAD", trunk], { cwd: checkout.remote });
    const first = await targetMoved(checkout, "first.txt", "first\n", trunk);
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [
        {
          work: `echo done > done.txt && ${targetMovedWork(checkout, "second.txt", "second\n", trunk)}`,
          frames: [verdictFrame()],
        },
      ],
      { answer: mergeAnswer({ ref: "HEAD" }) },
    );

    passStands(failure, plane);
    const { stdout: second } = await git("git", ["rev-parse", trunk], {
      cwd: checkout.remote,
    });
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.equal(merges.length, 2);
    assert.ok(await remoteHolds(checkout.remote, first, commit));
    assert.ok(await remoteHolds(checkout.remote, second.trim(), commit));
    const said = logged.join("");
    assert.ok(
      said.includes(
        `merged origin's default branch at ${first} into the workspace`,
      ),
      said,
    );
    assert.ok(
      said.includes(
        `merged origin's default branch at ${second.trim()}, which moved past the work`,
      ),
      said,
    );
  });
});

/** Catches a review merging the target its task names, which it evaluates as it was handed. */
test("an evaluation naming a targetMerge whose target moved fetches and merges nothing", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await targetMoved(checkout, "target.txt", "landed\n");

    const { runtime, workspace } = await standInAttempt(
      t,
      checkout,
      [verdictRun()],
      { answer: agentAnswer({ taskKind: "Evaluation" }) },
    );

    const [{ brief }] = await runtime.starts();
    assert.doesNotMatch(brief, /## A merge of/u);
    const { stdout: fetched } = await git(
      "git",
      ["for-each-ref", "refs/chuggy/"],
      { cwd: jobRepositoryDirectory(workspace) },
    );
    assert.equal(fetched, "");
  });
});

/**
 * Catches a workflow change merged into a job that cannot push one, at the
 * start or the end, which would have GitHub refuse the push whole, and an
 * agent not told why its target is missing.
 */
test("a target holding a workflow change an unwritable job cannot push is merged neither at the start, which the briefing says, nor at the end, and the work is pushed", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const first = await targetMoved(checkout, workflowPath, "on: push\n");
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));

    const { failure, plane, runtime } = await standInAttempt(
      t,
      checkout,
      [
        {
          work: `echo done > done.txt && ${targetMovedWork(checkout, ".github/workflows/second.yml", "on: pull_request\n")}`,
          frames: [verdictFrame()],
        },
      ],
      { answer: mergeAnswer({ pipelinesWritable: false }) },
    );

    passStands(failure, plane);
    const [{ brief }] = await runtime.starts();
    assert.match(brief, /## The target branch was not merged/u);
    assert.ok(brief.includes(`${targetRef} at ${first}`), brief);
    assert.ok(brief.includes(`- ${workflowPath}`), brief);
    assert.match(brief, /Say in your report that the target holds/u);
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.deepEqual(merges, []);
    assert.equal(
      await remoteFile(checkout.remote, commit, "done.txt"),
      "done\n",
    );
    assert.equal(
      await remoteFile(checkout.remote, commit, workflowPath),
      undefined,
    );
    assert.match(
      logged.join(""),
      /second\.yml, which this job cannot push, so the work is pushed without merging it/u,
    );
  });
});

/**
 * Catches the workflow check withholding a target from a job that may write
 * pipelines, or one whose change is elsewhere from a job that may not.
 */
test("a target is merged where the job may write pipelines, or where its change is outside .github/workflows/", async (t) => {
  for (const [path, pipelinesWritable] of [
    [workflowPath, true],
    ["target.txt", false],
  ])
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const tip = await targetMoved(checkout, path, "landed\n");

      const { failure, plane } = await standInAttempt(
        t,
        checkout,
        [verdictRun()],
        { answer: mergeAnswer({ pipelinesWritable }) },
      );

      passStands(failure, plane);
      const { commit, merges } = await candidatePushed(
        checkout.remote,
        checkout.base,
      );
      assert.equal(merges.length, 1, path);
      assert.ok(await remoteHolds(checkout.remote, tip, commit), path);
      assert.equal(
        await remoteFile(checkout.remote, commit, path),
        "landed\n",
        path,
      );
    });
});

/**
 * What a forge answers a push carrying a workflow change, a merge counted by
 * what it brings in against its first parent as GitHub counts it; the target's
 * own ref, which the suite moves, is let through.
 */
const workflowsBroughtRefusal = `while read -r _ new ref; do
  [ "$ref" = "${targetRef}" ] && continue
  for commit in $(git rev-list "$new" --not --all); do
    if git diff --name-only "$commit^" "$commit" | grep -q '^.github/workflows/'; then
      echo "refusing to allow a GitHub App to create or update workflow without workflows permission" >&2
      exit 1
    fi
  done
done`;

/**
 * Catches a task's `pushPathsRefused` ignored, at the start or the end, by a
 * job whose binding alone would merge: the merge would bring in a change its
 * push is refused, and the run would be lost.
 */
test("a target changing a path the task's push may not change is merged neither at the start nor at the end, and the work is pushed", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    await remoteRefuses(
      checkout.remote,
      "pre-receive",
      workflowsBroughtRefusal,
    );
    const first = await targetMoved(checkout, workflowPath, "on: push\n");
    const second = ".github/workflows/second.yml";
    const logged = [];
    t.mock.method(process.stderr, "write", (text) => logged.push(text));

    const { failure, plane } = await standInAttempt(
      t,
      checkout,
      [
        {
          work: `echo done > done.txt && ${targetMovedWork(checkout, second, "on: pull_request\n")}`,
          frames: [verdictFrame()],
        },
      ],
      {
        answer: {
          ...mergeAnswer({ pipelinesWritable: true }),
          pushPathsRefused: [".github/workflows/"],
        },
      },
    );

    passStands(failure, plane);
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.deepEqual(merges, []);
    assert.equal(
      await remoteFile(checkout.remote, commit, "done.txt"),
      "done\n",
    );
    const said = logged.join("");
    assert.ok(
      said.includes(
        `${targetRef} at ${first} changes ${workflowPath}, which this job cannot push, so this attempt runs without merging it`,
      ),
      said,
    );
    const tip = await targetTip(checkout.remote);
    assert.ok(
      said.includes(
        `${targetRef} at ${tip} changes ${workflowPath}, ${second}, which this job cannot push, so the work is pushed without merging it`,
      ),
      said,
    );
  });
});

/**
 * Catches `pushPathsRefused` withholding a target whose changes are all
 * elsewhere, and a task naming none withholding one from a job that may write
 * pipelines: each is merged at the start and the end as it was before.
 */
test("a target is merged at the start and the end where its changes are outside the task's refused paths or the task names none", async (t) => {
  for (const [path, refused] of [
    ["target.txt", { pushPathsRefused: [".github/workflows/"] }],
    [workflowPath, {}],
  ])
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      if (refused.pushPathsRefused !== undefined)
        await remoteRefuses(
          checkout.remote,
          "pre-receive",
          workflowsBroughtRefusal,
        );
      const first = await targetMoved(checkout, path, "first\n");

      const { failure, plane } = await standInAttempt(
        t,
        checkout,
        [
          {
            work: `echo done > done.txt && ${targetMovedWork(checkout, `${path}.second`, "second\n")}`,
            frames: [verdictFrame()],
          },
        ],
        {
          answer: { ...mergeAnswer({ pipelinesWritable: true }), ...refused },
        },
      );

      passStands(failure, plane);
      const { commit, merges } = await candidatePushed(
        checkout.remote,
        checkout.base,
      );
      assert.equal(merges.length, 2, path);
      assert.ok(await remoteHolds(checkout.remote, first, commit), path);
      assert.ok(
        await remoteHolds(
          checkout.remote,
          await targetTip(checkout.remote),
          commit,
        ),
        path,
      );
    });
});

/**
 * Catches a failed landing's rework that cannot push the tree it needs run
 * anyway, or ended as anything but the push step, with a reason naming
 * neither the files nor the setting.
 */
test("a failed landing whose target or change carries a workflow change an unwritable job cannot push ends at the push step before its agent runs", async (t) => {
  for (const [changed, moved] of [
    [workflowPath, "target.txt"],
    ["change.txt", workflowPath],
  ])
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const change = await landingChange(
        checkout,
        checkout.base,
        changed,
        "change\n",
      );
      await targetMoved(checkout, moved, "landed\n");

      const { failure, runtime } = await standInAttempt(
        t,
        checkout,
        [verdictRun()],
        { answer: mergeAnswer({ pipelinesWritable: false, change }) },
      );

      assert.ok(failure instanceof RunStepFailure, String(failure));
      assert.equal(failure.evidence, runPushFailed);
      assert.ok(failure.message.includes(workflowPath), failure.message);
      assert.match(
        failure.message,
        /binding does not let its jobs change them/u,
      );
      assert.equal((await runtime.starts()).length, 0);
      const refs = await remoteRefs(checkout.remote);
      assert.ok(!refs.includes("/attempts/"), refs);
    });
});

/** Catches a failed landing's change left for the agent to merge, merged before the target, or merged without its own commit. */
test("a failed landing's change is merged at the start, after the target, keeping its commits", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const change = await landingChange(
      checkout,
      checkout.base,
      "change.txt",
      "change\n",
    );
    const tip = await targetMoved(checkout, "target.txt", "landed\n");

    const { failure, plane, runtime } = await standInAttempt(
      t,
      checkout,
      [{ work: "cp change.txt seen.txt", frames: [verdictFrame()] }],
      { answer: mergeAnswer({ change }) },
    );

    passStands(failure, plane);
    const [{ brief }] = await runtime.starts();
    assert.doesNotMatch(brief, /## A merge of/u);
    const { commit, merges } = await candidatePushed(
      checkout.remote,
      checkout.base,
    );
    assert.equal(merges.length, 2);
    assert.equal(await mergedIn(checkout.remote, merges[0]), change);
    assert.equal(await mergedIn(checkout.remote, merges[1]), tip);
    assert.equal(
      await remoteFile(checkout.remote, commit, "seen.txt"),
      "change\n",
    );
  });
});

/** Catches a failed landing's change whose merge conflicts aborted, or left to an agent never told what it is. */
test("a failed landing's change whose merge conflicts is left in progress for the agent, briefed with its commit and files", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);
    const change = await landingChange(
      checkout,
      checkout.base,
      "README.md",
      "change\n",
    );
    const tip = await targetMoved(checkout, "README.md", "target\n");

    const { failure, plane, runtime } = await standInAttempt(
      t,
      { remote: checkout.remote, base: tip },
      [{ work: readmeResolved, frames: [verdictFrame()] }],
      { answer: mergeAnswer({ change }) },
    );

    passStands(failure, plane);
    const [{ brief }] = await runtime.starts();
    assert.match(
      brief,
      /## A merge of the failed landing's change is in progress/u,
    );
    assert.ok(brief.includes(`at commit ${change}`), brief);
    assert.match(brief, /^- README\.md$/mu);
    const { commit, merges } = await candidatePushed(checkout.remote, tip);
    assert.equal(merges.length, 1);
    assert.equal(await mergedIn(checkout.remote, merges[0]), change);
    assert.equal(
      await remoteFile(checkout.remote, commit, "README.md"),
      "both\n",
    );
  });
});

/**
 * Catches a failed landing's change the clone does not hold ending the
 * attempt on a git error, rather than the attempt running on the target
 * without it, whether or not the job may write pipelines.
 */
test("a failed landing's change the clone does not hold is logged and the attempt runs on the target without it", async (t) => {
  const change = "0123456789abcdef0123456789abcdef01234567";
  for (const pipelinesWritable of [true, false])
    await inCheckout(async (checkout) => {
      await targetPushed(checkout);
      const tip = await targetMoved(checkout, "target.txt", "landed\n");
      const logged = [];
      t.mock.method(process.stderr, "write", (text) => logged.push(text));

      const { failure, plane, runtime } = await standInAttempt(
        t,
        checkout,
        [verdictRun()],
        { answer: mergeAnswer({ pipelinesWritable, change }) },
      );

      passStands(failure, plane);
      const [{ brief }] = await runtime.starts();
      assert.doesNotMatch(brief, /## A merge of/u);
      const { merges } = await candidatePushed(checkout.remote, checkout.base);
      assert.equal(merges.length, 1);
      assert.equal(await mergedIn(checkout.remote, merges[0]), tip);
      assert.ok(
        logged
          .join("")
          .includes(
            `the failed landing's change ${change} is not in the clone, so this attempt runs without merging it`,
          ),
        logged.join(""),
      );
    });
});

/**
 * Catches a failed landing's change merged on top of a target merge still in
 * progress, or left unmerged with no word of it to the agent.
 */
test("a target merge that conflicts leaves a failed landing's change unmerged, the briefing naming it as the agent's to merge", async (t) => {
  await inCheckout(async (checkout) => {
    const { base, tip } = await reworkConflicting(checkout);
    const change = await landingChange(
      checkout,
      base,
      "change.txt",
      "change\n",
    );
    const concluded = `${workerMerge} commit --quiet --no-edit`;
    const merged = `${workerMerge} merge --quiet --no-ff --no-edit ${change}`;

    const { failure, plane, runtime } = await standInAttempt(
      t,
      { remote: checkout.remote, base },
      [
        {
          work: `${readmeResolved} && ${concluded} && ${merged}`,
          frames: [verdictFrame()],
        },
      ],
      { answer: mergeAnswer({ change }) },
    );

    passStands(failure, plane);
    const [{ brief }] = await runtime.starts();
    assert.match(brief, /## A merge of the target branch is in progress/u);
    assert.ok(
      brief.includes(
        `The failed landing's change, at commit ${change}, is not merged: it is yours to merge once this merge is concluded.`,
      ),
      brief,
    );
    assert.ok(brief.includes(`merge --no-ff --no-edit ${change}`), brief);
    const { commit } = await candidatePushed(checkout.remote, base);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    assert.ok(await remoteHolds(checkout.remote, change, commit));
    assert.equal(
      await remoteFile(checkout.remote, commit, "README.md"),
      "both\n",
    );
  });
});

/**
 * Catches a failed landing's change the start left to the agent pushed
 * without, where the agent left the target's conflict to the end's nudge and
 * so never merged the change.
 */
test("a failed landing's change left to an agent that resolved the target's conflict only when nudged is merged by the core at the end", async (t) => {
  await inCheckout(async (checkout) => {
    const { base, tip } = await reworkConflicting(checkout);
    const change = await landingChange(
      checkout,
      base,
      "change.txt",
      "change\n",
    );

    const { failure, plane, runtime } = await standInAttempt(
      t,
      { remote: checkout.remote, base },
      [verdictRun(), { work: readmeResolved, frames: [verdictFrame()] }],
      { answer: mergeAnswer({ change }) },
    );

    passStands(failure, plane);
    const [, resumed] = await runtime.starts();
    assert.equal(
      resumed.brief,
      targetMergeConflictNudge({
        named: targetRef,
        tip,
        paths: ["README.md"],
      }),
    );
    assert.equal((await runtime.starts()).length, 2);
    const { commit } = await candidatePushed(checkout.remote, base);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    assert.ok(await remoteHolds(checkout.remote, change, commit));
    assert.equal(
      await remoteFile(checkout.remote, commit, "change.txt"),
      "change\n",
    );
  });
});

/**
 * Catches a failed landing's change the start left to the agent pushed
 * without, where the agent concluded the target's merge and passed without
 * merging the change.
 */
test("a failed landing's change left to an agent that concluded the target's merge alone is merged by the core at the end, with no turn of the agent's", async (t) => {
  await inCheckout(async (checkout) => {
    const { base, tip } = await reworkConflicting(checkout);
    const change = await landingChange(
      checkout,
      base,
      "change.txt",
      "change\n",
    );
    const concluded = `${workerMerge} commit --quiet --no-edit`;

    const { failure, plane, runtime } = await standInAttempt(
      t,
      { remote: checkout.remote, base },
      [{ work: `${readmeResolved} && ${concluded}`, frames: [verdictFrame()] }],
      { answer: mergeAnswer({ change }) },
    );

    passStands(failure, plane);
    assert.equal((await runtime.starts()).length, 1);
    const { commit, merges } = await candidatePushed(checkout.remote, base);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    assert.ok(await remoteHolds(checkout.remote, change, commit));
    assert.ok(
      (
        await Promise.all(
          merges.map((merge) => mergedIn(checkout.remote, merge)),
        )
      ).includes(change),
    );
  });
});

/**
 * Catches a failed landing's change the core merges at the end pushed with its
 * conflict's markers, or left to an agent not told what it is merging.
 */
test("a failed landing's change the core merges at the end that conflicts resumes the agent with the change's nudge, and pushes what it resolved", async (t) => {
  await inCheckout(async (checkout) => {
    const { base, tip } = await reworkConflicting(checkout);
    const change = await landingChange(checkout, base, "README.md", "change\n");
    const concluded = `${workerMerge} commit --quiet --no-edit`;
    const settled = "printf 'all\\n' > README.md && git add README.md";

    const { failure, plane, runtime } = await standInAttempt(
      t,
      { remote: checkout.remote, base },
      [
        { work: `${readmeResolved} && ${concluded}`, frames: [verdictFrame()] },
        { work: settled, frames: [verdictFrame()] },
      ],
      { answer: mergeAnswer({ change }) },
    );

    passStands(failure, plane);
    const [, resumed] = await runtime.starts();
    assert.equal(
      resumed.brief,
      targetMergeChangeNudge({ tip: change, paths: ["README.md"] }),
    );
    const { commit } = await candidatePushed(checkout.remote, base);
    assert.ok(await remoteHolds(checkout.remote, tip, commit));
    assert.ok(await remoteHolds(checkout.remote, change, commit));
    assert.equal(
      await remoteFile(checkout.remote, commit, "README.md"),
      "all\n",
    );
  });
});

/** Catches a failed task's kept branch carrying a merge, which a non-Pass verdict never makes. */
test("a failing work attempt merges nothing at its end, whatever the target did", async (t) => {
  await inCheckout(async (checkout) => {
    await targetPushed(checkout);

    const { failure, runtime } = await standInAttempt(t, checkout, [
      {
        work: `echo half > half.txt && ${targetMovedWork(checkout, "target.txt", "landed\n")}`,
        frames: [verdictFrame("Fail")],
      },
    ]);

    assert.equal(failure, undefined, String(failure));
    assert.equal((await runtime.starts()).length, 1);
    const kept = (await remoteRefs(checkout.remote))
      .split("\n")
      .find((line) => line.includes("/attempts/"))
      ?.split(/\s+/u)[0];
    assert.ok(kept !== undefined);
    assert.equal(
      await remoteFile(checkout.remote, kept, "target.txt"),
      undefined,
    );
  });
});

/** A commit of `files` on the checkout's `HEAD`, left as `HEAD` and named. */
async function committedFiles(directory, files, message) {
  for (const [path, content] of Object.entries(files))
    await writeFile(join(directory, path), content);
  await git("git", ["add", "--all"], { cwd: directory });
  await git("git", [...author, "commit", "-m", message], { cwd: directory });
  return headOf(directory);
}

/** A plane serving one commanded task of `taskKind` that leaves a file where its command runs, and an input pinning `base` of `remote` beside `references`. */
function recheckPlane(taskKind, remote, base, references) {
  return servedPlane((route) => {
    switch (route) {
      case "task":
        return {
          status: 200,
          body: workTaskAnswerSchema.parse({
            ...fetchedAnswer,
            taskKind,
            worker: {
              mode: {
                type: "Commands",
                commands: ["echo ran > workload-ran"],
              },
              setup: [],
              files: [],
            },
          }),
        };
      case "input": {
        const input = inputAnswer(remote, base);
        input.body.references.push(
          ...references.map((entry, index) => ({
            ordinal: 3 + index,
            ...entry,
          })),
        );
        return input;
      }
      case "credential":
        return {
          status: 200,
          body: { ...minted, expiresAtMs: 1_900_000_000_000 },
        };
      case "report":
        return { status: 202, body: { action: "stop" } };
      default:
        return { status: 204 };
    }
  });
}

/**
 * One commanded attempt at a task of `taskKind` in a real checkout whose target
 * is `base` after `build` has made it and returned the commit a re-check names,
 * over a plane whose input carries `references(recheck, base)`: the report the
 * plane took, whether the workload ran, and the commit's parents.
 */
async function recheckAttempt(taskKind, build, references) {
  let outcome;
  await inCheckout(async ({ remote, directory, base: origin }) => {
    await git("git", ["push", remote, `${origin}:refs/heads/main`], {
      cwd: directory,
    });
    const { base, recheck } = await build(directory, origin);
    await git("git", ["checkout", "--detach", base], { cwd: directory });
    const plane = await recheckPlane(taskKind, remote, base, [
      ...references(recheck, base),
    ]);
    const root = await mkdtemp(join(tmpdir(), "chuggy-recheck-"));
    try {
      const served = { ...envelope, callbackUrl: plane.url };
      const { task } = await envelopeTask(served);
      await workerAttempt(envelopeLaunch(served, task), {
        minted: root,
        write: async () => undefined,
        clone: async () => directory,
      });
      const report = plane.requests.find(
        ({ route }) => route === "report",
      ).body;
      const commit = report.source?.commit;
      outcome = {
        report,
        ran: await readFile(join(directory, "workload-ran"), "utf8").then(
          () => true,
          () => false,
        ),
        refs: await remoteRefs(remote),
        base,
        recheck,
        tree: (
          await git("git", ["rev-parse", "HEAD^{tree}"], { cwd: directory })
        ).stdout.trim(),
        parents:
          commit === undefined
            ? undefined
            : (
                await git("git", ["rev-list", "--parents", "-n", "1", commit], {
                  cwd: directory,
                })
              ).stdout
                .trim()
                .split(" ")
                .slice(1),
      };
    } finally {
      await plane.close();
      await rm(root, { recursive: true, force: true });
    }
  });
  return outcome;
}

/** The accepted commit already holds the target: target T, accepted A above it. */
async function recheckContained(directory) {
  const base = await committedFiles(directory, { "target.txt": "t\n" }, "t");
  const recheck = await committedFiles(directory, { "a.txt": "a\n" }, "a");
  return { base, recheck };
}

/** The target moved past the base the accepted commit started from, without touching its files. */
async function recheckMoved(directory, origin) {
  const recheck = await committedFiles(directory, { "a.txt": "a\n" }, "a");
  await git("git", ["checkout", "--detach", origin], { cwd: directory });
  const base = await committedFiles(directory, { "target.txt": "t\n" }, "t");
  return { base, recheck };
}

/** The target moved and changed what the accepted commit changed. */
async function recheckConflicting(directory, origin) {
  const recheck = await committedFiles(directory, { "README.md": "a\n" }, "a");
  await git("git", ["checkout", "--detach", origin], { cwd: directory });
  const base = await committedFiles(directory, { "README.md": "t\n" }, "t");
  return { base, recheck };
}

const recheckReference = (recheck) => [{ kind: "Recheck", reference: recheck }];

/**
 * Catches a re-check that runs the workload where the accepted commit already
 * holds the target, or reports anything but that commit as the source.
 */
test("a Recheck whose commit already holds the target re-reports it and runs no workload", async () => {
  const run = await recheckAttempt("Work", recheckContained, recheckReference);

  assert.equal(run.ran, false);
  assert.equal(run.report.verdict, "Pass");
  assert.equal(run.report.source.commit, run.recheck);
  assert.equal(run.report.source.base, run.base);
  assert.match(run.refs, new RegExp(run.recheck, "u"));
});

/**
 * Catches a moved target left unmerged, a merge that is not a merge commit, or
 * a workload run for it.
 */
test("a Recheck whose target moved reports a --no-ff merge of the target into it and runs no workload", async () => {
  const run = await recheckAttempt("Work", recheckMoved, recheckReference);

  assert.equal(run.ran, false);
  assert.equal(run.report.verdict, "Pass");
  assert.deepEqual(run.parents.toSorted(), [run.base, run.recheck].toSorted());
});

/**
 * Catches a conflicting re-check reported, or one that leaves the workspace
 * anywhere but at the target the workload then starts from.
 */
test("a Recheck whose merge conflicts falls through to the workload at the target", async () => {
  const run = await recheckAttempt(
    "Work",
    recheckConflicting,
    recheckReference,
  );

  assert.equal(run.ran, true);
  assert.equal(run.report.verdict, "Pass");
  assert.deepEqual(run.parents, [run.base]);
});

/** Catches a re-check inferred from the commits' shape rather than named. */
test("a work task without a Recheck reference runs its workload though the target is contained", async () => {
  const run = await recheckAttempt("Work", recheckContained, () => []);

  assert.equal(run.ran, true);
  assert.notEqual(run.report.source.commit, run.recheck);
});

/** Catches a tree reported without the reference, or none reported with it. */
test("an evaluation reports the tree it evaluated only when its input carries an ExpectedTree", async () => {
  const named = await recheckAttempt("Evaluation", recheckContained, () => [
    { kind: "ExpectedTree", reference: "f".repeat(40) },
  ]);
  const unnamed = await recheckAttempt(
    "Evaluation",
    recheckContained,
    () => [],
  );

  assert.equal(named.report.evaluatedTree, named.tree);
  assert.ok(!Object.hasOwn(unnamed.report, "evaluatedTree"));
});
