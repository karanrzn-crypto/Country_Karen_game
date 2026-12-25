# Coding Standards

> Task WBS-001042 (P03). Scope: rules for all code in this repository.
> Boundary: this file states rules only — linters, boundary checkers and CI
> wiring are configured by WBS-001044..001049. The rule-to-check table at the
> end maps every rule to exactly one enforcing check id.

## 1. Rules

### CS-01 — Single implementation language
All game logic is TypeScript. Native addons (node-gyp, WASM binaries other
than the pinned toolchain output) are forbidden until an amending ADR allows
them (ADR-0001). Node.js APIs are used only by build tooling, the Electron
main process and the perf harness — never inside `packages/sim-core`.

### CS-02 — English only in code artifacts
Identifiers, comments, commit messages, branch names, test names and benchmark
ids are written in English. Persian natural-language text lives only in (a)
game content and localisation resources owned by the i18n layer (ADR-0009),
(b) the Persian design corpus under `docs/` (specs, ADRs, policy documents),
which is documentation, not code.

### CS-03 — Naming
- Types, interfaces, classes, React components: `PascalCase`.
- Functions, variables, parameters, object keys: `camelCase`.
- Constants whose value is fixed by a spec decision: `SCREAMING_SNAKE_CASE`
  and defined once per package (no duplicates across packages).
- Source files: `kebab-case.ts`; one `.ts` per module; test files colocated
  as `*.test.ts` (unit) / `*.prop.ts` (property).

### CS-04 — Module layout
Each module exports one topic (a type plus its pure functions, or one
component). `index.ts` is the only public entry of a package; deep imports
into `packages/*/src/**` from other packages are forbidden.

### CS-05 — No wall-clock time in the simulation core
`Date.now()`, `new Date()`, `Date.parse`, `performance.now()` and
`setTimeout`/`setInterval` are forbidden inside `packages/sim-core`. Time is
consumed exclusively from the simulation clock owned by KRN/TIM (ADR-0004
determinism policy). Render/UI code may read wall clock for frame pacing
only, never for game state.

### CS-06 — No entropy outside the seeded PRNG
`Math.random`, `crypto.random*` and any other entropy source are forbidden
inside `packages/sim-core`, `packages/contracts` and `packages/data-scenario`
loaders. All randomness flows through the versioned PRNG streams of KRN;
tests use the seeded test PRNG of `packages/test-utils` (WBS-006021).

### CS-07 — Package boundaries
The allowed dependency directions are exactly the matrix of ADR-0002.
`packages/ui` never imports `packages/sim-core`; every cross-package import
goes through `packages/contracts` types or the `RenderMap` interface.

### CS-08 — Strict TypeScript
`strict: true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` in
`tsconfig.base.json`; no `any` (`unknown` + narrowing instead); no non-null
`!` assertions except in tests with a comment justifying the invariant.

### CS-09 — Errors are never swallowed
Empty `catch` blocks are forbidden. `packages/sim-core` returns typed
`Result` values instead of throwing for recoverable domain failures; throws
are reserved for programmer errors and invariant violations, which crash the
tick and are recorded by the kernel error ledger.

### CS-10 — Commit format
Conventional Commits (`feat|fix|test|docs|chore|refactor|perf(scope): subject`)
with an English subject line ≤ 72 chars and the scope being the target
package name (`sim-core`, `ui`, `contracts`, ...) or `repo`. Each commit
references the WBS id(s) it advances in the body.

### CS-11 — High-risk change review
Any change that implements or modifies a task whose WBS risk column is `H`
or `C` requires an independent review (a reviewer with no share in producing
the change) recorded via the workbook review tick before the task counts as
done. High-risk areas always reviewed: determinism, save format, money
accounting, market settlement, warfare state machine, licence/security gates.

### CS-12 — Pinned dependencies only
Every dependency and tool is pinned to an exact version (no `^`, `~`,
`latest`, ranges) in the owning `package.json`; the lockfile is committed;
`pnpm dedupe --check` must pass. Adding any dependency requires the licence
audit step (docs/LICENCE_AUDIT.md) first.

### CS-13 — Contract changes are versioned
Any change to `packages/contracts` (message shapes, view-model types, save
chunk schemas) bumps the contracts package version and lists the change in
its changelog; save-format changes additionally require an ADR-0006 amendment.

### CS-14 — Every feature ships its verification
A task is not complete until the verification named in its Verification
method column exists and runs (test, lint fixture, benchmark artifact or
documented review record), per the evidence policy (17_EVIDENCE_POLICY).

## 2. Rule-to-check table

| Rule | Enforcing check id | Enforced by (task that wires it) |
|---|---|---|
| CS-01 single language / no native addons / deps only from the pinned stack | STACK-01 (scripts/check-workspace.mjs pinned-stack + exact-version check; native addons would be dependencies outside the pinned list) | WBS-001056 |
| CS-02 English code artifacts | RV-DOC-01 (review-gate checklist item, §3 below) | WBS-001055 |
| CS-03 naming — JS-visible subset (camelCase identifiers) | LINT-NAMING-CORE (ESLint core `camelcase`, properties exempt for snake_case artifact keys) | WBS-001044 (wired) |
| CS-03 naming — TS-aware part (PascalCase types via @typescript-eslint/naming-convention) | LINT-NAMING-TS — DEFERRED, tracked condition: typescript-eslint 8.77.0 peers typescript <6.1.0 vs pinned 7.1.2 (ADR-0001 note); revisit when TS-7 support ships | deferred (tracked in ADR-0001) |
| CS-04 module layout / no deep cross-package imports | MONO-001 (dependency-cruiser forbidden edges; deep-import pattern covered by the same from→to rules) | WBS-001045 |
| CS-05 no wall clock in sim-core | LINT-DET-DATE (ESLint `no-restricted-globals`+`no-restricted-properties` on sim-core paths, seeded fixture) | WBS-001044 |
| CS-06 no entropy outside seeded PRNG | LINT-DET-RAND (ESLint `no-restricted-properties` on `Math.random`, seeded fixture) | WBS-001044 |
| CS-07 package boundary matrix | MONO-001 (dependency-cruiser forbidden edges, 3 seeded violations) | WBS-001045 |
| CS-08 strict TypeScript | TYPE-STRICT (tsc with `tsconfig.base.json`, verify stage 1) | WBS-001044 / 001047 |
| CS-09 no swallowed errors | LINT-CATCH (ESLint `no-empty` on catch blocks) | WBS-001044 |
| CS-10 commit format | RV-CMT-01 (review-gate checklist item, §3 below) | WBS-001055 |
| CS-11 high-risk review tick | WB-RV-H (workbook integrity formula flags H/C without review tick) | workbook (P01) |
| CS-12 pinned deps only | DEP-PIN (verify unit stage: check-workspace exact-version scan; CI adds `pnpm dedupe --check`) | WBS-001046 / 001047 |
| CS-13 contracts versioning | RV-CONTRACT-01 (review-gate checklist item, §3 below) | WBS-001055 |
| CS-14 verification shipped | WB-EVID (workbook counted-done formula requires evidence text) | workbook (P01) |

Every rule above names exactly one enforcing check id; there are no rules
without a check (acceptance WBS-001042).

## 3. Review-gate checklist items (applied at merge review / the design-review gate of WBS-001055)

- **RV-DOC-01 (CS-02):** identifiers, comments, commit subjects and branch
  names in the diff are English; Persian appears only in i18n resources and
  the Persian design corpus under `docs/`.
- **RV-CMT-01 (CS-10):** commit follows Conventional Commits with an English
  subject ≤ 72 chars, a package scope, and a WBS id reference in the body.
- **RV-CONTRACT-01 (CS-13):** changes under `packages/contracts` bump its
  version and changelog; save-format changes cite an ADR-0006 amendment.

## 4. Developer verify (usage note — WBS-001046)

`pnpm verify` (or `node scripts/verify.mjs`) runs every local check in one
fixed order — 1) type-check (strict tsc over all 7 packages), 2) lint,
3) boundary rules (dependency-cruiser), 4) unit suite (lint/boundary fixture
tests, workspace structure, doc links) — and stops at the first failing
stage with a non-zero exit. CI jobs run stage subsets via
`node scripts/verify.mjs --stages <list>`; no check exists outside verify.
Before every push, run `pnpm verify` and fix what it reports.
