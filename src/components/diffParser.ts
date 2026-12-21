export type DiffFileStatus = "added" | "deleted" | "modified" | "renamed";

export type DiffSourceLineType = "context" | "add" | "delete" | "meta";

export type DiffSourceLine = {
  type: DiffSourceLineType;
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
};

export type DiffHunk = {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  section: string;
  lines: DiffSourceLine[];
};

export type DiffLineRangeSelection = {
  line: number | null;
  startLine?: number | null;
  side?: string;
  startSide?: string | null;
};

export type DiffFile = {
  index: number;
  oldPath: string;
  newPath: string;
  path: string;
  status: DiffFileStatus;
  hunks: DiffHunk[];
  metadata: string[];
  additions: number;
  deletions: number;
  isBinary: boolean;
};

export type DiffCell = {
  type: "empty" | "context" | "add" | "delete";
  content: string;
  lineNumber?: number;
};

export type SplitDiffRow =
  | {
      kind: "line";
      key: string;
      left: DiffCell;
      right: DiffCell;
    }
  | {
      kind: "meta";
      key: string;
      content: string;
    };

function unquotePath(value: string) {
  const trimmed = value.trim();
  if (!trimmed.startsWith('"')) return trimmed;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return typeof parsed === "string" ? parsed : trimmed;
  } catch {
    return trimmed.replace(/^"|"$/g, "");
  }
}

function stripGitPrefix(path: string) {
  if (path === "/dev/null") return path;
  return path.replace(/^[ab]\//, "");
}

function parseDiffGitPaths(line: string) {
  const value = line.slice("diff --git ".length);
  const tokens = value.match(/"(?:\\.|[^"\\])*"|\S+/g) ?? [];
  if (tokens.length < 2) return { oldPath: "", newPath: "" };

  const splitIndex = tokens.findIndex(
    (token, index) => index > 0 && unquotePath(token).startsWith("b/"),
  );
  if (splitIndex > 0) {
    return {
      oldPath: stripGitPrefix(
        unquotePath(tokens.slice(0, splitIndex).join(" ")),
      ),
      newPath: stripGitPrefix(unquotePath(tokens.slice(splitIndex).join(" "))),
    };
  }

  return {
    oldPath: stripGitPrefix(unquotePath(tokens[0] ?? "")),
    newPath: stripGitPrefix(unquotePath(tokens[tokens.length - 1] ?? "")),
  };
}

function parseMarkerPath(line: string) {
  const value = line.slice(4).trim().split("\t")[0] ?? "";
  return stripGitPrefix(unquotePath(value));
}

function createFile(index: number): DiffFile {
  return {
    index,
    oldPath: "",
    newPath: "",
    path: "",
    status: "modified",
    hunks: [],
    metadata: [],
    additions: 0,
    deletions: 0,
    isBinary: false,
  };
}

function finishFile(file: DiffFile) {
  if (file.oldPath === "/dev/null") {
    file.status = "added";
  } else if (file.newPath === "/dev/null") {
    file.status = "deleted";
  } else if (file.oldPath && file.newPath && file.oldPath !== file.newPath) {
    file.status = "renamed";
  }

  file.path =
    file.status === "deleted"
      ? file.oldPath
      : file.newPath !== "/dev/null"
        ? file.newPath
        : file.oldPath;
  if (!file.path) file.path = `File ${file.index + 1}`;
}

export function parseUnifiedDiff(diff: string): DiffFile[] {
  const lines = diff.split("\n");
  const files: DiffFile[] = [];
  let currentFile: DiffFile | null = null;
  let currentHunk: DiffHunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line === "" && index === lines.length - 1) continue;

    if (line.startsWith("diff --git ")) {
      currentFile = createFile(files.length);
      const paths = parseDiffGitPaths(line);
      currentFile.oldPath = paths.oldPath;
      currentFile.newPath = paths.newPath;
      files.push(currentFile);
      currentHunk = null;
      continue;
    }

    if (!currentFile) {
      if (!line.startsWith("--- ")) continue;
      currentFile = createFile(files.length);
      files.push(currentFile);
      currentHunk = null;
    }

    const hunkMatch = line.match(
      /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/,
    );
    if (hunkMatch) {
      oldCursor = Number(hunkMatch[1]);
      newCursor = Number(hunkMatch[3]);
      currentHunk = {
        header: line,
        oldStart: oldCursor,
        oldLines: hunkMatch[2] ? Number(hunkMatch[2]) : 1,
        newStart: newCursor,
        newLines: hunkMatch[4] ? Number(hunkMatch[4]) : 1,
        section: hunkMatch[5]?.trim() ?? "",
        lines: [],
      };
      currentFile.hunks.push(currentHunk);
      continue;
    }

    if (currentHunk) {
      const prefix = line.charAt(0);
      if (
        prefix === " " ||
        prefix === "+" ||
        prefix === "-" ||
        prefix === "\\"
      ) {
        const content = prefix === "\\" ? line : line.slice(1);
        const sourceLine: DiffSourceLine = {
          type:
            prefix === " "
              ? "context"
              : prefix === "+"
                ? "add"
                : prefix === "-"
                  ? "delete"
                  : "meta",
          content,
        };

        if (prefix === " ") {
          sourceLine.oldLineNumber = oldCursor;
          sourceLine.newLineNumber = newCursor;
          oldCursor += 1;
          newCursor += 1;
        } else if (prefix === "-") {
          sourceLine.oldLineNumber = oldCursor;
          oldCursor += 1;
          currentFile.deletions += 1;
        } else if (prefix === "+") {
          sourceLine.newLineNumber = newCursor;
          newCursor += 1;
          currentFile.additions += 1;
        }

        currentHunk.lines.push(sourceLine);
        continue;
      }
    }

    if (line.startsWith("--- ")) {
      currentFile.oldPath = parseMarkerPath(line);
    } else if (line.startsWith("+++ ")) {
      currentFile.newPath = parseMarkerPath(line);
    } else if (line.startsWith("new file mode")) {
      currentFile.status = "added";
      currentFile.metadata.push(line);
    } else if (line.startsWith("deleted file mode")) {
      currentFile.status = "deleted";
      currentFile.metadata.push(line);
    } else if (line.startsWith("rename from ")) {
      currentFile.oldPath = line.slice("rename from ".length).trim();
      currentFile.status = "renamed";
      currentFile.metadata.push(line);
    } else if (line.startsWith("rename to ")) {
      currentFile.newPath = line.slice("rename to ".length).trim();
      currentFile.status = "renamed";
      currentFile.metadata.push(line);
    } else if (
      line.startsWith("Binary files ") ||
      line.startsWith("GIT binary patch")
    ) {
      currentFile.isBinary = true;
      currentFile.metadata.push(line);
    } else if (line.trim()) {
      currentFile.metadata.push(line);
    }
  }

  files.forEach(finishFile);
  return files;
}

function emptyCell(): DiffCell {
  return { type: "empty", content: "" };
}

function sourceCell(line: DiffSourceLine, side: "old" | "new"): DiffCell {
  return {
    type: line.type === "meta" ? "context" : line.type,
    content: line.content,
    lineNumber: side === "old" ? line.oldLineNumber : line.newLineNumber,
  };
}

export function parseDiffHunks(diffHunk: string): DiffHunk[] {
  const normalized = diffHunk
    .replace(/^(?:\r?\n)+/, "")
    .replace(/(?:\r?\n)+$/, "");
  if (!normalized.startsWith("@@")) return [];

  const files = parseUnifiedDiff(
    `diff --git a/review-comment b/review-comment\n--- a/review-comment\n+++ b/review-comment\n${normalized}\n`,
  );
  return files[0]?.hunks ?? [];
}

function diffLineIndex(
  lines: DiffSourceLine[],
  lineNumber: number | null | undefined,
  side: string | null | undefined,
) {
  if (typeof lineNumber !== "number" || !Number.isFinite(lineNumber)) return -1;

  const normalizedSide = side?.toUpperCase();
  if (normalizedSide === "LEFT") {
    return lines.findIndex((line) => line.oldLineNumber === lineNumber);
  }
  if (normalizedSide === "RIGHT") {
    return lines.findIndex((line) => line.newLineNumber === lineNumber);
  }
  return lines.findIndex(
    (line) =>
      line.oldLineNumber === lineNumber || line.newLineNumber === lineNumber,
  );
}

function hunkWithLines(hunk: DiffHunk, lines: DiffSourceLine[]): DiffHunk {
  const oldLineNumbers = lines
    .map((line) => line.oldLineNumber)
    .filter((lineNumber): lineNumber is number => lineNumber != null);
  const newLineNumbers = lines
    .map((line) => line.newLineNumber)
    .filter((lineNumber): lineNumber is number => lineNumber != null);

  return {
    ...hunk,
    lines,
    oldStart: oldLineNumbers[0] ?? hunk.oldStart,
    oldLines: oldLineNumbers.length,
    newStart: newLineNumbers[0] ?? hunk.newStart,
    newLines: newLineNumbers.length,
  };
}

/**
 * Reduce parsed review-comment hunks to the diff rows selected by a line or
 * multi-line review comment. Endpoints are located using the side-aware line
 * numbers encoded in the hunk; rows between those endpoints are retained so a
 * changed block remains visually contiguous. If the metadata cannot be matched
 * to the hunk, the original hunks are returned rather than hiding context.
 */
export function selectDiffHunkLines(
  hunks: DiffHunk[],
  selection: DiffLineRangeSelection,
): DiffHunk[] {
  if (selection.line == null) return hunks;

  const endLine = selection.line;
  const startLine = selection.startLine ?? endLine;
  const selectedHunks: DiffHunk[] = [];

  for (const hunk of hunks) {
    const endIndex = diffLineIndex(hunk.lines, endLine, selection.side);
    const startIndex = diffLineIndex(
      hunk.lines,
      startLine,
      selection.startSide || selection.side,
    );
    if (startIndex < 0 || endIndex < 0) continue;

    const firstIndex = Math.min(startIndex, endIndex);
    let lastIndex = Math.max(startIndex, endIndex);
    while (hunk.lines[lastIndex + 1]?.type === "meta") lastIndex += 1;

    selectedHunks.push(
      hunkWithLines(hunk, hunk.lines.slice(firstIndex, lastIndex + 1)),
    );
  }

  return selectedHunks.length ? selectedHunks : hunks;
}

/**
 * Accessible prefix describing a single diff line for screen readers:
 * whether it is an addition, deletion, or context line, plus the applicable
 * old/new line number. The line content itself is rendered separately so it
 * is not duplicated in the accessibility tree.
 */
export function describeDiffLine(line: DiffSourceLine): string {
  if (line.type === "add") {
    return line.newLineNumber != null
      ? `Added line ${line.newLineNumber}: `
      : "Added line: ";
  }
  if (line.type === "delete") {
    return line.oldLineNumber != null
      ? `Deleted old line ${line.oldLineNumber}: `
      : "Deleted line: ";
  }
  if (line.type === "meta") return "";
  if (line.newLineNumber != null && line.oldLineNumber != null) {
    return `Unchanged line ${line.newLineNumber} (old line ${line.oldLineNumber}): `;
  }
  if (line.newLineNumber != null)
    return `Unchanged line ${line.newLineNumber}: `;
  return "Unchanged line: ";
}

function describeRange(start: number, count: number): string {
  if (count <= 0) return `no lines (starting before line ${start + 1})`;
  if (count === 1) return `line ${start}`;
  return `lines ${start}–${start + count - 1}`;
}

/**
 * Plain-language description of a hunk's position in the original and
 * modified versions of the file, including the section context (such as the
 * enclosing function or class name) that the `@@ -a,b +c,d @@ section` header
 * encodes. Used both as the visible hunk header and as the accessible
 * description, so sighted and screen-reader users receive the same context.
 */
export function describeHunkRange(hunk: DiffHunk): string {
  const range = `Original ${describeRange(hunk.oldStart, hunk.oldLines)}, new ${describeRange(hunk.newStart, hunk.newLines)}`;
  return hunk.section ? `${range} — section: ${hunk.section}` : range;
}

export function buildSplitRows(lines: DiffSourceLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (line.type === "context") {
      rows.push({
        kind: "line",
        key: `row-${index}`,
        left: sourceCell(line, "old"),
        right: sourceCell(line, "new"),
      });
      index += 1;
      continue;
    }

    if (line.type === "meta") {
      rows.push({
        kind: "meta",
        key: `row-${index}`,
        content: line.content,
      });
      index += 1;
      continue;
    }

    const deleted: DiffSourceLine[] = [];
    const added: DiffSourceLine[] = [];
    while (
      index < lines.length &&
      (lines[index].type === "delete" || lines[index].type === "add")
    ) {
      if (lines[index].type === "delete") deleted.push(lines[index]);
      else added.push(lines[index]);
      index += 1;
    }

    const rowCount = Math.max(deleted.length, added.length);
    for (let changeIndex = 0; changeIndex < rowCount; changeIndex += 1) {
      const deletion = deleted[changeIndex];
      const addition = added[changeIndex];
      rows.push({
        kind: "line",
        key: `row-${index}-${changeIndex}`,
        left: deletion ? sourceCell(deletion, "old") : emptyCell(),
        right: addition ? sourceCell(addition, "new") : emptyCell(),
      });
    }
  }

  return rows;
}
