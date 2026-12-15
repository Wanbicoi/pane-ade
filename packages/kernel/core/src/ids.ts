// NOTE: `getRandomValues` exists in every browser context; `randomUUID` does not (a
// page served over plain http from a non-loopback address is not a secure context).
export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `${prefix}_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
