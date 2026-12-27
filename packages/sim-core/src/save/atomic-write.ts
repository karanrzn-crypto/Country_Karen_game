/**
 * packages/sim-core/src/save/atomic-write.ts — the atomic save writer:
 * temp file in the SAME directory, flush, rename commit (WBS-004024,
 * AUTO-056, RISK-016).
 *
 * The contract (frozen):
 *   1. temp path = target path + ".tmp-sav" — a FIXED suffix in the SAME
 *      directory. Same directory ⇒ same filesystem ⇒ rename(2) is atomic;
 *      a cross-filesystem rename can leave a half-written target (the
 *      WBS-004024 planned-risk note), and the same-directory rule closes
 *      it by construction. No clocks, no randomness — the temp name is a
 *      pure function of the target path (determinism, CS-05/CS-06).
 *   2. a stale temp (left over from a previous crash) is removed BEFORE
 *      the new write, so the fixed name can never collide with debris.
 *   3. write temp → flush temp → rename temp over the target. A crash at
 *      ANY point before the rename leaves the PREVIOUS file untouched
 *      and readable; the rename itself is the single atomic commit step.
 *   4. injected faults propagate — the writer NEVER swallows an error and
 *      never "cleans up" after a crash (a real crash cannot run cleanup
 *      code; pretending otherwise would hide debris). The next successful
 *      write removes the stale temp first (step 2) and ends with zero
 *      temp files.
 *
 * The writer is host-adapter driven: sim-core stays free of node:fs —
 * the app host injects the real filesystem (or the Worker host injects
 * the Origin Private File System), tests inject the fault-injected
 * in-memory adapter (WBS-004024 verification).
 *
 * Backup rotation is a P27 task and is NOT implemented here.
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** The fixed temp-file suffix (same directory as the target — see above). */
export const TEMP_SUFFIX = ".tmp-sav";

/**
 * The host-injected file adapter (node:fs, OPFS, or the fault-injected
 * test double). Every method mirrors the POSIX-shaped operation exactly
 * once — the writer calls them in the frozen order write → flush → rename.
 */
export interface AtomicFileAdapter {
  /** Write the full buffer to the path (create/truncate). */
  writeFileSync(path: string, data: Uint8Array): void;
  /** Flush the file's buffers to storage (fsync). */
  flushFileSync(path: string): void;
  /** Atomically move a path over another (rename(2), same filesystem). */
  renameSync(from: string, to: string): void;
  /** Remove a path (ENOENT-safe: missing paths are a no-op). */
  unlinkSync(path: string): void;
  /** Whether a path exists. */
  existsSync(path: string): boolean;
}

/** What a successful write reports back (the status view model fields). */
export interface AtomicWriteReport {
  /** The target path the data was committed to. */
  readonly targetPath: string;
  /** The temp path that staged the data (already renamed away on return). */
  readonly tempPath: string;
  /** Bytes committed. */
  readonly bytesWritten: number;
}

/** Compute the temp path of a target (exported for the same-directory test). */
export function tempPathFor(targetPath: string): string {
  return `${targetPath}${TEMP_SUFFIX}`;
}

/** Validate the target path shape at the boundary (fail fast, typed). */
function assertTargetPath(targetPath: string): void {
  if (typeof targetPath !== "string" || targetPath.length < 1) {
    throw new CorruptInputError("ERR_WRITE_PATH", `atomic write target path must be a non-empty string, got ${JSON.stringify(targetPath)}`);
  }
  if (targetPath.includes("\u0000")) {
    throw new CorruptInputError("ERR_WRITE_PATH", `atomic write target path contains a NUL byte: ${JSON.stringify(targetPath)}`);
  }
}

/**
 * Atomically write `data` to `targetPath`:
 *
 *   assert target → (remove stale temp) → write temp → flush temp →
 *   rename temp over target (the commit) → report
 *
 * Any thrown error propagates untouched (E-FAULT semantics): the target
 * still holds the PREVIOUS save — that is the whole point of the dance.
 */
export function atomicWriteFile(
  adapter: AtomicFileAdapter,
  targetPath: string,
  data: Uint8Array,
): AtomicWriteReport {
  assertTargetPath(targetPath);
  if (!(data instanceof Uint8Array)) {
    throw new CorruptInputError("ERR_WRITE_DATA", `atomic write data must be a Uint8Array, got ${Object.prototype.toString.call(data)}`);
  }
  const tempPath = tempPathFor(targetPath);
  // step 2 — a stale temp from a previous crash never survives to the rename
  if (adapter.existsSync(tempPath)) {
    adapter.unlinkSync(tempPath);
  }
  // step 3 — stage the data in the same directory
  adapter.writeFileSync(tempPath, data);
  // step 4 — flush to storage (a "successful" write that never hit the
  // disk is not a save — AUTO-056)
  adapter.flushFileSync(tempPath);
  // step 5 — THE atomic commit: rename(2) over the target
  adapter.renameSync(tempPath, targetPath);
  return { targetPath, tempPath, bytesWritten: data.length };
}
