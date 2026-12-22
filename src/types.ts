export type PrDataUser = {
  login: string;
  html_url?: string;
};

export type PullRequestComment = {
  id: number | null;
  user: PrDataUser;
  body: string;
  body_truncated: boolean;
  created_at: string;
  updated_at: string;
  html_url: string;
  author_association: string;
};

export type PullRequestReview = PullRequestComment & {
  state: string;
  submitted_at: string;
  commit_id: string;
};

export type PullRequestReviewComment = PullRequestComment & {
  path: string;
  diff_hunk: string;
  diff_hunk_truncated: boolean;
  line: number | null;
  start_line: number | null;
  original_line: number | null;
  original_start_line: number | null;
  side: string;
  start_side: string;
  subject_type: string;
  in_reply_to_id: number | null;
};

export type PullRequestCommit = {
  sha: string;
  message: string;
  message_truncated: boolean;
  author_name: string;
  author_date: string;
  html_url: string;
  additions: number;
  deletions: number;
  total_changes: number;
  files: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    changes: number;
    blob_url: string;
  }>;
  files_truncated: boolean;
  diff_available: boolean;
};

export type PullRequestTimelineEvent = {
  id: number | null;
  event: string;
  actor: PrDataUser;
  created_at: string;
  state: string;
  sha: string;
  message: string;
  message_truncated: boolean;
  html_url: string;
};

export type PullRequestAgentSession = {
  id: string;
  name: string;
  state: string;
  model: string;
  base_ref: string;
  head_ref: string;
  created_at: string;
  updated_at: string;
  completed_at: string;
  prompt: string;
  prompt_truncated: boolean;
  log: {
    available: boolean;
    content: string;
    truncated: boolean;
    size_bytes: number;
  };
};

export type PullRequestAgentTask = {
  id: string;
  name: string;
  state: string;
  created_at: string;
  updated_at: string;
  html_url: string;
  sessions: PullRequestAgentSession[];
  sessions_truncated: boolean;
};

export type PullRequestData = {
  available: boolean;
  configured: boolean;
  relative_path?: string;
  github_files_url: string;
  github_diff_url: string;
  warnings?: string[];
  missing_files?: string[];
  pr?: {
    title: string;
    state: string;
    language: string;
    draft: boolean;
    merged: boolean;
    user: PrDataUser;
    body: string;
    body_truncated: boolean;
    created_at: string;
    updated_at: string;
    closed_at: string;
    merged_at: string;
    labels: string[];
    assignees: string[];
    requested_reviewers: string[];
    head: { ref: string; sha: string; repo: string };
    base: { ref: string; sha: string; repo: string };
    comments: number;
    review_comments: number;
    commits: number;
    additions: number;
    deletions: number;
    changed_files: number;
  };
  diff?: {
    available: boolean;
    content: string;
    truncated: boolean;
    size_bytes: number;
  };
  comments?: PullRequestComment[];
  comments_truncated?: boolean;
  reviews?: PullRequestReview[];
  reviews_truncated?: boolean;
  review_comments?: PullRequestReviewComment[];
  review_comments_truncated?: boolean;
  commits?: PullRequestCommit[];
  commits_truncated?: boolean;
  timeline?: PullRequestTimelineEvent[];
  timeline_truncated?: boolean;
  cves?: string[];
  cwes?: Array<{ id: string; mentioned: boolean; via_cves: string[] }>;
  agent_tasks?: PullRequestAgentTask[];
  agent_tasks_truncated?: boolean;
};

export type ManifestEntry = {
  key: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  state: string;
  language: string;
  merged: boolean;
  draft: boolean;
  author: string;
  created_at: string;
  updated_at: string;
  additions: number;
  deletions: number;
  changed_files: number;
  comments: number;
  review_comments: number;
  data_path: string;
};

export type Manifest = {
  generated_at: string;
  count: number;
  pull_requests: ManifestEntry[];
};
