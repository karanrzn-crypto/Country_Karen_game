/** APPROVED 13/20 (WBS-002034): frozen view rows — object construction + Object.freeze. */
export interface ViewRow {
  readonly id: number;
  readonly fields: Readonly<Record<string, number>>;
}

export function freezeRow(id: number, fields: Record<string, number>): ViewRow {
  return Object.freeze({ id, fields: Object.freeze(fields) }) as ViewRow;
}
