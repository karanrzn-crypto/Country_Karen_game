# Parked CI workflows — blocked on PAT `workflow` scope (WBS-001047/001048/001049/001052)

These three workflow files are COMPLETE and their every step runs green
locally (`node scripts/verify.mjs` proves the stage commands; the audit and
NOTICE steps have their own passing tests). They cannot be pushed yet:
the repository's Personal Access Token lacks the `workflow` scope, so GitHub
rejects any push that creates `.github/workflows/*` files.

**Unblock (one step):** add the `workflow` scope to the token (GitHub →
Settings → Developer settings → Personal access tokens → edit this token →
tick `workflow`), update the remote URL if a new token value is issued, then:

```bash
cd game-v2
mkdir -p .github/workflows
mv tools/ci-workflows/*.yml .github/workflows/
rmdir tools/ci-workflows 2>/dev/null || true   # keeps this README? delete it with the move
git add .github tools/ci-workflows
git commit -m "ci: activate parked workflows (token workflow scope granted)"
git push v2repo main:v2
```

Files:
- `ci.yml`            — lint + type-check + boundary job (WBS-001047) and
                        unit + property + golden job (WBS-001048)
- `perf.yml`          — perf-smoke x3 + <15% variance gate (WBS-001049)
- `security.yml`      — dependency audit (high/critical gate, ADR-0011) +
                        nightly scan + NOTICE reproducibility job (WBS-001052/001051)
