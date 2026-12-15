export function encodeJson(value: unknown, label: string): string {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) {
    throw new TypeError(`${label} must be JSON-serializable; got undefined`);
  }
  return encoded;
}
