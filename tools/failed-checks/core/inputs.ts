const REPO_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/(?:\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,98}|[A-Za-z0-9][A-Za-z0-9._-]{0,99})$/;
const SHA_PATTERN = /^[0-9a-fA-F]{7,40}$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;

export const isValidRepoName = (repo: string): boolean =>
  REPO_PATTERN.test(repo) && !repo.includes("..");

export const isValidCommitSha = (sha: string): boolean => SHA_PATTERN.test(sha);

export function parsePositiveIntFlag(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!POSITIVE_INT_PATTERN.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}
