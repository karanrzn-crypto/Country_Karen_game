/**
 * packages/test-utils/src/fixtures/registry.ts — mini-scenario registry with
 * ids, tags and version stamps (WBS-006024).
 *
 * The registry lists the mini-scenario fixtures with globally unique ids,
 * search tags and an immutable-per-entry version stamp, and REJECTS
 * duplicates and stamp-less entries at registration time (fail fast, not at
 * lookup time). Fixture CONTENTS and retirement rules come from the data
 * policy (TST#test-data) and are out of scope here.
 */
import type { LoadedFixture } from "./loader.ts";

export class RegistryError extends Error {
  constructor(message: string) {
    super(`FixtureRegistryError: ${message}`);
    this.name = "FixtureRegistryError";
  }
}

/** One registry entry — id, tags and version stamp are all mandatory. */
export interface FixtureRecord {
  /** Unique registry id (e.g. "mini-two-provinces-v1"). Duplicate ids are rejected. */
  id: string;
  /** Search tags (class labels like C-GOLDEN, domain tags). May be empty. */
  tags: readonly string[];
  /** Version stamp — required on EVERY entry (0 entries without one). */
  version: string;
  /** What the fixture contains (the loaded value is supplied by the loader). */
  fixture?: LoadedFixture<unknown>;
  /** Free-form description for the catalogue. */
  description?: string;
}

export interface FixtureRegistry {
  /** Register an entry; rejects duplicate ids and missing version stamps. */
  register(record: FixtureRecord): void;
  /** All entries in registration order (defensive copy). */
  list(): FixtureRecord[];
  /** Entries carrying a given tag. */
  byTag(tag: string): FixtureRecord[];
  /** Look up by exact id; undefined when absent. */
  get(id: string): FixtureRecord | undefined;
  /** Number of registered entries. */
  get size(): number;
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export function createFixtureRegistry(): FixtureRegistry {
  const byId = new Map<string, FixtureRecord>();
  const order: FixtureRecord[] = [];

  return {
    register(record: FixtureRecord): void {
      if (!record.id || typeof record.id !== "string") {
        throw new RegistryError("entry id is required");
      }
      if (typeof record.version !== "string" || record.version.length === 0) {
        throw new RegistryError(`entry "${record.id}" has no version stamp (mandatory on every entry)`);
      }
      if (!VERSION_PATTERN.test(record.version)) {
        throw new RegistryError(`entry "${record.id}" version stamp "${record.version}" is not semver X.Y.Z`);
      }
      if (byId.has(record.id)) {
        throw new RegistryError(`duplicate fixture id "${record.id}" (ids are unique; version a NEW id instead)`);
      }
      const entry: FixtureRecord = { ...record, tags: [...record.tags] };
      byId.set(entry.id, entry);
      order.push(entry);
    },
    list(): FixtureRecord[] {
      return order.map((entry) => ({ ...entry }));
    },
    byTag(tag: string): FixtureRecord[] {
      return order.filter((entry) => entry.tags.includes(tag)).map((entry) => ({ ...entry }));
    },
    get(id: string): FixtureRecord | undefined {
      const entry = byId.get(id);
      return entry === undefined ? undefined : { ...entry };
    },
    get size(): number {
      return order.length;
    },
  };
}
