"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { IconBrandGithub, IconLock, IconLockOpen, IconSearch } from "@tabler/icons-react";
import Logo, { LogoMark } from "./logo";
import {
  ApiError,
  getAuthMe,
  getGithubRepos,
  logoutAuth,
  openGithubRepo,
  type AuthMe,
  type GithubRepo,
} from "../lib/api";

const ACTIVE_REPO_KEY = "gitbot-cloud-repo";
const CloudContext = createContext<{ user: AuthMe["user"]; repoPath: string; repoName: string; openRepoPicker: () => void; logout: () => Promise<void> } | null>(null);

export function useCloudWorkspace() {
  return useContext(CloudContext);
}

export default function CloudEntry({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthMe | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [repo, setRepo] = useState<{ path: string; name: string; fullName: string } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [query, setQuery] = useState("");
  const [reposLoading, setReposLoading] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const loadId = useRef(0);
  const queryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    getAuthMe().then((result) => {
      if (!alive) return;
      setAuth(result);
      const authError = new URLSearchParams(window.location.search).get("auth_error");
      if (authError === "forbidden") setAuthError("Contact your administrator");
      else if (authError) setAuthError("Sign in could not be completed. Please try again.");
      if (result.cloudMode && result.authenticated) {
        try {
          const saved = localStorage.getItem(ACTIVE_REPO_KEY);
          if (saved) {
            const parsed = JSON.parse(saved) as { path?: string; name?: string; fullName?: string };
            if (parsed.path && parsed.name && parsed.fullName) {
              setRepo({ path: parsed.path, name: parsed.name, fullName: parsed.fullName });
              return;
            }
          }
      } catch {
          try { localStorage.removeItem(ACTIVE_REPO_KEY); } catch { /* storage unavailable */ }
        }
        setPickerOpen(true);
      }
    }).catch((error: unknown) => {
      if (!alive) return;
      if (error instanceof ApiError && error.status === 403) {
        setAuth({ cloudMode: true, authenticated: false });
        setAuthError("Contact your administrator");
      } else {
        setAuth({ cloudMode: false, authenticated: false });
      }
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!auth?.cloudMode || !auth.authenticated || !pickerOpen) return;
    if (queryTimer.current) clearTimeout(queryTimer.current);
    const request = ++loadId.current;
    setReposLoading(true);
    setRepoError(null);
    queryTimer.current = setTimeout(() => {
      getGithubRepos(query.trim() || undefined).then(({ repos: next }) => {
        if (request === loadId.current) setRepos(next);
      }).catch((error: unknown) => {
        if (request !== loadId.current) return;
        setRepoError(error instanceof Error ? error.message : "Could not load repositories");
      }).finally(() => {
        if (request === loadId.current) setReposLoading(false);
      });
    }, query ? 250 : 0);
    return () => {
      if (queryTimer.current) clearTimeout(queryTimer.current);
    };
  }, [auth?.cloudMode, auth?.authenticated, pickerOpen, query]);

  useEffect(() => {
    if (pickerOpen) searchRef.current?.focus({ preventScroll: true });
  }, [pickerOpen]);

  useEffect(() => () => {
    if (queryTimer.current) clearTimeout(queryTimer.current);
  }, []);

  function signIn() {
    setAuthLoading(true);
    setAuthError(null);
    // OAuth is a browser navigation, not a JSON API request.
    window.location.href = "/auth/github";
  }

  async function logout() {
    await logoutAuth();
    setAuth((current) => current ? { ...current, authenticated: false, user: undefined } : current);
    setRepo(null);
    try { localStorage.removeItem(ACTIVE_REPO_KEY); } catch { /* storage unavailable */ }
  }

  async function chooseRepo(candidate: GithubRepo) {
    setOpening(candidate.fullName);
    setRepoError(null);
    try {
      const opened = await openGithubRepo(candidate.fullName);
      const next = { path: opened.path, name: opened.name, fullName: opened.fullName };
      setRepo(next);
      try { localStorage.setItem(ACTIVE_REPO_KEY, JSON.stringify(next)); } catch { /* session can continue without persistence */ }
      setPickerOpen(false);
      setQuery("");
    } catch (error) {
      setRepoError(error instanceof Error ? error.message : "Could not open repository");
    } finally {
      setOpening(null);
    }
  }

  if (!auth) return <div className="cloud-loading" role="status" aria-label="Loading Gamagitos" />;
  if (!auth.cloudMode) return <>{children}</>;

  if (!auth.authenticated) {
    return (
      <main className="cloud-gate">
        <section className="cloud-signin" aria-labelledby="cloud-title">
          <LogoMark height={78} />
          <p className="cloud-eyebrow">Gamagitos Cloud</p>
          <h1 id="cloud-title">Welcome back, developer.</h1>
          <p className="cloud-copy">Log in to access your cloud workspace.</p>
          {authError && <p className="cloud-error" role="alert">{authError}</p>}
          <button className="cloud-github-button" type="button" onClick={signIn} disabled={authLoading} aria-label="Sign in to Gamagitos Cloud with GitHub">
            {authLoading ? <span className="cloud-spinner" aria-hidden="true" /> : <IconBrandGithub size={19} aria-hidden="true" />}
            {authLoading ? "Connecting…" : "Sign in with GitHub"}
          </button>
          <p className="cloud-signin-foot">Secure access to your repositories</p>
        </section>
      </main>
    );
  }

  if (!repo || pickerOpen) {
    return (
      <main className="cloud-gate cloud-repos-page">
        <section className="cloud-repos" aria-labelledby="repo-title">
          <header className="cloud-repos-brand"><Logo height={27} /><span>Cloud workspace</span></header>
          <div className="cloud-repos-heading">
            <p className="cloud-eyebrow">YOUR WORKSPACE</p>
            <h1 id="repo-title">Choose a repository</h1>
            <p className="cloud-copy">Open a project to start working with your bots.</p>
          </div>
          <label className="cloud-search">
            <IconSearch size={18} aria-hidden="true" />
            <span className="sr-only">Search repositories</span>
            <input ref={searchRef} type="search" name="repositories" autoComplete="off" placeholder="Search repositories…" value={query} onChange={(event) => setQuery(event.target.value)} aria-controls="cloud-repo-list" />
          </label>
          {repoError && <div className="cloud-error" role="alert">{repoError} <button type="button" onClick={() => { setQuery(""); setPickerOpen(false); requestAnimationFrame(() => setPickerOpen(true)); }}>Try again</button></div>}
          <div className="cloud-repo-list" id="cloud-repo-list" role="list" aria-live="polite" aria-busy={reposLoading}>
            {reposLoading ? Array.from({ length: 4 }, (_, index) => <div className="cloud-repo-skeleton" key={index} aria-hidden="true" />) : repos.length === 0 ? (
              <p className="cloud-empty">No repositories found under your GitHub account.</p>
            ) : repos.map((item) => (
              <article className="cloud-repo-row" key={item.fullName} role="listitem">
                <div className="cloud-repo-icon" aria-hidden="true"><IconBrandGithub size={19} /></div>
                <div className="cloud-repo-copy">
                  <strong title={item.fullName}>{item.fullName}</strong>
                  <span>{item.private ? <><IconLock size={13} aria-hidden="true" /> Private</> : <><IconLockOpen size={13} aria-hidden="true" /> Public</>}<i aria-hidden="true">·</i>{item.defaultBranch}</span>
                </div>
                <button type="button" className="cloud-open-button" onClick={() => chooseRepo(item)} disabled={opening !== null} aria-label={`${item.cloned ? "Sync" : "Open"} ${item.fullName}`}>
                  {opening === item.fullName ? <><span className="cloud-spinner" aria-hidden="true" />{item.cloned ? "Opening…" : "Cloning…"}</> : item.cloned ? "Sync" : "Open"}
                </button>
              </article>
            ))}
          </div>
          <footer className="cloud-repos-footer"><span>Signed in as <strong>@{auth.user?.login}</strong></span><button type="button" onClick={() => void logout().catch((error: unknown) => setRepoError(error instanceof Error ? error.message : "Could not sign out"))}>Sign out</button></footer>
        </section>
      </main>
    );
  }

  return <CloudContext.Provider value={{
    user: auth.user,
    repoPath: repo.path,
    repoName: repo.fullName,
    openRepoPicker: () => setPickerOpen(true),
    logout,
  }}>{children}</CloudContext.Provider>;
}
