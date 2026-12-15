import { agentKindSchema, type OscReport, reportStateSchema } from "../shared/contract/report.ts";

const ESC = 0x1b;
const OSC_INTRO = 0x5d;
const BEL = 0x07;
const ST_CHAR = 0x5c;
const RIS_CHAR = 0x63;

const MAX_SEQUENCE_BYTES = 4096;
const SCAN_CAP = 8192;

export const OSC_7501_REPLY =
  "\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x1b\\";

interface OscFilterEvents {
  reports: OscReport[];
  query: boolean;
  prompt: boolean;
  fullReset: boolean;
}

interface OscFilterResult {
  clean: string;
  events: OscFilterEvents;
}

const KEY_RE = /^[a-z]{1,16}$/;
const VALUE_RE = /^[A-Za-z0-9_.,+/=-]*$/;
const ID_SEGMENT_RE = /^[A-Za-z0-9_.+-]{1,32}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control chars are exactly what the spec forbids
const CONTROL_RE = /[\u0000-\u001f\u007f\u0080-\u009f]/;

// @unit terminal.valid-id Validate a record id
function validId(id: string): boolean {
  if (id.length === 0 || id.length > 128) return false;
  const segments = id.split("/");
  if (segments.length > 8) return false;
  return segments.every((segment) => ID_SEGMENT_RE.test(segment));
}

// @unit terminal.decode-b64 Decode a base64 text value
function decodeB64Value(encoded: string): string | null {
  if (!B64_RE.test(encoded)) return null;
  let bytes: Uint8Array;
  try {
    bytes = Buffer.from(encoded, "base64");
  } catch {
    return null;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  if (CONTROL_RE.test(text)) return null;
  return text;
}

// @unit terminal.parse-osc-payload Parse an OSC 7501 report payload
function parseOsc7501Payload(payload: string): OscReport | null {
  const pairs = new Map<string, string>();
  for (const item of payload.split(":")) {
    const eq = item.indexOf("=");
    if (eq <= 0) continue;
    const key = item.slice(0, eq).trim();
    const value = item.slice(eq + 1).trim();
    if (!KEY_RE.test(key) || !VALUE_RE.test(value)) continue;
    pairs.set(key, value);
  }

  const state = pairs.get("state");
  if (state === undefined) return null;
  const parsedState = reportStateSchema.safeParse(state);
  if (!parsedState.success) return null;
  const report: OscReport = { state: parsedState.data };

  const id = pairs.get("id");
  if (id !== undefined) {
    if (!validId(id)) {
      // @call terminal.valid-id Validate record id
      return null;
    }
    report.id = id;
  }

  const kind = pairs.get("kind");
  if (kind !== undefined && state === "blocked") {
    const parsedKind = agentKindSchema.safeParse(kind);
    if (parsedKind.success) report.kind = parsedKind.data;
  }

  const progress = pairs.get("progress");
  if (progress !== undefined && (state === "working" || state === "blocked")) {
    if (/^\d{1,3}$/.test(progress)) {
      const value = Number(progress);
      if (value <= 100) report.progress = value;
    }
  }

  const app = pairs.get("app");
  if (app !== undefined && app.length <= 32 && /^[A-Za-z0-9_.+-]+$/.test(app)) {
    report.app = app;
  }

  const title = pairs.get("title");
  if (title !== undefined) {
    if (title.length > 256) return null;
    // @call terminal.decode-b64 Decode title
    const decoded = decodeB64Value(title);
    if (decoded === null || Buffer.byteLength(decoded) > 192) return null;
    report.title = decoded;
  }

  const msg = pairs.get("msg");
  if (msg !== undefined) {
    if (msg.length > 2732) return null;
    // @call terminal.decode-b64 Decode message
    const decoded = decodeB64Value(msg);
    if (decoded === null || Buffer.byteLength(decoded) > 2048) return null;
    report.msg = decoded;
  }

  return report;
}

function startsWithPrefix(body: string, prefix: string): boolean {
  return body.length >= prefix.length && body.startsWith(prefix);
}

export class Osc7501Filter {
  private pending = "";

  // @unit terminal.osc-filter-push Strip OSC 7501 sequences from a chunk
  push(chunk: string): OscFilterResult {
    const data = this.pending + chunk;
    this.pending = "";

    const events: OscFilterEvents = { reports: [], query: false, prompt: false, fullReset: false };
    const parts: string[] = [];
    let cut = 0;
    let i = 0;
    let holding = false;

    while (i < data.length) {
      const esc = data.indexOf("\x1b", i);
      if (esc < 0) break;
      const next = esc + 1 < data.length ? data.charCodeAt(esc + 1) : -1;

      if (next === RIS_CHAR) {
        events.fullReset = true;
        i = esc + 2;
        continue;
      }

      if (next === -1) {
        parts.push(data.slice(cut, esc));
        this.pending = data.slice(esc);
        holding = true;
        break;
      }

      if (next !== OSC_INTRO) {
        i = esc + 1;
        continue;
      }

      let j = esc + 2;
      let termStart = -1;
      let stLen = 0;
      while (j < data.length) {
        const b = data.charCodeAt(j);
        if (b === BEL) {
          termStart = j;
          stLen = 1;
          break;
        }
        if (b === ESC) {
          if (j + 1 >= data.length) break;
          if (data.charCodeAt(j + 1) === ST_CHAR) {
            termStart = j;
            stLen = 2;
            break;
          }
          termStart = j;
          stLen = 0;
          break;
        }
        j++;
      }

      if (termStart < 0) {
        if (data.length - esc > SCAN_CAP) {
          i = esc + 2;
          continue;
        }
        parts.push(data.slice(cut, esc));
        this.pending = data.slice(esc);
        holding = true;
        break;
      }

      const seqEnd = termStart + stLen;
      const body = data.slice(esc + 2, termStart);

      if (startsWithPrefix(body, "7501;")) {
        parts.push(data.slice(cut, esc));
        cut = seqEnd;
        if (seqEnd - esc <= MAX_SEQUENCE_BYTES) {
          const payload = body.slice(5);
          if (payload === "?") {
            events.query = true;
          } else {
            // @call terminal.parse-osc-payload Parse report
            const report = parseOsc7501Payload(payload);
            if (report) events.reports.push(report);
          }
        }
      } else if (startsWithPrefix(body, "133;")) {
        if (body.charCodeAt(4) === 0x41) events.prompt = true;
        i = seqEnd;
      } else {
        i = seqEnd;
      }
      i = Math.max(i, seqEnd);
    }

    if (!holding) parts.push(data.slice(cut));

    return { clean: parts.join(""), events };
  }
}
