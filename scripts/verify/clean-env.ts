/*
 * NOTE: Git exports repository-pointing variables to its hooks (GIT_INDEX_FILE, GIT_DIR,
 * and friends). Tests that run `git` in a scratch repository inherit them and end
 * up acting on, or failing against, the repository being committed. The gate runs
 * its steps without them, so it behaves the same in a hook as in a terminal.
 */
const HOOK_VARIABLES = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_PREFIX",
  "GIT_QUARANTINE_PATH",
  "GIT_WORK_TREE",
];

export function envWithoutGitHook(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const name of HOOK_VARIABLES) delete env[name];
  return env;
}
