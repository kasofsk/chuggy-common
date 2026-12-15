import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { workerPlaneUploadBytesMax } from "@chuggy/worker-contract/workerPlane";

import { publishWorkerResult } from "./entrypoint.mjs";
import { credentialScrub, runEvidenceRecorder } from "./runEvidence.mjs";

const secret = "ghs_0123456789abcdefghijklmnopqrstuvwxyz";
/** A credential shorter than what replaces it, so a scrub of it grows a text. */
const short = "pw-0123456789abc";
const redaction = "[redacted credential]";

/**
 * A command evaluation published from a checkout holding `files` beside a
 * file outside it, and what the plane was sent: the artifacts uploaded by
 * path, in order, and the manifest reported.
 */
async function handedBack({
  files = {},
  handoffPaths,
  verdict = "Pass",
  arrange = async () => undefined,
}) {
  const scratch = await mkdtemp(join(tmpdir(), "chuggy-handoffs-"));
  try {
    const directory = join(scratch, "checkout");
    await mkdir(directory);
    await writeFile(join(scratch, "outside.txt"), "outside the checkout\n");
    for (const [path, content] of Object.entries(files)) {
      await mkdir(join(directory, path, ".."), { recursive: true });
      await writeFile(join(directory, path), content);
    }
    await arrange(directory, scratch);
    const uploaded = [];
    let manifest;
    const request = async (_task, _bearer, path, init) => {
      if (path.startsWith("/v1/artifacts/"))
        uploaded.push({
          path: decodeURIComponent(path.slice("/v1/artifacts/".length)),
          body: Buffer.from(init.body),
        });
      if (path === "/v1/report") manifest = JSON.parse(init.body);
      return { ok: true, status: 204 };
    };
    const task = {
      workerPlane: { url: "http://worker-plane.test:3001" },
      taskKind: "Evaluation",
      ...(handoffPaths === undefined ? {} : { handoffPaths }),
    };
    await publishWorkerResult(
      {
        task,
        bearer: "bearer",
        evidence: runEvidenceRecorder(task, "bearer", (text) => text, {
          request,
          setInterval: () => ({ unref: () => undefined }),
          clearInterval: () => undefined,
          warn: () => undefined,
        }),
        scrub: credentialScrub([secret, short]),
        stopLease: async () => undefined,
        request,
      },
      { directory },
      {
        output: { checks: [] },
        result: { verdict, summary: "the checks ran" },
        diagnosticPath: ".chuggy/check-output.json",
      },
    );
    const handoffs = uploaded.filter(
      ({ path }) => path !== ".chuggy/check-output.json",
    );
    return { handoffs, manifest };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function digest(content) {
  return createHash("sha256").update(content).digest("hex");
}

test("a passing evaluation uploads each declared file and lists it among its handoffs in the order declared", async () => {
  const { handoffs, manifest } = await handedBack({
    files: { "plan/tfplan.txt": "plan\n", "a.json": "{}\n" },
    handoffPaths: ["plan/tfplan.txt", "a.json"],
  });

  assert.equal(manifest.verdict, "Pass");
  assert.equal(manifest.report, "the checks ran");
  assert.deepEqual(
    handoffs.map(({ path, body }) => ({ path, body: body.toString() })),
    [
      { path: "plan/tfplan.txt", body: "plan\n" },
      { path: "a.json", body: "{}\n" },
    ],
  );
  assert.deepEqual(manifest.handoffs, [
    { path: "plan/tfplan.txt", digest: digest("plan\n"), bytes: 5 },
    { path: "a.json", digest: digest("{}\n"), bytes: 3 },
  ]);
});

test("a task that names no handoffs reports as it did before handoffs were sent", async () => {
  const { handoffs, manifest } = await handedBack({
    files: { "plan.txt": "plan\n" },
  });

  assert.deepEqual(handoffs, []);
  assert.deepEqual(
    { ...manifest, diagnostics: manifest.diagnostics.map(({ path }) => path) },
    {
      version: manifest.version,
      verdict: "Pass",
      report: "the checks ran",
      handoffs: [],
      diagnostics: [".chuggy/check-output.json"],
    },
  );
});

test("a failing evaluation hands nothing back, and reads none of what it declared", async () => {
  const { handoffs, manifest } = await handedBack({
    handoffPaths: ["absent.txt"],
    verdict: "Fail",
  });

  assert.deepEqual(handoffs, []);
  assert.equal(manifest.verdict, "Fail");
  assert.equal(manifest.report, "the checks ran");
  assert.deepEqual(manifest.handoffs, []);
});

/** Each way a declared path is refused, with how its checkout is laid out and what the report says of it. */
const refusals = [
  { path: "absent.txt", said: "is missing" },
  {
    path: "plan",
    arrange: (directory) => mkdir(join(directory, "plan")),
    said: "is not a regular file",
  },
  {
    path: "loop",
    arrange: (directory) => symlink("loop", join(directory, "loop")),
    said: "is not a regular file",
  },
  {
    path: "linked.txt",
    arrange: (directory, scratch) =>
      symlink(join(scratch, "outside.txt"), join(directory, "linked.txt")),
    said: "resolves outside the checkout through a symlink",
  },
  {
    path: "out/outside.txt",
    arrange: (directory, scratch) => symlink(scratch, join(directory, "out")),
    said: "resolves outside the checkout through a symlink",
  },
  {
    path: "../outside.txt",
    said: "resolves outside the checkout through a `..` segment",
  },
  {
    path: "large.bin",
    arrange: (directory) =>
      writeFile(
        join(directory, "large.bin"),
        Buffer.alloc(workerPlaneUploadBytesMax + 1, "a"),
      ),
    said: `is larger than the upload bound of ${String(workerPlaneUploadBytesMax)} bytes`,
  },
  {
    path: "grown.txt",
    arrange: (directory) =>
      writeFile(
        join(directory, "grown.txt"),
        `${"a".repeat(workerPlaneUploadBytesMax - short.length)}${short}`,
      ),
    said: `is larger than the upload bound of ${String(workerPlaneUploadBytesMax)} bytes`,
  },
];

for (const { path, arrange, said } of refusals)
  test(`a declared ${JSON.stringify(path)} that ${said} fails the evaluation, naming it, and nothing is handed back`, async () => {
    const { handoffs, manifest } = await handedBack({
      files: { "kept.txt": "kept\n" },
      handoffPaths: ["kept.txt", path],
      arrange,
    });

    assert.equal(manifest.verdict, "Fail");
    assert.equal(
      manifest.report,
      `The handoff ${JSON.stringify(path)} ${said}. the checks ran`,
    );
    assert.deepEqual(handoffs, []);
    assert.deepEqual(manifest.handoffs, []);
  });

test("a declared file over the upload bound on disk is refused whatever the scrub leaves", async () => {
  const { handoffs, manifest } = await handedBack({
    handoffPaths: ["plan.txt"],
    arrange: (directory) =>
      writeFile(
        join(directory, "plan.txt"),
        `${secret}${"a".repeat(workerPlaneUploadBytesMax - secret.length)}END`,
      ),
  });

  assert.ok(secret.length > redaction.length);
  assert.equal(manifest.verdict, "Fail");
  assert.equal(
    manifest.report,
    `The handoff "plan.txt" is larger than the upload bound of ${String(workerPlaneUploadBytesMax)} bytes. the checks ran`,
  );
  assert.deepEqual(handoffs, []);
  assert.deepEqual(manifest.handoffs, []);
});

test("a link to a file inside the checkout hands back the file", async () => {
  const { handoffs, manifest } = await handedBack({
    files: { "plan.txt": "plan\n" },
    handoffPaths: ["linked.txt"],
    arrange: (directory) => symlink("plan.txt", join(directory, "linked.txt")),
  });

  assert.equal(manifest.verdict, "Pass");
  assert.deepEqual(
    handoffs.map(({ path, body }) => ({ path, body: body.toString() })),
    [{ path: "linked.txt", body: "plan\n" }],
  );
});

test("a declared text is scrubbed of the job's credentials and its byte order mark kept, and its bound is held on what goes up", async () => {
  const text = `\uFEFFtoken=${secret}\n`;
  const fits = `${"a".repeat(workerPlaneUploadBytesMax - redaction.length)}${short}`;
  const { handoffs, manifest } = await handedBack({
    files: { "plan.txt": text, "fits.txt": fits },
    handoffPaths: ["plan.txt", "fits.txt"],
  });

  const scrubbed = Buffer.from(`\uFEFFtoken=${redaction}\n`);
  assert.equal(manifest.verdict, "Pass");
  assert.deepEqual(handoffs[0].body, scrubbed);
  assert.equal(handoffs[1].body.byteLength, workerPlaneUploadBytesMax);
  assert.ok(handoffs[1].body.toString().endsWith(redaction));
  assert.deepEqual(manifest.handoffs[0], {
    path: "plan.txt",
    digest: digest(scrubbed),
    bytes: scrubbed.byteLength,
  });
});

test("a declared file that does not decode as UTF-8 goes up as it is", async () => {
  const binary = Buffer.concat([
    Buffer.from([0xff, 0xfe, 0x00]),
    Buffer.from(secret),
    Buffer.from([0xc3]),
  ]);
  const { handoffs, manifest } = await handedBack({
    files: { "plan.bin": binary },
    handoffPaths: ["plan.bin"],
  });

  assert.equal(manifest.verdict, "Pass");
  assert.deepEqual(handoffs[0].body, binary);
  assert.deepEqual(manifest.handoffs, [
    { path: "plan.bin", digest: digest(binary), bytes: binary.byteLength },
  ]);
});
