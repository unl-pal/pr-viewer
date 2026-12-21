import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
  type HTMLAttributes,
  type TableHTMLAttributes,
  type ThHTMLAttributes,
} from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type {
  PullRequestComment,
  PullRequestCommit,
  PullRequestData,
  PullRequestReview,
  PullRequestReviewComment,
  PullRequestTimelineEvent,
} from "../types";
import DiffViewer, { DiffHunkPreview } from "./DiffViewer";
import ExternalLink from "./ExternalLink";
import { ScrollRegion } from "./ScrollRegion";
import { scrollBehaviorRespectingReducedMotion } from "../motion";

function date(value: string | undefined) {
  return value ? new Date(value).toLocaleString() : "—";
}

function ExternalUser({
  user,
}: {
  user: { login: string; html_url?: string };
}) {
  if (!user.html_url) return <>{user.login}</>;
  return <ExternalLink href={user.html_url}>{user.login}</ExternalLink>;
}

function activityLabel(activity: string, user: string, timestamp: string) {
  return `${activity} by ${user}${timestamp ? `, ${date(timestamp)}` : ""}`;
}

function HeadingGitHubLink({
  href,
  label,
  className = "",
}: {
  href: string;
  label: string;
  className?: string;
}) {
  if (!href) return null;
  return (
    <ExternalLink
      aria-label={`Open ${label} on GitHub in a new tab`}
      className={`heading-github-link${className ? ` ${className}` : ""}`}
      href={href}
    >
      GitHub
    </ExternalLink>
  );
}

function HeadingLinkedDetails({
  children,
  detailsClassName,
  href,
  id,
  initialOpen = false,
  label,
  shellClassName,
  summary,
}: {
  children: ReactNode;
  detailsClassName: string;
  href: string;
  id: string;
  initialOpen?: boolean;
  label: string;
  shellClassName: string;
  summary: ReactNode;
}) {
  const [defaultOpen] = useState(initialOpen);
  const [isOpen, setIsOpen] = useState(initialOpen);
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = initialOpen;
    setIsOpen(initialOpen);
  }, [initialOpen]);

  const headingLink = (
    <HeadingGitHubLink
      className="item-heading-link"
      href={href}
      label={label}
    />
  );

  return (
    <div
      className={`linked-details-shell ${shellClassName}${
        href ? " has-heading-link" : ""
      }`}
    >
      <details
        className={detailsClassName}
        id={id}
        onToggle={(event) => setIsOpen(event.currentTarget.open)}
        open={defaultOpen}
        ref={detailsRef}
      >
        <summary>{summary}</summary>
        {isOpen ? headingLink : null}
        {children}
      </details>
      {isOpen ? null : headingLink}
    </div>
  );
}

function CveLink({ id }: { id: string }) {
  return (
    <ExternalLink
      href={`https://www.cve.org/CVERecord?id=${encodeURIComponent(id)}`}
    >
      {id}
    </ExternalLink>
  );
}

function CweLink({ id }: { id: string }) {
  const number = id.replace(/^CWE-/i, "");
  return (
    <ExternalLink
      href={`https://cwe.mitre.org/data/definitions/${encodeURIComponent(number)}.html`}
    >
      {id}
    </ExternalLink>
  );
}

function CveList({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id, index) => (
        <span key={id}>
          {index > 0 ? ", " : ""}
          <CveLink id={id} />
        </span>
      ))}
    </>
  );
}

function truncationNote(truncated: boolean | undefined) {
  return truncated ? (
    <p className="muted small">Content truncated for display.</p>
  ) : null;
}

type MarkdownAnchorProps = AnchorHTMLAttributes<HTMLAnchorElement> & ExtraProps;
type MarkdownTableProps = TableHTMLAttributes<HTMLTableElement> & ExtraProps;
type MarkdownPreProps = HTMLAttributes<HTMLPreElement> & ExtraProps;
type MarkdownTableHeaderProps = ThHTMLAttributes<HTMLTableCellElement> &
  ExtraProps;

function MarkdownLink({
  node,
  children,
  href,
  ...linkProps
}: MarkdownAnchorProps) {
  void node;
  if (href && /^https?:\/\//i.test(href)) {
    return (
      <ExternalLink href={href} {...linkProps}>
        {children}
      </ExternalLink>
    );
  }
  return (
    <a href={href} {...linkProps}>
      {children}
    </a>
  );
}

function MarkdownTable({ node, children, ...tableProps }: MarkdownTableProps) {
  void node;
  return (
    <ScrollRegion className="markdown-table-wrap" label="Markdown table">
      <table {...tableProps}>{children}</table>
    </ScrollRegion>
  );
}

function MarkdownPre({ node, children }: MarkdownPreProps) {
  void node;
  return (
    <ScrollRegion as="pre" label="Markdown code block">
      {children}
    </ScrollRegion>
  );
}

function MarkdownTableHeader({
  node,
  children,
  ...headerProps
}: MarkdownTableHeaderProps) {
  void node;
  return (
    <th {...headerProps} scope="col">
      {children}
    </th>
  );
}

const markdownComponents: Components = {
  a: MarkdownLink,
  pre: MarkdownPre,
  table: MarkdownTable,
  th: MarkdownTableHeader,
};

function GitHubMarkdown({ children }: { children: string }) {
  return (
    <div className="markdown-body">
      <Markdown
        components={markdownComponents}
        rehypePlugins={[rehypeRaw, rehypeSanitize, rehypeHighlight]}
        remarkPlugins={[remarkGfm]}
      >
        {children}
      </Markdown>
    </div>
  );
}

function DetailsControls({
  setControl,
}: {
  setControl: React.Dispatch<
    React.SetStateAction<{ open: boolean; key: number }>
  >;
}) {
  return (
    <div className="details-controls">
      <button
        type="button"
        className="link-button"
        onClick={() => setControl((s) => ({ open: true, key: s.key + 1 }))}
      >
        Expand all
      </button>
      <button
        type="button"
        className="link-button"
        onClick={() => setControl((s) => ({ open: false, key: s.key + 1 }))}
      >
        Collapse all
      </button>
    </div>
  );
}

type PrSectionLink = {
  id: string;
  label: string;
};

type TimelineLocalTarget = Pick<PullRequestComment, "id" | "html_url">;

function commitElementId(
  commit: Pick<PullRequestCommit, "sha">,
  index: number,
) {
  return `pr-commit-${commit.sha || `position-${index}`}`;
}

function issueCommentElementId(comment: TimelineLocalTarget, index: number) {
  return `pr-issue-comment-${comment.id ?? `position-${index}`}`;
}

function reviewCommentElementId(comment: TimelineLocalTarget, index: number) {
  return `pr-review-comment-${comment.id ?? `position-${index}`}`;
}

function reviewElementId(review: TimelineLocalTarget, index: number) {
  return `pr-review-${review.id ?? `position-${index}`}`;
}

function linkedActivityReference(
  htmlUrl: string,
): { kind: "issue" | "review" | "pull_review"; id: number } | null {
  const fragment = htmlUrl.split("#")[1] ?? "";
  const issueMatch = /^issuecomment-(\d+)$/.exec(fragment);
  if (issueMatch) return { kind: "issue", id: Number(issueMatch[1]) };
  const reviewMatch = /^discussion_r(\d+)$/.exec(fragment);
  if (reviewMatch) return { kind: "review", id: Number(reviewMatch[1]) };
  const pullReviewMatch = /^pullrequestreview-(\d+)$/.exec(fragment);
  if (pullReviewMatch) {
    return { kind: "pull_review", id: Number(pullReviewMatch[1]) };
  }
  return null;
}

function findLinkedActivityTarget<T extends TimelineLocalTarget>(
  items: T[],
  elementId: (item: T, index: number) => string,
  event: PullRequestTimelineEvent,
  referenceKind: "issue" | "review" | "pull_review",
) {
  let index = event.html_url
    ? items.findIndex((item) => item.html_url === event.html_url)
    : -1;
  if (index < 0) {
    const reference = linkedActivityReference(event.html_url);
    const linkedId = reference
      ? reference.kind === referenceKind
        ? reference.id
        : null
      : event.id;
    if (linkedId != null) {
      index = items.findIndex((item) => item.id === linkedId);
    }
  }
  return index >= 0 ? elementId(items[index], index) : null;
}

function timelineTargetId(
  event: PullRequestTimelineEvent,
  comments: PullRequestComment[],
  reviewComments: PullRequestReviewComment[],
  reviews: PullRequestReview[],
  commits: PullRequestCommit[],
) {
  if (event.event === "committed") {
    let index = event.sha
      ? commits.findIndex((commit) => commit.sha === event.sha)
      : -1;
    if (index < 0 && event.html_url) {
      index = commits.findIndex((commit) => commit.html_url === event.html_url);
    }
    return index >= 0 ? commitElementId(commits[index], index) : null;
  }
  if (event.event === "commented") {
    return (
      findLinkedActivityTarget(
        comments,
        issueCommentElementId,
        event,
        "issue",
      ) ??
      findLinkedActivityTarget(
        reviewComments,
        reviewCommentElementId,
        event,
        "review",
      )
    );
  }
  if (event.event === "reviewed") {
    return findLinkedActivityTarget(
      reviews,
      reviewElementId,
      event,
      "pull_review",
    );
  }
  return null;
}

function sectionLinksForData(data: PullRequestData | null): PrSectionLink[] {
  if (!data?.available) return [];

  const links: PrSectionLink[] = [];
  if (data.pr) links.push({ id: "pr-section-metadata", label: "Metadata" });
  if ((data.cves ?? []).length || (data.cwes ?? []).length) {
    links.push({ id: "pr-section-security", label: "Security" });
  }
  links.push({ id: "pr-section-diff", label: "Diff" });
  if (data.commits?.length) {
    links.push({ id: "pr-section-commits", label: "Commits" });
  }
  if (data.reviews?.length) {
    links.push({ id: "pr-section-reviews", label: "Reviews" });
  }
  if (data.review_comments?.length) {
    links.push({ id: "pr-section-review-comments", label: "Review comments" });
  }
  if (data.comments?.length) {
    links.push({ id: "pr-section-comments", label: "Comments" });
  }
  if (data.timeline?.length) {
    links.push({ id: "pr-section-timeline", label: "Timeline" });
  }
  return links;
}

export default function PrDataViewer({
  data,
  includeLabelFormJump = false,
}: {
  data: PullRequestData | null;
  includeLabelFormJump?: boolean;
}) {
  const [reviewCommentsControl, setReviewCommentsControl] = useState({
    open: true,
    key: 0,
  });
  const [issueCommentsControl, setIssueCommentsControl] = useState({
    open: true,
    key: 0,
  });
  const [reviewsControl, setReviewsControl] = useState({
    open: true,
    key: 0,
  });
  const sectionLinks = useMemo(() => sectionLinksForData(data), [data]);
  const [activeSection, setActiveSection] = useState("");

  useEffect(() => {
    const elements = sectionLinks
      .map((section) => document.getElementById(section.id))
      .filter((element): element is HTMLElement => element !== null);
    if (!elements.length) {
      setActiveSection("");
      return undefined;
    }

    const updateActiveSection = () => {
      const activationLine = 150;
      let current = elements[0].id;
      for (const element of elements) {
        if (element.getBoundingClientRect().top <= activationLine) {
          current = element.id;
        }
      }
      if (
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 8
      ) {
        current = elements[elements.length - 1].id;
      }
      setActiveSection(current);
    };

    updateActiveSection();
    window.addEventListener("scroll", updateActiveSection, { passive: true });
    return () => window.removeEventListener("scroll", updateActiveSection);
  }, [sectionLinks]);

  function jumpToSection(id: string, trackActive = true) {
    const element = document.getElementById(id);
    if (!element) return;
    element.scrollIntoView({
      behavior: scrollBehaviorRespectingReducedMotion(),
      block: "start",
    });
    if (trackActive) setActiveSection(id);
  }

  function jumpToTimelineTarget(id: string) {
    const element = document.getElementById(id);
    if (!element) return;
    if (element instanceof HTMLDetailsElement) {
      element.open = true;
      element
        .querySelector<HTMLElement>("summary")
        ?.focus({ preventScroll: true });
    }
    element.scrollIntoView({
      behavior: scrollBehaviorRespectingReducedMotion(),
      block: "start",
    });
    const sectionId = element.closest("section[id]")?.getAttribute("id");
    if (sectionId) setActiveSection(sectionId);
    window.history.pushState(null, "", `#${id}`);
  }

  if (!data) {
    return (
      <div className="empty-state">
        <h2>Loading local PR data…</h2>
      </div>
    );
  }

  const diffLinks = (
    <div className="pr-actions diff-actions">
      <ExternalLink
        className="button-link secondary-link"
        href={data.github_files_url}
      >
        Open diff on GitHub
      </ExternalLink>
      <ExternalLink
        className="button-link secondary-link"
        href={data.github_diff_url}
      >
        Raw .diff
      </ExternalLink>
    </div>
  );

  if (!data.available) {
    return (
      <div className="empty-state">
        <h2>No local PR data found</h2>
        <p>
          {data.configured
            ? "The configured data directory does not contain files for this pull request."
            : "No PR data directory is configured."}
        </p>
        <p>Use GitHub to review the pull request and diff.</p>
        {diffLinks}
      </div>
    );
  }

  const pr = data.pr;
  const comments = data.comments ?? [];
  const reviews = data.reviews ?? [];
  const reviewComments = data.review_comments ?? [];
  const commits = data.commits ?? [];
  const timeline = data.timeline ?? [];
  const cves = data.cves ?? [];
  const cwes = data.cwes ?? [];

  return (
    <div className="pr-local-data">
      <div className="local-data-header">
        <div>
          <p className="eyebrow">Local GitHub API data</p>
          <h2>{pr?.title || "Pull request details"}</h2>
          <p className="muted">
            {pr?.state}
            {pr?.merged ? " · merged" : ""}
            {pr?.draft ? " · draft" : ""} by{" "}
            {pr ? <ExternalUser user={pr.user} /> : "unknown"}
          </p>
        </div>
      </div>

      {data.warnings?.length ? (
        <div className="notice unresolved-result">
          <strong>Data warnings</strong>
          <ul>
            {data.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.missing_files?.length ? (
        <p className="muted small">
          Missing local files: {data.missing_files.join(", ")}
        </p>
      ) : null}

      {pr ? (
        <div className="pr-fact-grid">
          <div>
            <strong>+{pr.additions}</strong>
            <span>additions</span>
          </div>
          <div>
            <strong>−{pr.deletions}</strong>
            <span>deletions</span>
          </div>
          <div>
            <strong>{pr.changed_files}</strong>
            <span>files</span>
          </div>
          <div>
            <strong>{pr.commits}</strong>
            <span>commits</span>
          </div>
          <div>
            <strong>{pr.comments}</strong>
            <span>comments</span>
          </div>
          <div>
            <strong>{pr.review_comments}</strong>
            <span>review comments</span>
          </div>
        </div>
      ) : null}

      {sectionLinks.length + (includeLabelFormJump ? 1 : 0) > 1 ? (
        <nav className="pr-section-nav" aria-label="Pull request sections">
          <span className="pr-section-nav-label">Jump to</span>
          {sectionLinks.map((section) => (
            <button
              type="button"
              key={section.id}
              className={
                activeSection === section.id
                  ? "pr-section-nav-button active"
                  : "pr-section-nav-button"
              }
              aria-current={
                activeSection === section.id ? "location" : undefined
              }
              onClick={() => jumpToSection(section.id)}
            >
              {section.label}
            </button>
          ))}
          {includeLabelFormJump ? (
            <button
              type="button"
              className="pr-section-nav-button pr-label-form-jump"
              onClick={() => jumpToSection("label-form", false)}
            >
              Label form
            </button>
          ) : null}
        </nav>
      ) : null}

      {pr ? (
        <section className="data-section" id="pr-section-metadata">
          <h2>Metadata</h2>
          <dl className="metadata-grid">
            <dt>Language</dt>
            <dd>{pr.language || "—"}</dd>
            <dt>Created</dt>
            <dd>{date(pr.created_at)}</dd>
            <dt>Updated</dt>
            <dd>{date(pr.updated_at)}</dd>
            <dt>Closed</dt>
            <dd>{date(pr.closed_at)}</dd>
            <dt>Merged</dt>
            <dd>{date(pr.merged_at)}</dd>
            <dt>Base</dt>
            <dd>
              {pr.base.repo}:{pr.base.ref}
            </dd>
            <dt>Head</dt>
            <dd>
              {pr.head.repo}:{pr.head.ref}
            </dd>
            <dt>Labels</dt>
            <dd>{pr.labels.length ? pr.labels.join(", ") : "—"}</dd>
            <dt>Assignees</dt>
            <dd>{pr.assignees.length ? pr.assignees.join(", ") : "—"}</dd>
            <dt>Reviewers</dt>
            <dd>
              {pr.requested_reviewers.length
                ? pr.requested_reviewers.join(", ")
                : "—"}
            </dd>
          </dl>
          {pr.body ? (
            <details className="pr-description-details" open>
              <summary>Pull request description</summary>
              <div className="pr-description-content">
                <GitHubMarkdown>{pr.body}</GitHubMarkdown>
                {truncationNote(pr.body_truncated)}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {cves.length || cwes.length ? (
        <section className="data-section" id="pr-section-security">
          <h2>Security references</h2>
          {cves.length ? (
            <p>
              <strong>CVEs:</strong> <CveList ids={cves} />
            </p>
          ) : null}
          {cwes.length ? (
            <ScrollRegion
              className="table-wrap"
              label="CWE security references table"
            >
              <table>
                <caption>CWE security references for this pull request</caption>
                <thead>
                  <tr>
                    <th scope="col">CWE</th>
                    <th scope="col">Mentioned</th>
                    <th scope="col">Via CVEs</th>
                  </tr>
                </thead>
                <tbody>
                  {cwes.map((cwe) => (
                    <tr key={cwe.id}>
                      <td>
                        <CweLink id={cwe.id} />
                      </td>
                      <td>{cwe.mentioned ? "Yes" : "No"}</td>
                      <td>
                        {cwe.via_cves.length ? (
                          <CveList ids={cwe.via_cves} />
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          ) : null}
        </section>
      ) : null}

      <section className="data-section" id="pr-section-diff">
        <div className="data-section-heading">
          <h2>Pull request diff</h2>
          {diffLinks}
        </div>
        {data.diff?.available ? (
          <>
            <p className="muted small diff-size-note">
              Parsed diff ·{" "}
              {Math.round((data.diff.size_bytes / 1024) * 10) / 10} KB
            </p>
            <DiffViewer
              diff={data.diff.content}
              truncated={data.diff.truncated}
            />
          </>
        ) : (
          <div className="empty-state compact-empty">
            <p>No local PR diff file was downloaded for this pull request.</p>
          </div>
        )}
      </section>

      {commits.length ? (
        <section className="data-section" id="pr-section-commits">
          <h2>Commits</h2>
          {commits.map((commit, index) => (
            <HeadingLinkedDetails
              detailsClassName="commit-card"
              href={commit.html_url}
              id={commitElementId(commit, index)}
              key={commit.sha}
              label={`commit ${commit.sha.slice(0, 10)}`}
              shellClassName="commit-link-shell"
              summary={
                <>
                  <code>{commit.sha.slice(0, 10)}</code>{" "}
                  {commit.message.split("\n")[0]}
                  <span className="muted">
                    {" "}
                    +{commit.additions}/−{commit.deletions}
                  </span>
                </>
              }
            >
              <p className="pre-wrap">{commit.message}</p>
              <p className="muted small">
                {commit.author_name} · {date(commit.author_date)} ·{" "}
                {commit.diff_available
                  ? "local commit diff downloaded"
                  : "local commit diff unavailable"}
              </p>
              {commit.files.length ? (
                <ScrollRegion
                  className="table-wrap"
                  label={`Files changed in commit ${commit.sha.slice(0, 10)}`}
                >
                  <table>
                    <caption>
                      Files changed in commit {commit.sha.slice(0, 10)}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">File</th>
                        <th scope="col">Status</th>
                        <th scope="col">Additions</th>
                        <th scope="col">Deletions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {commit.files.map((file) => (
                        <tr key={`${commit.sha}-${file.filename}`}>
                          <td className="url-cell">
                            {file.blob_url ? (
                              <ExternalLink href={file.blob_url}>
                                {file.filename}
                              </ExternalLink>
                            ) : (
                              file.filename
                            )}
                          </td>
                          <td>{file.status}</td>
                          <td>{file.additions}</td>
                          <td>{file.deletions}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              ) : null}
              {truncationNote(commit.files_truncated)}
            </HeadingLinkedDetails>
          ))}
          {truncationNote(data.commits_truncated)}
        </section>
      ) : null}

      {reviews.length ? (
        <section className="data-section" id="pr-section-reviews">
          <div className="data-section-heading">
            <h2>Reviews</h2>
            <DetailsControls setControl={setReviewsControl} />
          </div>
          {reviews.map((review, index) => (
            <HeadingLinkedDetails
              detailsClassName="discussion-item collapsible-comment"
              href={review.html_url}
              id={reviewElementId(review, index)}
              initialOpen={reviewsControl.open}
              key={`${review.id}-${reviewsControl.key}`}
              label={activityLabel(
                "review",
                review.user.login,
                review.submitted_at,
              )}
              shellClassName="discussion-link-shell"
              summary={
                <>
                  <strong>{review.state}</strong> by {review.user.login} ·{" "}
                  {date(review.submitted_at)}
                </>
              }
            >
              <div className="discussion-comment-body">
                {review.body ? (
                  <GitHubMarkdown>{review.body}</GitHubMarkdown>
                ) : null}
              </div>
            </HeadingLinkedDetails>
          ))}
        </section>
      ) : null}

      {reviewComments.length ? (
        <section className="data-section" id="pr-section-review-comments">
          <div className="data-section-heading">
            <h2>Review comments</h2>
            <DetailsControls setControl={setReviewCommentsControl} />
          </div>
          {reviewComments.map((comment, index) => (
            <HeadingLinkedDetails
              detailsClassName="discussion-item collapsible-comment"
              href={comment.html_url}
              id={reviewCommentElementId(comment, index)}
              initialOpen={reviewCommentsControl.open}
              key={`${comment.id}-${reviewCommentsControl.key}`}
              label={activityLabel(
                "review comment",
                comment.user.login,
                comment.created_at,
              )}
              shellClassName="discussion-link-shell"
              summary={
                <>
                  {comment.user.login} · {date(comment.created_at)}
                  {comment.path ? (
                    <>
                      {" "}
                      ·{" "}
                      <code className="review-comment-path">
                        {comment.path}
                        {comment.line ? `:${comment.line}` : ""}
                      </code>
                    </>
                  ) : null}
                </>
              }
            >
              <div className="discussion-comment-body">
                {comment.diff_hunk ? (
                  <div className="review-comment-context">
                    <DiffHunkPreview
                      diffHunk={comment.diff_hunk}
                      path={comment.path}
                    />
                    {truncationNote(comment.diff_hunk_truncated)}
                  </div>
                ) : null}
                <GitHubMarkdown>{comment.body}</GitHubMarkdown>
                {truncationNote(comment.body_truncated)}
              </div>
            </HeadingLinkedDetails>
          ))}
        </section>
      ) : null}

      {comments.length ? (
        <section className="data-section" id="pr-section-comments">
          <div className="data-section-heading">
            <h2>Issue comments</h2>
            <DetailsControls setControl={setIssueCommentsControl} />
          </div>
          {comments.map((comment, index) => (
            <HeadingLinkedDetails
              detailsClassName="discussion-item collapsible-comment"
              href={comment.html_url}
              id={issueCommentElementId(comment, index)}
              initialOpen={issueCommentsControl.open}
              key={`${comment.id}-${issueCommentsControl.key}`}
              label={activityLabel(
                "comment",
                comment.user.login,
                comment.created_at,
              )}
              shellClassName="discussion-link-shell"
              summary={
                <>
                  {comment.user.login} · {date(comment.created_at)} ·{" "}
                  <span className="muted">{comment.author_association}</span>
                </>
              }
            >
              <div className="discussion-comment-body">
                <GitHubMarkdown>{comment.body}</GitHubMarkdown>
                {truncationNote(comment.body_truncated)}
              </div>
            </HeadingLinkedDetails>
          ))}
          {truncationNote(data.comments_truncated)}
        </section>
      ) : null}

      {timeline.length ? (
        <section className="data-section" id="pr-section-timeline">
          <h2>Timeline</h2>
          <div className="timeline-list">
            {timeline.map((event, index) => {
              const targetId = timelineTargetId(
                event,
                comments,
                reviewComments,
                reviews,
                commits,
              );
              const eventLabel = `${event.event.replaceAll("_", " ")}${
                event.sha ? ` ${event.sha.slice(0, 10)}` : ""
              }`;
              const isLinkedActivity = [
                "commented",
                "committed",
                "reviewed",
              ].includes(event.event);
              const targetKind =
                event.event === "committed"
                  ? "commit"
                  : event.event === "reviewed"
                    ? "review"
                    : "comment";
              const targetContext = `${event.actor.login}${
                event.created_at ? `, ${date(event.created_at)}` : ""
              }`;
              const internalTargetLabel = `${eventLabel}. Jump to the related ${targetKind} from ${targetContext}.`;
              const externalTargetLabel = `${eventLabel}. Open the related ${targetKind} from ${targetContext} on GitHub in a new tab.`;
              return (
                <div className="timeline-item" key={`${event.event}-${index}`}>
                  <div className="timeline-heading">
                    <strong>
                      {targetId ? (
                        <a
                          aria-label={internalTargetLabel}
                          href={`#${targetId}`}
                          onClick={(clickEvent) => {
                            if (
                              clickEvent.metaKey ||
                              clickEvent.altKey ||
                              clickEvent.ctrlKey ||
                              clickEvent.shiftKey
                            ) {
                              return;
                            }
                            clickEvent.preventDefault();
                            jumpToTimelineTarget(targetId);
                          }}
                        >
                          {eventLabel}
                        </a>
                      ) : isLinkedActivity && event.html_url ? (
                        <ExternalLink
                          aria-label={externalTargetLabel}
                          href={event.html_url}
                        >
                          {eventLabel}
                        </ExternalLink>
                      ) : (
                        eventLabel
                      )}
                    </strong>
                    <span className="timeline-meta">
                      <ExternalUser user={event.actor} />
                      {event.created_at ? ` · ${date(event.created_at)}` : ""}
                    </span>
                  </div>
                  {event.message && !isLinkedActivity ? (
                    <p className="pre-wrap muted">{event.message}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
          {truncationNote(data.timeline_truncated)}
        </section>
      ) : null}
    </div>
  );
}
