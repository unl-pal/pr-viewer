import { useEffect, useMemo, useRef, useState } from "react";
import hljs from "highlight.js/lib/common";
import { scrollBehaviorRespectingReducedMotion } from "../motion";
import { useAnnouncer } from "../announcerContext";
import { ScrollRegion } from "./ScrollRegion";
import {
  highlightSecurityHtml,
  highlightSecurityText,
  normalizeSecurityReferences,
} from "../securityReferences";
import {
  buildSplitRows,
  describeDiffLine,
  describeHunkRange,
  parseDiffHunks,
  parseUnifiedDiff,
  selectDiffHunkLines,
  type DiffCell,
  type DiffFile,
  type DiffHunk,
  type DiffLineRangeSelection,
  type DiffSourceLine,
} from "./diffParser";

const extensionLanguages: Record<string, string> = {
  bash: "bash",
  c: "c",
  cc: "cpp",
  cpp: "cpp",
  cs: "csharp",
  css: "css",
  cxx: "cpp",
  go: "go",
  h: "c",
  hh: "cpp",
  hpp: "cpp",
  hs: "haskell",
  html: "xml",
  java: "java",
  js: "javascript",
  json: "json",
  jsx: "javascript",
  kt: "kotlin",
  less: "less",
  lua: "lua",
  md: "markdown",
  mjs: "javascript",
  php: "php",
  pl: "perl",
  py: "python",
  rb: "ruby",
  rs: "rust",
  scss: "scss",
  sh: "bash",
  sql: "sql",
  swift: "swift",
  ts: "typescript",
  tsx: "typescript",
  xml: "xml",
  yaml: "yaml",
  yml: "yaml",
};

const exactFileLanguages: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
};

const highlightCache = new Map<string, string | null>();

function languageForPath(path: string) {
  const filename = path.split("/").pop()?.toLowerCase() ?? "";
  if (exactFileLanguages[filename]) return exactFileLanguages[filename];
  const extension = filename.includes(".")
    ? filename.split(".").pop() || ""
    : "";
  return extensionLanguages[extension] || "";
}

function highlightedHtml(
  text: string,
  path: string,
  securityReferences: readonly string[],
) {
  const language = languageForPath(path);
  if (!language || text.length > 2_000 || !text.trim()) return null;

  const referencesKey =
    normalizeSecurityReferences(securityReferences).join("\0");
  const cacheKey = `${language}\0${referencesKey}\0${text}`;
  if (highlightCache.has(cacheKey)) return highlightCache.get(cacheKey) ?? null;

  let html: string | null = null;
  if (hljs.getLanguage(language)) {
    try {
      html = hljs.highlight(text, { language }).value;
      html = highlightSecurityHtml(html, securityReferences);
    } catch {
      html = null;
    }
  }
  if (highlightCache.size > 10_000) highlightCache.clear();
  highlightCache.set(cacheKey, html);
  return html;
}

function HighlightedCode({
  text,
  path,
  securityReferences,
}: {
  text: string;
  path: string;
  securityReferences: readonly string[];
}) {
  const html = highlightedHtml(text, path, securityReferences);
  if (html === null) {
    return (
      <span className="diff-code-text">
        {highlightSecurityText(text, securityReferences)}
      </span>
    );
  }
  return (
    <span
      className="diff-code-text hljs"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

type MutableTreeNode = {
  name: string;
  path: string;
  file?: DiffFile;
  children: Map<string, MutableTreeNode>;
};

type TreeNode = {
  name: string;
  path: string;
  file?: DiffFile;
  children: TreeNode[];
};

function createTreeNode(name: string, path: string): MutableTreeNode {
  return { name, path, children: new Map() };
}

function buildFileTree(files: DiffFile[]): TreeNode[] {
  const root = createTreeNode("", "");

  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean);
    let node = root;
    let currentPath = "";
    parts.forEach((part, index) => {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      if (!node.children.has(part)) {
        node.children.set(part, createTreeNode(part, currentPath));
      }
      node = node.children.get(part)!;
      if (index === parts.length - 1) node.file = file;
    });
  }

  function convert(node: MutableTreeNode): TreeNode {
    return {
      name: node.name,
      path: node.path,
      file: node.file,
      children: [...node.children.values()]
        .sort((a, b) => {
          const aIsFile = Boolean(a.file);
          const bIsFile = Boolean(b.file);
          if (aIsFile !== bIsFile) return aIsFile ? 1 : -1;
          return a.name.localeCompare(b.name);
        })
        .map(convert),
    };
  }

  return [...root.children.values()]
    .sort((a, b) => {
      const aIsFile = Boolean(a.file);
      const bIsFile = Boolean(b.file);
      if (aIsFile !== bIsFile) return aIsFile ? 1 : -1;
      return a.name.localeCompare(b.name);
    })
    .map(convert);
}

function flattenTreeFiles(nodes: TreeNode[]): DiffFile[] {
  return nodes.flatMap((node) =>
    node.file ? [node.file] : flattenTreeFiles(node.children),
  );
}

function fileElementId(file: DiffFile) {
  return `diff-file-${file.index}`;
}

function AdditionsStat({ count }: { count: number }) {
  return (
    <em className="diff-stat-added">
      <span aria-hidden="true">+{count}</span>
      <span className="visually-hidden">
        {count} addition{count === 1 ? "" : "s"}
      </span>
    </em>
  );
}

function DeletionsStat({ count }: { count: number }) {
  return (
    <em className="diff-stat-deleted">
      <span aria-hidden="true">−{count}</span>
      <span className="visually-hidden">
        {count} deletion{count === 1 ? "" : "s"}
      </span>
    </em>
  );
}

function DiffTreeNode({
  node,
  depth,
  selectedFileIndex,
  securityReferences,
  onSelectFile,
}: {
  node: TreeNode;
  depth: number;
  selectedFileIndex: number | null;
  securityReferences: readonly string[];
  onSelectFile: (file: DiffFile) => void;
}) {
  if (node.file) {
    const file = node.file;
    const isSelected = selectedFileIndex === file.index;
    return (
      <li className="diff-tree-item">
        <button
          type="button"
          className={isSelected ? "diff-tree-file selected" : "diff-tree-file"}
          style={{ paddingLeft: `${0.55 + depth * 0.85}rem` }}
          aria-current={isSelected ? "location" : undefined}
          onClick={() => onSelectFile(file)}
        >
          <span
            className={`diff-status-chip ${file.status}`}
            aria-hidden="true"
          >
            {file.status.charAt(0).toUpperCase()}
          </span>
          <span className="diff-tree-file-name">
            {highlightSecurityText(node.name, securityReferences)}
          </span>
          <span className="visually-hidden">, {file.status} file</span>
          <span className="diff-tree-stats">
            {file.additions > 0 && <AdditionsStat count={file.additions} />}
            {file.deletions > 0 && <DeletionsStat count={file.deletions} />}
          </span>
        </button>
      </li>
    );
  }

  return (
    <li className="diff-tree-item">
      <details open className="diff-tree-directory">
        <summary style={{ paddingLeft: `${0.35 + depth * 0.85}rem` }}>
          <span className="diff-tree-caret" aria-hidden="true" />
          <span className="diff-tree-directory-name">
            {highlightSecurityText(node.name, securityReferences)}
          </span>
        </summary>
        {/* role="list" is intentionally redundant: list-style:none removes
            list semantics in some browser/screen-reader combinations. */}
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- preserves list semantics when CSS removes markers */}
        <ul className="diff-tree-list" role="list">
          {node.children.map((child) => (
            <DiffTreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedFileIndex={selectedFileIndex}
              securityReferences={securityReferences}
              onSelectFile={onSelectFile}
            />
          ))}
        </ul>
      </details>
    </li>
  );
}

function DiffLineNumber({ cell }: { cell: DiffCell }) {
  return (
    <td className={`diff-line-number ${cell.type}`}>{cell.lineNumber ?? ""}</td>
  );
}

function DiffCodeCell({
  cell,
  path,
  securityReferences,
}: {
  cell: DiffCell;
  path: string;
  securityReferences: readonly string[];
}) {
  const sign =
    cell.type === "add" ? "+" : cell.type === "delete" ? "−" : "\u00a0";
  return (
    <td className={`diff-code ${cell.type}`}>
      {cell.type === "empty" ? null : (
        <>
          <span className="diff-sign">{sign}</span>
          <HighlightedCode
            text={cell.content}
            path={path}
            securityReferences={securityReferences}
          />
        </>
      )}
    </td>
  );
}

/**
 * Visual side-by-side hunk table. This is a purely visual layout: the row
 * order interleaves old and new columns in a way that is meaningless when
 * read linearly, so the table is hidden from assistive technology and the
 * linear representation in `LinearDiffHunk` is provided instead.
 */
function DiffHunkView({
  hunk,
  hunkIndex,
  path,
  securityReferences,
}: {
  hunk: DiffHunk;
  hunkIndex: number;
  path: string;
  securityReferences: readonly string[];
}) {
  const rows = useMemo(() => buildSplitRows(hunk.lines), [hunk]);

  return (
    <table className="diff-table" aria-hidden="true">
      <colgroup>
        <col className="diff-number-column" />
        <col />
        <col className="diff-number-column" />
        <col />
      </colgroup>
      <tbody>
        <tr className="diff-hunk-row">
          <td colSpan={4}>
            <span>
              {highlightSecurityText(
                `Hunk ${hunkIndex + 1}: ${describeHunkRange(hunk)}`,
                securityReferences,
              )}
            </span>
          </td>
        </tr>
        {rows.map((row) =>
          row.kind === "meta" ? (
            <tr className="diff-meta-row" key={row.key}>
              <td colSpan={4}>
                {highlightSecurityText(row.content, securityReferences)}
              </td>
            </tr>
          ) : (
            <tr key={row.key}>
              <DiffLineNumber cell={row.left} />
              <DiffCodeCell
                cell={row.left}
                path={path}
                securityReferences={securityReferences}
              />
              <DiffLineNumber cell={row.right} />
              <DiffCodeCell
                cell={row.right}
                path={path}
                securityReferences={securityReferences}
              />
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

function LinearDiffLine({
  line,
  path,
  securityReferences,
}: {
  line: DiffSourceLine;
  path: string;
  securityReferences: readonly string[];
}) {
  if (line.type === "meta") {
    return (
      <li className="diff-linear-line meta">
        {highlightSecurityText(line.content, securityReferences)}
      </li>
    );
  }

  const sign =
    line.type === "add" ? "+" : line.type === "delete" ? "−" : "\u00a0";
  return (
    <li className={`diff-linear-line ${line.type}`}>
      <span className="diff-linear-gutter" aria-hidden="true">
        <span className="diff-linear-num">{line.oldLineNumber ?? ""}</span>
        <span className="diff-linear-num">{line.newLineNumber ?? ""}</span>
        <span className="diff-sign">{sign}</span>
      </span>
      <span className="visually-hidden">{describeDiffLine(line)}</span>
      <HighlightedCode
        text={line.content}
        path={path}
        securityReferences={securityReferences}
      />
    </li>
  );
}

/**
 * Linear (unified-order) representation of a diff hunk. This is the canonical
 * representation for assistive technology: lines appear in a meaningful
 * reading order and each line exposes its addition/deletion/context nature
 * and old/new line numbers. When `visible` is false the block is visually
 * hidden and serves as the screen-reader alternative to the side-by-side
 * tables; when visible it renders as the unified view for all users.
 */
function LinearDiffHunk({
  hunk,
  hunkIndex,
  path,
  securityReferences,
}: {
  hunk: DiffHunk;
  hunkIndex: number;
  path: string;
  securityReferences: readonly string[];
}) {
  return (
    <div className="diff-linear-hunk">
      <p className="diff-linear-hunk-header">
        {highlightSecurityText(
          `Hunk ${hunkIndex + 1}: ${describeHunkRange(hunk)}`,
          securityReferences,
        )}
      </p>
      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- preserves list semantics when CSS removes markers */}
      <ul className="diff-linear-lines" role="list">
        {hunk.lines.map((line, lineIndex) => (
          <LinearDiffLine
            key={`${path}-${hunkIndex}-${lineIndex}`}
            line={line}
            path={path}
            securityReferences={securityReferences}
          />
        ))}
      </ul>
    </div>
  );
}

function LinearFileDiff({
  file,
  visible,
  securityReferences,
}: {
  file: DiffFile;
  visible: boolean;
  securityReferences: readonly string[];
}) {
  return (
    <div className={visible ? "diff-linear" : "visually-hidden"}>
      <p className="visually-hidden">
        {file.hunks.length} hunk{file.hunks.length === 1 ? "" : "s"} in{" "}
        {displayFilePath(file)}.
      </p>
      {file.hunks.map((hunk, index) => (
        <LinearDiffHunk
          key={`${file.path}-linear-${index}`}
          hunk={hunk}
          hunkIndex={index}
          path={file.path}
          securityReferences={securityReferences}
        />
      ))}
    </div>
  );
}

export function DiffHunkPreview({
  diffHunk,
  path,
  securityReferences = [],
  selectionLine,
  selectionSide,
  selectionStartLine,
  selectionStartSide,
}: {
  diffHunk: string;
  path: string;
  securityReferences?: readonly string[];
  selectionLine?: number | null;
  selectionSide?: string;
  selectionStartLine?: number | null;
  selectionStartSide?: string;
}) {
  const hunks = useMemo(() => {
    const parsedHunks = parseDiffHunks(diffHunk);
    if (selectionLine == null) return parsedHunks;

    const lineRange: DiffLineRangeSelection = {
      line: selectionLine,
      startLine: selectionStartLine,
      side: selectionSide,
      startSide: selectionStartSide,
    };
    return selectDiffHunkLines(parsedHunks, lineRange);
  }, [
    diffHunk,
    selectionLine,
    selectionSide,
    selectionStartLine,
    selectionStartSide,
  ]);

  if (!hunks.length) {
    return (
      <ScrollRegion
        as="pre"
        className="diff-text diff-hunk-fallback"
        label={`Diff hunk for ${path}`}
      >
        {highlightSecurityText(diffHunk, securityReferences)}
      </ScrollRegion>
    );
  }

  return (
    <ScrollRegion
      className="diff-hunk-preview"
      label={`Diff preview for ${path}`}
    >
      {hunks.map((hunk, index) => (
        <DiffHunkView
          key={index}
          hunk={hunk}
          hunkIndex={index}
          path={path}
          securityReferences={securityReferences}
        />
      ))}
      <div className="visually-hidden">
        {hunks.map((hunk, index) => (
          <LinearDiffHunk
            key={`preview-linear-${index}`}
            hunk={hunk}
            hunkIndex={index}
            path={path}
            securityReferences={securityReferences}
          />
        ))}
      </div>
    </ScrollRegion>
  );
}

function displayFilePath(file: DiffFile) {
  if (file.status === "renamed" && file.oldPath !== file.newPath) {
    return `${file.oldPath} → ${file.newPath}`;
  }
  return file.path;
}

type DiffViewMode = "split" | "unified";

function FileDiff({
  file,
  open,
  selected,
  viewMode,
  securityReferences,
  onToggle,
}: {
  file: DiffFile;
  open: boolean;
  selected: boolean;
  viewMode: DiffViewMode;
  securityReferences: readonly string[];
  onToggle: (open: boolean) => void;
}) {
  return (
    <article
      className={selected ? "diff-file selected" : "diff-file"}
      id={fileElementId(file)}
      tabIndex={-1}
      aria-label={`Diff for ${displayFilePath(file)}`}
    >
      <details
        open={open}
        onToggle={(event) => onToggle(event.currentTarget.open)}
      >
        <summary>
          <span className="diff-file-title">
            <span className={`diff-status-pill ${file.status}`}>
              {file.status}
            </span>
            <span className="diff-file-path">
              {highlightSecurityText(displayFilePath(file), securityReferences)}
            </span>
          </span>
          <span className="diff-file-stats">
            {file.additions > 0 && <AdditionsStat count={file.additions} />}
            {file.deletions > 0 && <DeletionsStat count={file.deletions} />}
            {file.isBinary && <span>binary</span>}
          </span>
        </summary>
        {open ? (
          <ScrollRegion
            className="diff-file-body"
            label={`Diff content for ${displayFilePath(file)}`}
          >
            {file.hunks.length ? (
              viewMode === "unified" ? (
                <LinearFileDiff
                  file={file}
                  visible
                  securityReferences={securityReferences}
                />
              ) : (
                <>
                  {file.hunks.map((hunk, index) => (
                    <DiffHunkView
                      key={`${file.path}-${index}`}
                      hunk={hunk}
                      hunkIndex={index}
                      path={file.path}
                      securityReferences={securityReferences}
                    />
                  ))}
                  <LinearFileDiff
                    file={file}
                    visible={false}
                    securityReferences={securityReferences}
                  />
                </>
              )
            ) : (
              <div className="diff-empty-file">
                {file.isBinary
                  ? "Binary file changed; content cannot be displayed as a text diff."
                  : file.status === "renamed"
                    ? "File renamed without content changes."
                    : "No textual hunks are available for this file."}
              </div>
            )}
          </ScrollRegion>
        ) : null}
      </details>
    </article>
  );
}

function diffFileLineCount(file: DiffFile) {
  return file.hunks.reduce((count, hunk) => count + hunk.lines.length, 0);
}

function initialOpenFiles(files: DiffFile[]) {
  const open = new Set<number>();
  let usedLines = 0;
  const lineBudget = 2_500;

  for (const file of files) {
    const lineCount = diffFileLineCount(file);
    if (usedLines + lineCount <= lineBudget) {
      open.add(file.index);
      usedLines += lineCount;
    }
  }

  return open;
}

export default function DiffViewer({
  diff,
  truncated,
  securityReferences = [],
}: {
  diff: string;
  truncated?: boolean;
  securityReferences?: readonly string[];
}) {
  const parsedFiles = useMemo(() => parseUnifiedDiff(diff), [diff]);
  const files = useMemo(
    () => flattenTreeFiles(buildFileTree(parsedFiles)),
    [parsedFiles],
  );
  const [query, setQuery] = useState("");
  const [selectedFileIndex, setSelectedFileIndex] = useState<number | null>(
    null,
  );
  const [openFiles, setOpenFiles] = useState<Set<number>>(() =>
    initialOpenFiles(files),
  );
  const [viewMode, setViewMode] = useState<DiffViewMode>("split");

  const normalizedQuery = query.trim().toLowerCase();
  const visibleFiles = useMemo(
    () =>
      normalizedQuery
        ? files.filter((file) =>
            displayFilePath(file).toLowerCase().includes(normalizedQuery),
          )
        : files,
    [files, normalizedQuery],
  );
  const tree = useMemo(() => buildFileTree(visibleFiles), [visibleFiles]);
  const totals = useMemo(
    () =>
      files.reduce(
        (total, file) => ({
          additions: total.additions + file.additions,
          deletions: total.deletions + file.deletions,
        }),
        { additions: 0, deletions: 0 },
      ),
    [files],
  );
  const { announce } = useAnnouncer();
  const filterInteractedRef = useRef(false);

  useEffect(() => {
    if (!filterInteractedRef.current) return;

    const timeout = window.setTimeout(() => {
      if (visibleFiles.length === 0) {
        announce("No changed files match the current filter.");
      } else if (normalizedQuery) {
        announce(
          `${visibleFiles.length} of ${files.length} changed files shown.`,
        );
      } else {
        announce(`${files.length} changed files shown.`);
      }
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [announce, files.length, normalizedQuery, visibleFiles.length]);

  function selectFile(file: DiffFile) {
    setSelectedFileIndex(file.index);
    setOpenFiles((current) => new Set(current).add(file.index));
    // Move keyboard focus and screen-reader reading position to the target
    // file, not just the visual scroll position. The file article always
    // exists for tree-visible files, so this can happen synchronously.
    const element = document.getElementById(fileElementId(file));
    if (element) {
      element.focus({ preventScroll: true });
      element.scrollIntoView({
        behavior: scrollBehaviorRespectingReducedMotion(),
        block: "start",
      });
    }
  }

  function setVisibleFilesOpen(open: boolean) {
    setOpenFiles((current) => {
      const next = new Set(current);
      for (const file of visibleFiles) {
        if (open) next.add(file.index);
        else next.delete(file.index);
      }
      return next;
    });
  }

  if (!files.length) {
    return (
      <div>
        <div className="empty-state compact-empty">
          <p>
            The patch could not be parsed into file sections, so the raw patch
            is shown below.
          </p>
        </div>
        <ScrollRegion as="pre" className="diff-text" label="Raw patch">
          {highlightSecurityText(diff, securityReferences)}
        </ScrollRegion>
      </div>
    );
  }

  return (
    <div className="diff-viewer">
      <div className="diff-toolbar">
        <div className="diff-summary">
          <strong>
            {normalizedQuery
              ? `${visibleFiles.length} of ${files.length}`
              : files.length}{" "}
            file{files.length === 1 ? "" : "s"}
          </strong>
          <span className="muted small">{openFiles.size} expanded</span>
          <span className="diff-added">
            <span aria-hidden="true">+{totals.additions}</span>
            <span className="visually-hidden">
              {totals.additions} addition{totals.additions === 1 ? "" : "s"}
            </span>
          </span>
          <span className="diff-deleted">
            <span aria-hidden="true">−{totals.deletions}</span>
            <span className="visually-hidden">
              {totals.deletions} deletion{totals.deletions === 1 ? "" : "s"}
            </span>
          </span>
          {truncated ? <span className="diff-truncated">truncated</span> : null}
        </div>
        <label className="diff-filter">
          <span>Filter files</span>
          <input
            type="text"
            value={query}
            placeholder="path or filename"
            onChange={(event) => {
              filterInteractedRef.current = true;
              setQuery(event.target.value);
            }}
          />
        </label>
        <div className="details-controls">
          <div
            className="diff-view-toggle"
            role="group"
            aria-label="Diff layout"
          >
            <button
              type="button"
              className={
                viewMode === "split"
                  ? "diff-view-toggle-button active"
                  : "diff-view-toggle-button"
              }
              aria-pressed={viewMode === "split"}
              onClick={() => setViewMode("split")}
            >
              Side-by-side
            </button>
            <button
              type="button"
              className={
                viewMode === "unified"
                  ? "diff-view-toggle-button active"
                  : "diff-view-toggle-button"
              }
              aria-pressed={viewMode === "unified"}
              onClick={() => setViewMode("unified")}
            >
              Unified
            </button>
          </div>
          <button
            type="button"
            className="link-button"
            onClick={() => setVisibleFilesOpen(true)}
          >
            Expand all
          </button>
          <button
            type="button"
            className="link-button"
            onClick={() => setVisibleFilesOpen(false)}
          >
            Collapse all
          </button>
        </div>
      </div>

      <div className="diff-layout">
        <ScrollRegion
          as="aside"
          landmark
          className="diff-file-tree"
          label="Changed files"
          aria-label="Changed files"
        >
          <div className="diff-file-tree-heading" id="diff-file-tree-heading">
            Changed files
          </div>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- preserves list semantics when CSS removes markers */}
          <ul
            className="diff-tree-list diff-tree-root"
            role="list"
            aria-labelledby="diff-file-tree-heading"
          >
            {tree.map((node) => (
              <DiffTreeNode
                key={node.path}
                node={node}
                depth={0}
                selectedFileIndex={selectedFileIndex}
                securityReferences={securityReferences}
                onSelectFile={selectFile}
              />
            ))}
          </ul>
        </ScrollRegion>

        <div className="diff-files">
          {visibleFiles.length ? (
            visibleFiles.map((file) => (
              <FileDiff
                key={`${file.path}-${file.index}`}
                file={file}
                open={openFiles.has(file.index)}
                selected={selectedFileIndex === file.index}
                viewMode={viewMode}
                securityReferences={securityReferences}
                onToggle={(open) =>
                  setOpenFiles((current) => {
                    const next = new Set(current);
                    if (open) next.add(file.index);
                    else next.delete(file.index);
                    return next;
                  })
                }
              />
            ))
          ) : (
            <div className="empty-state compact-empty">
              <p>No changed files match this filter.</p>
            </div>
          )}
        </div>
      </div>

      <details className="raw-diff-details">
        <summary>View raw textual patch</summary>
        <ScrollRegion as="pre" className="diff-text" label="Raw patch">
          {highlightSecurityText(diff, securityReferences)}
        </ScrollRegion>
      </details>
    </div>
  );
}
