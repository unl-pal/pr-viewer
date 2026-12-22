# Standalone PR Viewer

A frontend-only viewer for browsing a locally cached collection of GitHub pull requests. It preserves the rich pull-request display from the CREST labeling application—including metadata, Markdown, diffs, commits, reviews, comments, timelines, security references, and coding-agent sessions—but does not require Django, PostgreSQL, Docker, or a backend API.

## How it works

Web browsers cannot directly list arbitrary folders on disk. Therefore, this project includes a small Node.js indexing script that scans a local `data/` directory and converts the cached pull-request files into static JSON under `public/data/`. The React application then runs entirely in the browser using those static files.

The generated files in `public/data/` are derived artifacts. Do not edit them directly; update the source dataset and rebuild the index instead.

## Dataset layout

The dataset must use this directory structure:

```text
data/
└── <owner>/
    └── <repository>/
        └── <pull-request-number>/
            ├── <pull-request-number>.json
            ├── <pull-request-number>.diff
            ├── comments.json
            ├── timeline.json
            ├── reviews/
            │   ├── <review-id>.json
            │   └── comments.json
            ├── commits/
            │   ├── <commit-sha>.json
            │   └── <commit-sha>.diff
            ├── tasks/
            │   └── <sequence>-<task-uuid>/
            │       ├── task.json
            │       ├── prompts/
            │       │   └── <sequence>.txt
            │       └── sessions/
            │           ├── <sequence>-<session-uuid>.json
            │           └── <sequence>-<session-uuid>.log
            ├── cves.json
            └── cwes.json
```

Only the owner/repository/pull-request directories themselves are required for discovery. Individual files and optional directories may be missing; the viewer will show the available data and identify missing optional files. Coding-agent task metadata lives in `task.json`; sessions normally have a numbered JSON metadata file and matching `.log`, while `prompts/<sequence>.txt` can provide the prompt for follow-up sessions.

Example:

```text
data/
└── octo-org/
    └── octo-repo/
        └── 42/
            ├── 42.json
            ├── 42.diff
            ├── comments.json
            ├── timeline.json
            ├── reviews/
            │   ├── 99.json
            │   └── comments.json
            └── commits/
                └── abc123.json
```

## Setup

Requirements:

- Node.js and npm

Install dependencies:

```bash
cd ~/Documents/pr-viewer
npm install
```

## Running the viewer

Copy or symlink the dataset into the project as `data/`, then start the development server:

```bash
npm run dev
```

Open the local URL printed by Vite, normally:

```text
http://localhost:5173/
```

You can also point the indexer at a dataset stored somewhere else without copying it:

```bash
PR_VIEWER_DATA_DIR=/path/to/data npm run dev
```

The indexer runs automatically before `npm run dev` and `npm run build`.

## Docker

The project can build a self-contained Docker image. The image indexes the dataset when the container starts, so the dataset can be mounted at runtime without rebuilding the image. Images published through GitHub Actions are multi-architecture images supporting both `linux/amd64` and `linux/arm64` hosts, including Apple-silicon Macs.

Build the image:

```bash
docker build -t pr-viewer .
```

Run it with a dataset mounted read-only at the default `/input` location:

```bash
docker run --rm \
  -p 8080:8080 \
  -v /path/to/dataset:/input:ro \
  pr-viewer
```

Then open:

```text
http://localhost:8080/
```

No dataset environment variable is needed for the normal workflow: the image is configured to read `/input`, so mounting the host dataset there is sufficient.

If you need to use a different container path for an advanced deployment, mount the dataset there and set `PR_VIEWER_DATA_DIR` to the same path:

```bash
docker run --rm \
  -p 8080:8080 \
  -v /path/to/dataset:/custom-input:ro \
  -e PR_VIEWER_DATA_DIR=/custom-input \
  pr-viewer
```

The container listens on port `8080` by default. To use another port inside the container, set `PORT` and adjust the published port:

```bash
docker run --rm \
  -p 9090:9090 \
  -e PORT=9090 \
  -v /path/to/dataset:/input:ro \
  pr-viewer
```

A convenience `compose.yaml` is also included. It expects the dataset at `./data` and can be started with:

```bash
docker compose up --build
```

Dataset changes are indexed during container startup. Restart or recreate the container after changing the dataset:

```bash
docker compose up --force-recreate
```

A rebuild is not required for dataset-only changes; recreating or restarting the container is enough because indexing happens at container startup.

The container runs as the unprivileged `node` user. Ensure the mounted dataset files and directories are readable by that user or by everyone.

### Automated publication to GHCR

The repository includes a GitHub Actions workflow at `.github/workflows/publish-image.yml`. On every push to `main`, it builds the Docker image and publishes it to GitHub Container Registry as:

```text
ghcr.io/unl-pal/pr-viewer:latest
ghcr.io/unl-pal/pr-viewer:sha-<commit>
```

The workflow uses the repository's automatic `GITHUB_TOKEN` with `packages: write` permission, so no separate registry token is required for a standard same-repository setup. After the first successful publication, review the package visibility and repository linkage in GitHub's package settings if the image should be publicly pullable.

The published image can be run without building locally:

```bash
docker run --rm \
  -p 8080:8080 \
  -v /path/to/dataset:/input:ro \
  ghcr.io/unl-pal/pr-viewer:latest
```

## Browsing pull requests

The home page provides:

- text search across title, repository, author, language, and PR number
- repository, language, and state filters
- a paginated results table

Select a pull request to view its details. Detail pages can include:

- title, state, author, timestamps, branches, labels, assignees, and reviewers
- the rendered pull-request description
- additions, deletions, changed-file counts, and comment counts
- a syntax-highlighted diff viewer with a file tree and unified/split display controls
- commit details and changed-file tables
- reviews, inline review comments, issue comments, and timeline entries
- coding-agent tasks, session metadata, prompts, and local session logs when present
- CVE and CWE references when present
- links to the corresponding objects on GitHub

Browser-generated detail URLs use the `?pr=` query parameter and can be bookmarked or shared with someone serving the same dataset.

## Updating the dataset

If files are added, removed, or changed while the viewer is already running, regenerate the static index:

```bash
npm run data
```

Alternatively restart the development server, since `npm run dev` indexes the dataset during startup.

## Production build

Create a static production build:

```bash
npm run build
```

The output is written to `dist/`. It contains the compiled frontend plus the indexed dataset JSON and can be served by any ordinary static web server.

Preview the production build locally:

```bash
npm run preview
```

A static server is required; opening `dist/index.html` directly with a `file://` URL will not work because browsers restrict `fetch()` access to local files.

If the dataset changes, run `npm run build` again before deploying or copying `dist/`.

## Data limits

The indexer intentionally mirrors the original application's display limits. Very large diffs, long text fields, and large collections may be truncated for browser performance. The original dataset files are not modified.

## Troubleshooting

### “No pull requests indexed”

Check that:

1. the dataset is at `~/Documents/pr-viewer/data`, or `PR_VIEWER_DATA_DIR` points to it;
2. the directory hierarchy is `owner/repository/number`;
3. pull-request directories are numeric; and
4. you have run `npm run data` or restarted the server after changing the dataset.

### A pull request is listed but details are incomplete

Open the detail page and look for “Missing local files” or data warnings. The source cache may not contain every optional JSON or diff file.

### The production page is blank when opened as a file

Serve `dist/` with a static web server instead of using `file://`, for example:

```bash
npm run preview
```

or copy `dist/` to any static hosting service.

## Development commands

```bash
npm run data          # regenerate the static dataset index
npm run dev           # index data and start the development server
npm run build         # index data and create a static production build
npm run preview       # serve the production build locally
npm run lint          # run ESLint
npm run format        # format files with Prettier
npm run format:check  # check Prettier formatting
```
