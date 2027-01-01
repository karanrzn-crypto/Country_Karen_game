/**
 * packages/ui/fixtures/lint/raw-number-violation.fixture.tsx — the seeded
 * violations for LINT-UIX-RAW-NUMBER (WBS-038061). Globally ignored for
 * the product lint run (test input); linted with ignore:false by
 * scripts/test-lint-rules.mjs, which asserts >= 4 errors of
 * farmandeh/no-raw-number-rendering: the toFixed bypass, the Math.round
 * library call, the arithmetic rendering and the raw numeric literal.
 */

function Violations(props: { gdp: number; pop: number; total: number; count: number }) {
  const { gdp, pop, total, count } = props;
  return (
    <div>
      {/* 1: the number-formatting member call that bypasses the formatter */}
      <span>{gdp.toFixed(1)}</span>
      {/* 2: the numeric library call */}
      <span>{Math.round(pop)}</span>
      {/* 3: arithmetic inside the rendered expression */}
      <span>{total * 2}</span>
      <span>{count + 1}</span>
      {/* 4: the raw numeric literal */}
      <span>{5}</span>
      {/* 5: the same construct inside a conditional branch */}
      <span>{total > 0 ? count * 3 : "—"}</span>
    </div>
  );
}

export default Violations;
