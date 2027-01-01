/**
 * packages/ui/fixtures/lint/raw-number-approved.fixture.tsx — the approved
 * patterns for LINT-UIX-RAW-NUMBER (WBS-038061): 0 false positives on the
 * legitimate renderings. Globally ignored for the product lint run (test
 * input); linted with ignore:false by scripts/test-lint-rules.mjs, which
 * asserts 0 errors: formatter calls, string labels, the uncertainty
 * placeholder, attribute containers (props, not renderings) and formatter
 * calls inside conditional branches are all clean.
 */

function fmtNumber(value: number, fractionDigits: number): string {
  return value.toFixed(fractionDigits); // outside JSX — the module's own code is not a rendering
}

function Approved(props: { gdp: number; label: string; count: number; stale: boolean }) {
  const { gdp, label, count, stale } = props;
  return (
    <div data-count={count} aria-level={2}>
      {/* the formatter call — the one approved path for numbers */}
      <span>{fmtNumber(gdp, 1)}</span>
      {/* string labels and identifiers are not numeric constructs */}
      <span>{label}</span>
      <span>{stale ? "stale" : "fresh"}</span>
      {/* the uncertainty placeholder (UIX#Uncertainty) */}
      <span>{stale ? "—" : label}</span>
      {/* a formatter call inside a conditional branch */}
      <span>{stale ? "—" : fmtNumber(count, 0)}</span>
      {/* attribute containers are props, never renderings */}
      <span data-value={count * 2} data-raw={5} />
      {/* template literals of strings only */}
      <span>{`unit: ${label}`}</span>
    </div>
  );
}

export default Approved;
