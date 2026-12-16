/**
 * What a console was built from, as `scripts/build-stamp.mjs` writes it at each build, and how it is said: to a
 * person (the tray's menu, the About panel, the page), and as one version string (the MCP server's, the agent
 * guide's, the first line the app prints). Shared by the main process and the page, so both say it alike.
 */
export interface BuildStamp {
  /** The package's version. */
  version: string;
  /** The commit built, whole; null where it was not built from a git checkout. */
  commit: string | null;
  /** Whether the checkout held changes not committed: then the commit alone does not say what was built. */
  dirty: boolean;
  /** When it was built, as an ISO time; null where not known. */
  builtAt: string | null;
}

/** As many characters of a commit as are shown: git's and GitHub's short form. */
const SHORT = 7;

/** A stamp from what was read (the file, or a page's define), where anything missing or broken is said as not known. */
export function stampOf(read: unknown, version: string): BuildStamp {
  const stamp = (typeof read === 'object' && read !== null ? read : {}) as Partial<Record<keyof BuildStamp, unknown>>;
  return {
    version: typeof stamp.version === 'string' && stamp.version !== '' ? stamp.version : version,
    commit: typeof stamp.commit === 'string' && /^[0-9a-f]{7,64}$/.test(stamp.commit) ? stamp.commit : null,
    dirty: stamp.dirty === true,
    builtAt: typeof stamp.builtAt === 'string' ? stamp.builtAt : null,
  };
}

/** The commit's short form, with `.dirty` where the checkout held changes: `a8cc5ae`, `a8cc5ae.dirty`; null without one. */
export function commitOf(stamp: BuildStamp): string | null {
  return stamp.commit === null ? null : `${stamp.commit.slice(0, SHORT)}${stamp.dirty ? '.dirty' : ''}`;
}

/** One version string, the commit as semver's build metadata: `0.1.0-beta.12+a8cc5ae`, `0.1.0-beta.12+a8cc5ae.dirty`. */
export function buildVersion(stamp: BuildStamp): string {
  const commit = commitOf(stamp);
  return commit === null ? stamp.version : `${stamp.version}+${commit}`;
}

/** For a person: `0.1.0-beta.12 · a8cc5ae`, `0.1.0-beta.12 · a8cc5ae with uncommitted changes`. */
export function buildLabel(stamp: BuildStamp): string {
  if (stamp.commit === null) {
    return `${stamp.version} · commit unknown`;
  }
  return `${stamp.version} · ${stamp.commit.slice(0, SHORT)}${stamp.dirty ? ' with uncommitted changes' : ''}`;
}
