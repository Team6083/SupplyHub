/** A directory on a ref of a GitHub repository, as an external source's URL names it. */
export interface GithubSource {
  owner: string;
  repo: string;
  /** Everything after blob/ or tree/; it may contain slashes. */
  ref: string;
}

/** The addresses of one file of a GitHub source. */
export interface GithubFile {
  /** The file's content, for reading without sign-in. */
  rawUrl: string;
  /** GitHub's editor for the file. */
  editUrl: string;
}

const URL_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(?:blob|tree)\/([^?#]+?)\/?$/;

/** Segments that are empty, "." or "..", or hold control characters, would lead somewhere else. */
const badSegment = (s: string) => s === '' || s === '.' || s === '..' || /\p{Cc}/u.test(s);

const encode = (segments: string[]) => segments.map(encodeURIComponent).join('/');

/**
 * Reads `https://github.com/{owner}/{repo}/blob/{ref}` (or `/tree/`), with or without a trailing slash. Everything
 * after blob/ or tree/ is taken as the ref: a subfolder cannot be told apart from a ref with slashes. Undefined for
 * any other URL.
 */
export function githubSource(url: string | null | undefined): GithubSource | undefined {
  const match = URL_RE.exec(url ?? '');
  if (!match) return undefined;
  const [, owner = '', repo = '', rawRef = ''] = match;
  let ref: string[];
  try {
    ref = rawRef.split('/').map(decodeURIComponent);
  } catch {
    return undefined;
  }
  if ([owner, repo, ...ref].some(badSegment)) return undefined;
  return { owner, repo, ref: ref.join('/') };
}

/** The addresses of the file at `path` in the source; undefined for a path that is not a plain relative one. */
export function githubFile(source: GithubSource, path: string): GithubFile | undefined {
  const segments = path.split('/');
  if (segments.some(badSegment)) return undefined;
  const { owner, repo } = source;
  const rest = `${encode(source.ref.split('/'))}/${encode(segments)}`;
  return {
    rawUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`,
    editUrl: `https://github.com/${owner}/${repo}/edit/${rest}`,
  };
}
