/*
 * NOTE: Every time and size limit of reaching a host, in one place. Each says what it
 * protects against, so a change to one is a decision and not a search.
 */

/** NOTE: How long a helper has to say hello: a slow login is not a dead one, but a silent one is. */
export const HELLO_TIMEOUT_MS = 20_000;

/** How long a helper gets to stop its processes and exit after its input is closed. */
export const GOODBYE_MS = 3000;

/** How long `ssh` waits to reach the machine before the host is given up on. */
export const CONNECT_TIMEOUT_S = 15;

/** How often `ssh` checks that the machine still answers; a link that stops answering is dropped. */
export const SERVER_ALIVE_INTERVAL_S = 15;

/** NOTE: How many unanswered checks end the connection, so a dead link is noticed within about 45 s. */
export const SERVER_ALIVE_COUNT_MAX = 3;

/** NOTE: How long the login shell has to answer. A profile that waits for input must not hold the connection. */
export const LOGIN_ENVIRONMENT_TIMEOUT_MS = 8000;

/** How long the login shell's output is read after it has exited, for what a closing pipe still holds. */
export const PIPE_GRACE_MS = 500;

/** How long a login that only asks a question or renames a file may take: PowerShell alone takes seconds to start on a busy Windows machine. */
export const PROBE_TIMEOUT_MS = 60_000;

/** How long sending the helper (about 120 MB) may take before the upload is given up on. */
export const UPLOAD_TIMEOUT_MS = 10 * 60_000;
