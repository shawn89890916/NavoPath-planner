// Indices refer to the original array, including unselected rows.
export type SplitRow = {
  title: string;
  notes?: string;
  estimateMinutes?: number;
  parentIndex?: number;
  selected?: boolean;
};

export type SplitProposal = {
  workspaceId: string;
  taskId: string;
  expected_revision: number;
  idempotency_key: string;
  subtasks: SplitRow[];
};

export type SplitRequest = SplitProposal | { workspaceId: string; changeSetId: string };

export function normalizeSplit(value: unknown): SplitRow[] {
  if (!Array.isArray(value) || !value.length || value.length > 30) throw new Error("Invalid split size");
  return value.map((row, index) => {
    if (!row || typeof row.title !== "string" || !row.title.trim() || row.title.length > 240
      || (row.notes !== undefined && (typeof row.notes !== "string" || row.notes.length > 2000))
      || (row.selected !== undefined && typeof row.selected !== "boolean")
      || (row.parentIndex !== undefined && (!Number.isInteger(row.parentIndex) || row.parentIndex < 0 || row.parentIndex >= index))
      || (row.estimateMinutes != null && (!Number.isInteger(row.estimateMinutes) || row.estimateMinutes < 1 || row.estimateMinutes > 720))) {
      throw new Error("Invalid split row " + (index + 1));
    }
    return { title: row.title.trim(), notes: row.notes?.trim() || "", estimateMinutes: row.estimateMinutes ?? 30,
      parentIndex: row.parentIndex, selected: row.selected !== false };
  });
}

export function splitSummary(rows: SplitRow[]) {
  const depths: number[] = [];
  const included: boolean[] = [];
  let count = 0;
  let minutes = 0;
  for (const row of rows) {
    const parent = row.parentIndex;
    depths.push(parent === undefined ? 0 : depths[parent] + 1);
    const selected = row.selected !== false && (parent === undefined || included[parent]);
    included.push(selected);
    if (selected) {
      count++;
      minutes += row.estimateMinutes ?? 30;
    }
  }
  return { count, minutes, included, depths };
}
