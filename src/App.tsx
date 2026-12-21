import { useEffect, useMemo, useState } from "react";
import PrDataViewer from "./components/PrDataViewer";
import { ScrollRegion } from "./components/ScrollRegion";
import type { Manifest, ManifestEntry, PullRequestData } from "./types";

function assetUrl(path: string) {
  const base = import.meta.env.BASE_URL;
  return `${base}${base.endsWith("/") ? path : `/${path}`}`;
}

function selectedKeyFromLocation() {
  return new URLSearchParams(window.location.search).get("pr");
}

function entryUrl(entry: ManifestEntry) {
  return `?pr=${encodeURIComponent(entry.key)}`;
}

function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString();
}

function formatNumber(value: number) {
  return new Intl.NumberFormat().format(value);
}

function Loading({ children }: { children: string }) {
  return (
    <div className="empty-state" role="status">
      <p>{children}</p>
    </div>
  );
}

function ErrorNotice({ children }: { children: string }) {
  return (
    <div className="notice error" role="alert">
      {children}
    </div>
  );
}

function PullRequestList({
  manifest,
  selectedKey,
  onSelect,
}: {
  manifest: Manifest;
  selectedKey: string | null;
  onSelect: (entry: ManifestEntry) => void;
}) {
  const [query, setQuery] = useState("");
  const [repository, setRepository] = useState("");
  const [language, setLanguage] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [page, setPage] = useState(1);

  const repositories = useMemo(
    () =>
      [
        ...new Set(
          manifest.pull_requests.map((pr) => `${pr.owner}/${pr.repo}`),
        ),
      ].sort(),
    [manifest],
  );
  const languages = useMemo(
    () =>
      [
        ...new Set(
          manifest.pull_requests.map((pr) => pr.language).filter(Boolean),
        ),
      ].sort(),
    [manifest],
  );
  const states = useMemo(
    () =>
      [
        ...new Set(
          manifest.pull_requests.map((pr) => pr.state).filter(Boolean),
        ),
      ].sort(),
    [manifest],
  );

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return manifest.pull_requests.filter((pr) => {
      if (repository && `${pr.owner}/${pr.repo}` !== repository) return false;
      if (language && pr.language !== language) return false;
      if (stateFilter && pr.state !== stateFilter) return false;
      if (!normalizedQuery) return true;
      const text = [pr.key, pr.title, pr.author, pr.language, `#${pr.number}`]
        .join("\n")
        .toLowerCase();
      return text.includes(normalizedQuery);
    });
  }, [manifest, query, repository, language, stateFilter]);

  const pageSize = 100;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));

  useEffect(() => {
    setPage(1);
  }, [query, repository, language, stateFilter]);

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);

  if (!manifest.count) {
    return (
      <div className="empty-state">
        <h2>No pull requests indexed</h2>
        <p>
          Place the dataset in a <code>data/</code> directory beside{" "}
          <code>package.json</code>, using the structure{" "}
          <code>data/owner/repository/number/</code>, then run{" "}
          <code>npm run data</code> or restart the development server.
        </p>
      </div>
    );
  }

  return (
    <>
      <section
        className="card browser-controls"
        aria-labelledby="browser-heading"
      >
        <div className="browser-heading-row">
          <div>
            <p className="eyebrow">Dataset</p>
            <h1 className="browser-title" id="browser-heading">
              Browse pull requests
            </h1>
          </div>
          <p className="muted" role="status">
            Showing {formatNumber(filtered.length)} of{" "}
            {formatNumber(manifest.count)} pull requests
          </p>
        </div>
        <div className="browser-filter-grid">
          <label>
            <span>Search</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Title, repository, author, or number"
            />
          </label>
          <label>
            <span>Repository</span>
            <select
              value={repository}
              onChange={(event) => setRepository(event.target.value)}
            >
              <option value="">All repositories</option>
              {repositories.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Language</span>
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
            >
              <option value="">All languages</option>
              {languages.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>State</span>
            <select
              value={stateFilter}
              onChange={(event) => setStateFilter(event.target.value)}
            >
              <option value="">All states</option>
              {states.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {filtered.length ? (
        <>
          <ScrollRegion
            className="table-wrap pr-browser-table-wrap"
            label="Pull request results table"
          >
            <table className="pr-browser-table">
              <caption>Pull requests in the local dataset</caption>
              <thead>
                <tr>
                  <th scope="col">Pull request</th>
                  <th scope="col">Repository</th>
                  <th scope="col">Author</th>
                  <th scope="col">State</th>
                  <th scope="col">Language</th>
                  <th scope="col">Changes</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((pr) => (
                  <tr
                    key={pr.key}
                    className={selectedKey === pr.key ? "selected-row" : ""}
                  >
                    <td>
                      <a
                        href={entryUrl(pr)}
                        onClick={(event) => {
                          if (
                            event.metaKey ||
                            event.altKey ||
                            event.ctrlKey ||
                            event.shiftKey
                          )
                            return;
                          event.preventDefault();
                          onSelect(pr);
                        }}
                      >
                        <span className="pr-browser-number">#{pr.number}</span>{" "}
                        {pr.title}
                      </a>
                    </td>
                    <td>
                      {pr.owner}/{pr.repo}
                    </td>
                    <td>{pr.author || "—"}</td>
                    <td>
                      {pr.state}
                      {pr.merged ? " · merged" : ""}
                      {pr.draft ? " · draft" : ""}
                    </td>
                    <td>{pr.language || "—"}</td>
                    <td>
                      <span className="diff-stat-added">
                        +{formatNumber(pr.additions)}
                      </span>{" "}
                      <span className="diff-stat-deleted">
                        −{formatNumber(pr.deletions)}
                      </span>
                      <span className="muted">
                        {" "}
                        in {formatNumber(pr.changed_files)} files
                      </span>
                    </td>
                    <td>{formatDate(pr.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
          <nav className="pagination-controls" aria-label="Pull request pages">
            <button
              type="button"
              className="secondary"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Previous
            </button>
            <span role="status">
              Page {page} of {pageCount}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={page >= pageCount}
              onClick={() =>
                setPage((current) => Math.min(pageCount, current + 1))
              }
            >
              Next
            </button>
          </nav>
        </>
      ) : (
        <div className="empty-state compact-empty">
          <p>No pull requests match the current filters.</p>
        </div>
      )}
    </>
  );
}

function PullRequestDetail({ entry }: { entry: ManifestEntry }) {
  const [data, setData] = useState<PullRequestData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError("");
    fetch(assetUrl(entry.data_path))
      .then((response) => {
        if (!response.ok)
          throw new Error(
            `Could not load pull request data (${response.status}).`,
          );
        return response.json() as Promise<PullRequestData>;
      })
      .then((value) => {
        if (!cancelled) setData(value);
      })
      .catch((fetchError: Error) => {
        if (!cancelled) setError(fetchError.message);
      });
    return () => {
      cancelled = true;
    };
  }, [entry]);

  if (error) return <ErrorNotice>{error}</ErrorNotice>;
  if (!data) return <Loading>Loading pull request data…</Loading>;
  return <PrDataViewer data={data} />;
}

export default function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [manifestError, setManifestError] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(
    selectedKeyFromLocation,
  );

  useEffect(() => {
    let cancelled = false;
    fetch(assetUrl("data/manifest.json"))
      .then((response) => {
        if (!response.ok)
          throw new Error(
            `Could not load the dataset manifest (${response.status}).`,
          );
        return response.json() as Promise<Manifest>;
      })
      .then((value) => {
        if (!cancelled) setManifest(value);
      })
      .catch((error: Error) => {
        if (!cancelled) setManifestError(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onPopState = () => setSelectedKey(selectedKeyFromLocation());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const selected = useMemo(
    () => manifest?.pull_requests.find((pr) => pr.key === selectedKey) ?? null,
    [manifest, selectedKey],
  );

  useEffect(() => {
    document.title = selected
      ? `#${selected.number} ${selected.title} · PR Viewer`
      : "PR Viewer";
  }, [selected]);

  function navigateTo(entry: ManifestEntry | null) {
    const url = entry ? entryUrl(entry) : window.location.pathname;
    window.history.pushState(null, "", url);
    setSelectedKey(entry?.key ?? null);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  return (
    <div className="app-shell standalone-shell">
      <header className="topbar">
        <a
          className="brand"
          href={window.location.pathname}
          onClick={(event) => {
            event.preventDefault();
            navigateTo(null);
          }}
        >
          PR Viewer
        </a>
      </header>

      <main className="content standalone-content">
        {manifestError ? <ErrorNotice>{manifestError}</ErrorNotice> : null}
        {!manifest && !manifestError ? (
          <Loading>Loading dataset index…</Loading>
        ) : null}
        {manifest ? (
          selected ? (
            <>
              <div className="breadcrumb-row">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => navigateTo(null)}
                >
                  ← All pull requests
                </button>
                <h1 className="detail-context-heading">
                  {selected.owner}/{selected.repo} #{selected.number}
                </h1>
              </div>
              <PullRequestDetail entry={selected} />
            </>
          ) : (
            <>
              {selectedKey ? (
                <ErrorNotice>
                  The requested pull request was not found in this dataset.
                </ErrorNotice>
              ) : null}
              <PullRequestList
                manifest={manifest}
                selectedKey={selectedKey}
                onSelect={navigateTo}
              />
            </>
          )
        ) : null}
      </main>
    </div>
  );
}
