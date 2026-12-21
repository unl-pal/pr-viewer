import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inputDir = path.resolve(root, process.env.PR_VIEWER_DATA_DIR || "data");
const outputDir = path.resolve(
  root,
  process.env.PR_VIEWER_DATA_OUTPUT_DIR || path.join("public", "data"),
);

const MAX_DIFF_BYTES = 500_000;
const MAX_TEXT_CHARS = 20_000;
const MAX_COMMENT_ITEMS = 200;
const MAX_REVIEW_ITEMS = 200;
const MAX_REVIEW_COMMENT_ITEMS = 200;
const MAX_COMMIT_ITEMS = 100;
const MAX_COMMIT_FILE_ITEMS = 50;
const MAX_TIMELINE_ITEMS = 200;
const MAX_JSON_BYTES = 25_000_000;
const MAX_REVIEW_FILES = 200;
const MAX_COMMIT_FILES = 100;
const MAX_TOTAL_JSON_BYTES = 50_000_000;

function truncateText(value, limit = MAX_TEXT_CHARS) {
  if (value == null) return ["", false];
  const text = String(value);
  return text.length <= limit ? [text, false] : [text.slice(0, limit), true];
}

function isRegularFile(file) {
  try {
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
}

function isDirectory(file) {
  try {
    return fs.lstatSync(file).isDirectory();
  } catch {
    return false;
  }
}

function isInputDirectory(file) {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function jsonFiles(dir, pattern = /\.json$/i) {
  if (!isDirectory(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) => path.join(dir, name));
}

function makeBudget() {
  return { remaining: MAX_TOTAL_JSON_BYTES };
}

function loadJson(file, warnings, budget) {
  if (!isRegularFile(file)) {
    warnings.push(
      `Skipped ${path.basename(file)}: not a regular file or is a symlink.`,
    );
    return null;
  }
  try {
    const size = fs.statSync(file).size;
    if (size > MAX_JSON_BYTES) {
      warnings.push(`Skipped ${path.basename(file)}: file is too large.`);
      return null;
    }
    if (size > budget.remaining) {
      warnings.push(
        `Skipped ${path.basename(file)}: cached data size budget exhausted.`,
      );
      return null;
    }
    budget.remaining -= size;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    warnings.push(`Could not read ${path.basename(file)}: ${error.message}`);
    return null;
  }
}

function readDiff(file) {
  const empty = {
    available: false,
    content: "",
    truncated: false,
    size_bytes: 0,
  };
  if (!fs.existsSync(file)) return empty;
  if (!isRegularFile(file)) return empty;
  try {
    const size = fs.statSync(file).size;
    const handle = fs.openSync(file, "r");
    const buffer = Buffer.alloc(Math.min(size, MAX_DIFF_BYTES + 1));
    const bytesRead = fs.readSync(handle, buffer, 0, buffer.length, 0);
    fs.closeSync(handle);
    const truncated = size > MAX_DIFF_BYTES || bytesRead > MAX_DIFF_BYTES;
    return {
      available: true,
      content: buffer
        .subarray(0, Math.min(bytesRead, MAX_DIFF_BYTES))
        .toString("utf8"),
      truncated,
      size_bytes: size,
    };
  } catch {
    return empty;
  }
}

function login(user) {
  return user && typeof user === "object"
    ? user.login || user.name || "unknown"
    : "unknown";
}

function userPayload(user) {
  return user && typeof user === "object"
    ? { login: login(user), html_url: user.html_url || "" }
    : { login: "unknown", html_url: "" };
}

function labelNames(labels) {
  return (Array.isArray(labels) ? labels : [])
    .map((label) =>
      label && typeof label === "object" ? label.name : String(label),
    )
    .filter(Boolean);
}

function refPayload(value) {
  if (!value || typeof value !== "object") return {};
  const repo = value.repo && typeof value.repo === "object" ? value.repo : {};
  return {
    ref: value.ref || "",
    sha: value.sha || "",
    repo: repo.full_name || "",
  };
}

function commentPayload(comment) {
  const [body, truncated] = truncateText(comment.body);
  return {
    id: comment.id ?? null,
    user: userPayload(comment.user),
    body,
    body_truncated: truncated,
    created_at: comment.created_at || comment.submitted_at || "",
    updated_at: comment.updated_at || "",
    html_url: comment.html_url || "",
    author_association: comment.author_association || "",
  };
}

function reviewPayload(review) {
  return {
    ...commentPayload(review),
    state: review.state || "",
    submitted_at: review.submitted_at || "",
    commit_id: review.commit_id || "",
  };
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

function parseDiffHunkRows(lines, headerMatch, startIndex) {
  const rows = [];
  let oldCursor = Number(headerMatch[1]);
  let newCursor = Number(headerMatch[3]);
  let index = startIndex;

  while (index < lines.length && !HUNK_HEADER_RE.test(lines[index])) {
    const text = lines[index];
    const prefix = text.slice(0, 1);
    const row = {
      text,
      type: "meta",
      old_line: null,
      new_line: null,
      old_before: oldCursor,
      new_before: newCursor,
    };

    if (prefix === " ") {
      row.type = "context";
      row.old_line = oldCursor;
      row.new_line = newCursor;
      oldCursor += 1;
      newCursor += 1;
    } else if (prefix === "-") {
      row.type = "delete";
      row.old_line = oldCursor;
      oldCursor += 1;
    } else if (prefix === "+") {
      row.type = "add";
      row.new_line = newCursor;
      newCursor += 1;
    }

    rows.push(row);
    index += 1;
  }

  return [rows, index];
}

function diffRowLineIndex(rows, lineNumber, side) {
  if (!Number.isInteger(lineNumber)) return -1;

  const normalizedSide = (side || "").toUpperCase();
  for (const [index, row] of rows.entries()) {
    if (normalizedSide === "LEFT" && row.old_line === lineNumber) return index;
    if (normalizedSide === "RIGHT" && row.new_line === lineNumber) return index;
    if (
      normalizedSide !== "LEFT" &&
      normalizedSide !== "RIGHT" &&
      (row.old_line === lineNumber || row.new_line === lineNumber)
    ) {
      return index;
    }
  }
  return -1;
}

function renderSelectedDiffHunk(headerMatch, rows) {
  const oldLineNumbers = rows
    .map((row) => row.old_line)
    .filter((line) => line !== null);
  const newLineNumbers = rows
    .map((row) => row.new_line)
    .filter((line) => line !== null);
  const firstRow = rows[0];

  const oldStart = oldLineNumbers.length
    ? Math.min(...oldLineNumbers)
    : Math.max(firstRow.old_before - 1, 0);
  const newStart = newLineNumbers.length
    ? Math.min(...newLineNumbers)
    : Math.max(firstRow.new_before - 1, 0);

  const section = headerMatch[5] || "";
  const header = `@@ -${oldStart},${oldLineNumbers.length} +${newStart},${newLineNumbers.length} @@${section}`;
  return [header, ...rows.map((row) => row.text)].join("\n");
}

function selectDiffHunkLines(diffHunk, line, startLine, side, startSide) {
  if (!diffHunk || line == null) return diffHunk;

  const endLine = line;
  const selectionStartLine = startLine ?? endLine;
  const lines = String(diffHunk).split(/\r?\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  const singleHunk =
    lines.filter((text) => HUNK_HEADER_RE.test(text)).length === 1;
  const renderedHunks = [];
  let index = 0;

  while (index < lines.length) {
    const headerMatch = lines[index].match(HUNK_HEADER_RE);
    if (!headerMatch) {
      index += 1;
      continue;
    }

    const [rows, nextIndex] = parseDiffHunkRows(lines, headerMatch, index + 1);
    let endIndex = diffRowLineIndex(rows, endLine, side);
    let startIndex = diffRowLineIndex(
      rows,
      selectionStartLine,
      startSide || side,
    );
    if (endIndex < 0 && singleHunk) {
      const contentIndexes = rows
        .map((row, rowIndex) => (row.type !== "meta" ? rowIndex : -1))
        .filter((rowIndex) => rowIndex >= 0);
      if (contentIndexes.length) {
        endIndex = contentIndexes[contentIndexes.length - 1];
        if (startIndex < 0) startIndex = endIndex;
      }
    } else if (startIndex < 0) {
      startIndex = endIndex;
    }
    if (startIndex >= 0 && endIndex >= 0) {
      const firstIndex = Math.min(startIndex, endIndex);
      let lastIndex = Math.max(startIndex, endIndex);
      while (
        lastIndex + 1 < rows.length &&
        rows[lastIndex + 1].type === "meta"
      ) {
        lastIndex += 1;
      }
      renderedHunks.push(
        renderSelectedDiffHunk(
          headerMatch,
          rows.slice(firstIndex, lastIndex + 1),
        ),
      );
    }
    index = nextIndex;
  }

  return renderedHunks.length ? renderedHunks.join("\n") : diffHunk;
}

function reviewCommentLineSelection(comment) {
  if (comment.original_line != null) {
    return [comment.original_line, comment.original_start_line];
  }
  return [comment.line, comment.start_line];
}

function reviewCommentPayload(comment) {
  let diffHunkValue = comment.diff_hunk;
  if (comment.subject_type === "line") {
    const [selectionLine, selectionStartLine] =
      reviewCommentLineSelection(comment);
    diffHunkValue = selectDiffHunkLines(
      diffHunkValue,
      selectionLine,
      selectionStartLine,
      comment.side,
      comment.start_side,
    );
  }
  const [diffHunk, diffHunkTruncated] = truncateText(diffHunkValue, 10_000);
  return {
    ...commentPayload(comment),
    path: comment.path || "",
    diff_hunk: diffHunk,
    diff_hunk_truncated: diffHunkTruncated,
    line: comment.line ?? comment.original_line ?? null,
    start_line: comment.start_line ?? null,
    original_line: comment.original_line ?? null,
    original_start_line: comment.original_start_line ?? null,
    side: comment.side || "",
    start_side: comment.start_side || "",
    subject_type: comment.subject_type || "",
    in_reply_to_id: comment.in_reply_to_id ?? null,
  };
}

function commitFilePayload(file) {
  return {
    filename: file.filename || "",
    status: file.status || "",
    additions: file.additions || 0,
    deletions: file.deletions || 0,
    changes: file.changes || 0,
    blob_url: file.blob_url || "",
  };
}

function commitPayload(commit, diffExists) {
  const commitData =
    commit.commit && typeof commit.commit === "object" ? commit.commit : {};
  const author =
    commitData.author && typeof commitData.author === "object"
      ? commitData.author
      : {};
  const files = Array.isArray(commit.files) ? commit.files : [];
  const stats =
    commit.stats && typeof commit.stats === "object" ? commit.stats : {};
  const [message, messageTruncated] = truncateText(commitData.message, 2_000);
  return {
    sha: commit.sha || "",
    message,
    message_truncated: messageTruncated,
    author_name: author.name || login(commit.author),
    author_date: author.date || "",
    html_url: commit.html_url || "",
    additions: stats.additions || 0,
    deletions: stats.deletions || 0,
    total_changes: stats.total || 0,
    files: files
      .slice(0, MAX_COMMIT_FILE_ITEMS)
      .filter((f) => f && typeof f === "object")
      .map(commitFilePayload),
    files_truncated: files.length > MAX_COMMIT_FILE_ITEMS,
    diff_available: diffExists,
  };
}

function commitEventDetails(commit) {
  const commitData =
    commit.commit && typeof commit.commit === "object" ? commit.commit : {};
  const author =
    commitData.author && typeof commitData.author === "object"
      ? commitData.author
      : {};
  const committer =
    commitData.committer && typeof commitData.committer === "object"
      ? commitData.committer
      : {};
  const githubAuthor =
    commit.author && typeof commit.author === "object" ? commit.author : null;
  return {
    actor: githubAuthor
      ? userPayload(githubAuthor)
      : { login: author.name || "unknown", html_url: "" },
    created_at: author.date || committer.date || "",
  };
}

function timelineEventPayload(event, commitDetails) {
  const eventName = event.event || "unknown";
  let actor =
    event.actor || event.user || event.review_requester || event.author;
  let createdAt = event.created_at || event.submitted_at || "";
  if (!createdAt && event.author && typeof event.author === "object") {
    createdAt = event.author.date || "";
  }
  if (eventName === "committed" && commitDetails) {
    actor = commitDetails.actor;
    createdAt = commitDetails.created_at;
  } else {
    actor = userPayload(actor);
  }
  let message = "";
  if (eventName === "committed") message = event.message || "";
  else if (eventName === "commented" || eventName === "reviewed")
    message = event.body || "";
  const [shortMessage, truncated] = truncateText(message, 500);
  return {
    id: Number.isInteger(event.id) ? event.id : null,
    event: eventName,
    actor,
    created_at: createdAt,
    state: event.state || "",
    sha: event.sha || event.commit_id || "",
    message: shortMessage,
    message_truncated: truncated,
    html_url: event.html_url || event.commit_url || "",
  };
}

function projectLanguage(prJson) {
  const direct =
    typeof prJson.language === "string" ? prJson.language.trim() : "";
  if (direct) return direct.slice(0, 100);
  const language = prJson.base?.repo?.language;
  return typeof language === "string" ? language.trim().slice(0, 100) : "";
}

function cveList(value) {
  const items = Array.isArray(value)
    ? value
    : Array.isArray(value?.cves)
      ? value.cves
      : [];
  return [...new Set(items.filter(Boolean).map(String))].sort();
}

function cweList(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.keys(value)
    .sort()
    .map((id) => {
      const details =
        value[id] && typeof value[id] === "object" ? value[id] : {};
      return {
        id,
        mentioned: Boolean(details.mentioned),
        via_cves: [
          ...new Set(
            (Array.isArray(details.via_cves) ? details.via_cves : [])
              .filter(Boolean)
              .map(String),
          ),
        ].sort(),
      };
    });
}

function normalizePr(owner, repo, number, directory) {
  const warnings = [];
  const budget = makeBudget();
  const mainPath = path.join(directory, `${number}.json`);
  let prJson = fs.existsSync(mainPath)
    ? loadJson(mainPath, warnings, budget)
    : {};
  if (!prJson || typeof prJson !== "object" || Array.isArray(prJson)) {
    prJson = {};
    warnings.push(`${number}.json did not contain a JSON object.`);
  }

  const commentsPath = path.join(directory, "comments.json");
  const commentsJson = fs.existsSync(commentsPath)
    ? loadJson(commentsPath, warnings, budget)
    : [];
  const comments = Array.isArray(commentsJson) ? commentsJson : [];

  const reviews = [];
  const reviewComments = [];
  let reviewCommentCount = 0;
  let reviewFileCount = 0;
  const reviewsDir = path.join(directory, "reviews");
  if (isDirectory(reviewsDir)) {
    const reviewPaths = jsonFiles(reviewsDir, /^[0-9]+\.json$/i);
    reviewFileCount = reviewPaths.length;
    if (reviewPaths.length > MAX_REVIEW_FILES) {
      warnings.push(
        `Skipped ${reviewPaths.length - MAX_REVIEW_FILES} review files: too many files in reviews directory.`,
      );
    }
    for (const file of reviewPaths.slice(0, MAX_REVIEW_FILES)) {
      const value = loadJson(file, warnings, budget);
      if (value && typeof value === "object" && !Array.isArray(value))
        reviews.push(reviewPayload(value));
    }
    const reviewCommentsPath = path.join(reviewsDir, "comments.json");
    if (fs.existsSync(reviewCommentsPath)) {
      const value = loadJson(reviewCommentsPath, warnings, budget);
      if (Array.isArray(value)) {
        reviewCommentCount = value.length;
        reviewComments.push(
          ...value
            .slice(0, MAX_REVIEW_COMMENT_ITEMS)
            .filter((item) => item && typeof item === "object")
            .map(reviewCommentPayload),
        );
      }
    }
  }

  const commits = [];
  const commitDetailsBySha = new Map();
  let commitFileCount = 0;
  const commitsDir = path.join(directory, "commits");
  if (isDirectory(commitsDir)) {
    const paths = jsonFiles(commitsDir);
    commitFileCount = paths.length;
    if (paths.length > MAX_COMMIT_FILES) {
      warnings.push(
        `Skipped ${paths.length - MAX_COMMIT_FILES} commit files: too many files in commits directory.`,
      );
    }
    for (const file of paths.slice(0, MAX_COMMIT_FILES)) {
      const value = loadJson(file, warnings, budget);
      if (value && typeof value === "object" && !Array.isArray(value)) {
        const diffExists = isRegularFile(file.replace(/\.json$/i, ".diff"));
        commits.push(commitPayload(value, diffExists));
        if (value.sha)
          commitDetailsBySha.set(value.sha, commitEventDetails(value));
      }
    }
    commits.sort(
      (a, b) =>
        Number(!a.author_date) - Number(!b.author_date) ||
        a.author_date.localeCompare(b.author_date),
    );
  }

  const timelinePath = path.join(directory, "timeline.json");
  const timelineJson = fs.existsSync(timelinePath)
    ? loadJson(timelinePath, warnings, budget)
    : [];
  const timelineItems = Array.isArray(timelineJson) ? timelineJson : [];
  const timeline = timelineItems
    .slice(0, MAX_TIMELINE_ITEMS)
    .filter((item) => item && typeof item === "object")
    .map((item) =>
      timelineEventPayload(
        item,
        commitDetailsBySha.get(item.sha || item.commit_id || ""),
      ),
    );

  const expectedFiles = [
    [`${number}.json`, mainPath],
    [`${number}.diff`, path.join(directory, `${number}.diff`)],
    ["comments.json", commentsPath],
    ["reviews/comments.json", path.join(reviewsDir, "comments.json")],
    ["timeline.json", timelinePath],
  ];
  const missingFiles = expectedFiles
    .filter(([, file]) => !fs.existsSync(file))
    .map(([name]) => name);

  const [body, bodyTruncated] = truncateText(prJson.body);
  const data = {
    available: true,
    configured: true,
    relative_path: `${owner}/${repo}/${number}`,
    github_files_url: `https://github.com/${owner}/${repo}/pull/${number}/files`,
    github_diff_url: `https://github.com/${owner}/${repo}/pull/${number}.diff`,
    warnings,
    missing_files: missingFiles,
    pr: {
      title: prJson.title || "",
      state: prJson.state || "",
      language: projectLanguage(prJson),
      draft: Boolean(prJson.draft),
      merged: Boolean(prJson.merged),
      user: userPayload(prJson.user),
      body,
      body_truncated: bodyTruncated,
      created_at: prJson.created_at || "",
      updated_at: prJson.updated_at || "",
      closed_at: prJson.closed_at || "",
      merged_at: prJson.merged_at || "",
      labels: labelNames(prJson.labels),
      assignees: (Array.isArray(prJson.assignees) ? prJson.assignees : []).map(
        login,
      ),
      requested_reviewers: (Array.isArray(prJson.requested_reviewers)
        ? prJson.requested_reviewers
        : []
      ).map(login),
      head: refPayload(prJson.head),
      base: refPayload(prJson.base),
      comments: prJson.comments || 0,
      review_comments: prJson.review_comments || 0,
      commits: prJson.commits || 0,
      additions: prJson.additions || 0,
      deletions: prJson.deletions || 0,
      changed_files: prJson.changed_files || 0,
    },
    diff: readDiff(path.join(directory, `${number}.diff`)),
    comments: comments
      .slice(0, MAX_COMMENT_ITEMS)
      .filter((item) => item && typeof item === "object")
      .map(commentPayload),
    comments_truncated: comments.length > MAX_COMMENT_ITEMS,
    reviews: reviews.slice(0, MAX_REVIEW_ITEMS),
    reviews_truncated:
      reviewFileCount > MAX_REVIEW_ITEMS || reviews.length > MAX_REVIEW_ITEMS,
    review_comments: reviewComments,
    review_comments_truncated: reviewCommentCount > MAX_REVIEW_COMMENT_ITEMS,
    commits: commits.slice(0, MAX_COMMIT_ITEMS),
    commits_truncated: commitFileCount > MAX_COMMIT_ITEMS,
    timeline,
    timeline_truncated: timelineItems.length > MAX_TIMELINE_ITEMS,
    cves: fs.existsSync(path.join(directory, "cves.json"))
      ? cveList(loadJson(path.join(directory, "cves.json"), warnings, budget))
      : [],
    cwes: fs.existsSync(path.join(directory, "cwes.json"))
      ? cweList(loadJson(path.join(directory, "cwes.json"), warnings, budget))
      : [],
  };
  return data;
}

function* scanPullRequests(base) {
  if (!isInputDirectory(base)) return;
  for (const owner of fs.readdirSync(base).sort()) {
    const ownerDir = path.join(base, owner);
    if (!isDirectory(ownerDir)) continue;
    for (const repo of fs.readdirSync(ownerDir).sort()) {
      const repoDir = path.join(ownerDir, repo);
      if (!isDirectory(repoDir)) continue;
      for (const numberName of fs
        .readdirSync(repoDir)
        .sort((a, b) => Number(a) - Number(b))) {
        if (!/^\d+$/.test(numberName)) continue;
        const prDir = path.join(repoDir, numberName);
        if (isDirectory(prDir))
          yield { owner, repo, number: Number(numberName), directory: prDir };
      }
    }
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

const entries = [];
if (isInputDirectory(inputDir)) {
  for (const item of scanPullRequests(inputDir)) {
    const data = normalizePr(
      item.owner,
      item.repo,
      item.number,
      item.directory,
    );
    const encodedPath = [item.owner, item.repo, String(item.number)]
      .map(encodeURIComponent)
      .join("/");
    const dataPath = `data/prs/${encodedPath}.json`;
    writeJson(path.join(outputDir, "prs", `${encodedPath}.json`), data);
    const pr = data.pr;
    entries.push({
      key: `${item.owner}/${item.repo}/${item.number}`,
      owner: item.owner,
      repo: item.repo,
      number: item.number,
      title: pr.title || `${item.owner}/${item.repo}#${item.number}`,
      state: pr.state || "unknown",
      language: pr.language || "",
      merged: pr.merged,
      draft: pr.draft,
      author: pr.user.login,
      created_at: pr.created_at,
      updated_at: pr.updated_at,
      additions: pr.additions,
      deletions: pr.deletions,
      changed_files: pr.changed_files,
      comments: pr.comments,
      review_comments: pr.review_comments,
      data_path: dataPath,
    });
  }
}

entries.sort(
  (a, b) =>
    b.updated_at.localeCompare(a.updated_at) || a.key.localeCompare(b.key),
);
writeJson(path.join(outputDir, "manifest.json"), {
  generated_at: new Date().toISOString(),
  count: entries.length,
  pull_requests: entries,
});
console.log(
  `Indexed ${entries.length} pull request${entries.length === 1 ? "" : "s"} from ${inputDir}`,
);
if (!isInputDirectory(inputDir))
  console.log("No data/ directory found; created an empty manifest.");
