import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Row } from "./audit.js";
type Report = (title: string, rows: Row[]) => void;
import { performance } from "node:perf_hooks";
export async function probe(
  paths: string[],
  preflightOrigin: string | undefined,
  report: Report,
  rounds = 5,
) {
  if (paths.length !== 2) throw Error();
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 25) throw Error();
  const targets = paths.map((raw) => {
    const u = new URL(raw);
    if (
      u.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
      u.username ||
      u.password ||
      u.hash ||
      u.search
    )
      throw Error();
    return u;
  });
  const preflight = preflightOrigin ? new URL(preflightOrigin) : null;
  if (
    preflight &&
    (preflight.origin !== targets[0].origin ||
      preflight.href !== preflight.origin + "/")
  )
    throw Error();
  const median = (a: number[]) =>
    [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  async function hit(i: number) {
    const options = i === 1 && preflight;
    const start = performance.now();
    try {
      const r = await fetch(targets[i], {
        method: options ? "OPTIONS" : "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
        headers: options
          ? {
              Origin: options.origin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "authorization,content-type",
            }
          : {},
      });
      const allows = (field: string, value: string) =>
        (r.headers.get("access-control-allow-" + field) || "")
          .toLowerCase()
          .split(",")
          .map((v) => v.trim())
          .includes(value);
      const origin = r.headers.get("access-control-allow-origin");
      const ok =
        r.ok &&
        (!options ||
          ((origin === options.origin || origin === "*") &&
            allows("methods", "post") &&
            allows("headers", "authorization") &&
            allows("headers", "content-type")));
      const reader = r.body?.getReader();
      const digest = createHash("sha256");
      let size = 0;
      if (reader)
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          digest.update(value);
          size += value.length;
          if (size > 2097152) {
            await reader.cancel();
            throw Error();
          }
        }
      return {
        start,
        end: performance.now(),
        status: r.status,
        digest: digest.digest("hex"),
        ok,
      };
    } catch {
      return { start, end: performance.now(), status: 0, ok: false };
    }
  }
  type Sample = Awaited<ReturnType<typeof hit>>;
  const solo: Sample[][] = [[], []],
    paired: Sample[][] = [[], []];
  const rows: Row[] = [];
  let overlap = 0;
  for (let j = 0; j < rounds; j++) {
    for (const i of [j % 2, 1 - (j % 2)]) solo[i].push(await hit(i));
    const [a, b] = await Promise.all([hit(0), hit(1)]);
    paired[0].push(a);
    paired[1].push(b);
    if (
      a.status &&
      b.status &&
      Math.min(a.end, b.end) > Math.max(a.start, b.start)
    )
      overlap++;
  }
  for (const i of [0, 1]) {
    const baseline = solo[i],
      parallel = paired[i];
    const latency = (a: Sample[]) =>
      median(a.map((s) => s.end - s.start)).toFixed(1) + " ms";
    const failures = (a: Sample[]) => a.filter((s) => !s.ok).length;
    const delta = parallel.filter(
      (s) => !baseline.some((b) => b.status === s.status),
    ).length;
    const body =
      new Set(baseline.map((s) => s.digest)).size > 1
        ? "variable baseline"
        : parallel.some((s) => s.digest !== baseline[0].digest)
          ? "changed"
          : "stable";
    rows.push({
      endpoint:
        (i ? "Backend " : "Frontend ") +
        (i && preflight ? "OPTIONS" : "GET") +
        " :" +
        (targets[i].port || 80),
      body,
      soloMedian: latency(baseline),
      pairedMedian: latency(parallel),
      soloFailures: failures(baseline),
      pairedFailures: failures(parallel),
      statuses: [
        ...new Set([...baseline, ...parallel].map((s) => s.status || "error")),
      ].join(","),
      result: failures(baseline)
        ? "Baseline failed"
        : failures(parallel) || delta || body === "changed"
          ? "Review paired responses"
          : overlap !== rounds
            ? "Coverage incomplete"
            : "Checks passed",
    });
  }
  const title =
    "Client overlap " +
    overlap +
    "/" +
    rounds +
    " · body | solo median | paired median | solo failures | paired failures | HTTP";
  report(title, rows);
  if (rows.some((r) => r.result !== "Checks passed")) process.exitCode = 2;
}

import { isDeepStrictEqual } from "node:util";
export function verifyRuns(files: string[], report: Report) {
  type Entry = {
    group: string;
    batch: number;
    worker: number;
    start: number;
    end: number;
    expected: unknown;
    actual: unknown;
    mode?: string;
  };
  const groups = new Map<string, Map<number, Entry[]>>();
  for (const file of files) {
    const entries = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(entries) || !entries.length) throw Error();
    for (const e of entries) {
      if (
        !e ||
        typeof e.group !== "string" ||
        !e.group.trim() ||
        !Number.isSafeInteger(e.batch) ||
        !Number.isSafeInteger(e.worker) ||
        !Number.isFinite(e.start) ||
        !Number.isFinite(e.end) ||
        e.end <= e.start ||
        !Object.hasOwn(e, "expected") ||
        !Object.hasOwn(e, "actual") ||
        !["serial", "parallel", undefined].includes(e.mode)
      )
        throw Error();
      const batches = groups.get(e.group) ?? new Map<number, Entry[]>();
      const batch = batches.get(e.batch) ?? [];
      if (batch.some((r) => r.worker === e.worker)) throw Error();
      batch.push(e);
      batches.set(e.batch, batch);
      groups.set(e.group, batches);
    }
  }
  if (!groups.size) throw Error();
  const rows: Row[] = [];
  for (const [group, batches] of groups) {
    let samples = 0,
      mismatches = 0,
      overlaps = 0;
    const mode = batches.values().next().value![0].mode ?? "parallel";
    for (const batch of batches.values()) {
      let end = -Infinity,
        overlap = false;
      for (const item of batch.sort((a, b) => a.start - b.start)) {
        if ((item.mode ?? "parallel") !== mode) throw Error();
        if (item.start < end) overlap = true;
        end = Math.max(end, item.end);
        samples++;
        if (!isDeepStrictEqual(item.expected, item.actual)) mismatches++;
      }
      if (overlap) overlaps++;
    }
    const coverage =
      mode === "serial" ? overlaps === 0 : overlaps === batches.size;
    const result = mismatches
      ? "Mismatch"
      : !coverage
        ? "Timing inconclusive"
        : "Passed";
    if (!coverage || mismatches) process.exitCode = 2;
    rows.push({
      group,
      mode,
      samples: samples + " samples",
      overlap: overlaps + "/" + batches.size + " batches overlapped",
      mismatches: mismatches + " mismatches",
      result,
    });
  }
  report("Recorded outcomes", rows);
}
