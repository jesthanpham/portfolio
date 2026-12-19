// In-memory stand-in for node:fs. runQpc fills `store` before each call and clears it after.
import { normalize } from "./path";

export const store = new Map<string, string>();

/** Files are keyed without a leading "/" or "./", so "/a.graphql", "./a.graphql" and "a.graphql" are one file. */
export function key(p: string): string {
  const n = normalize(String(p));
  const k = n.replace(/^\/+/, "").replace(/\/+$/, "");
  return k === "." ? "" : k;
}

class FsError extends Error {
  code: string;
  errno: number;
  syscall: string;
  path?: string;
  constructor(code: string, text: string, syscall: string, path?: string) {
    super(`${code}: ${text}, ${syscall}${path !== undefined ? ` '${path}'` : ""}`);
    this.code = code;
    this.errno = code === "ENOENT" ? -2 : code === "EISDIR" ? -21 : -1;
    this.syscall = syscall;
    this.path = path;
  }
}

function isDir(k: string): boolean {
  if (k === "") return true;
  const prefix = k + "/";
  for (const f of store.keys()) if (f.startsWith(prefix)) return true;
  return false;
}

export function readFileSync(path: unknown, options?: unknown): string {
  if (typeof path === "number") {
    throw new FsError("ENOSYS", path === 0 ? "reading standard input (-) is not available in the browser" : "file descriptors are not available in the browser", "read");
  }
  const enc = typeof options === "string" ? options : (options as { encoding?: string } | undefined)?.encoding;
  if (enc !== "utf8" && enc !== "utf-8") throw new FsError("EINVAL", "only utf8 is supported in the browser", "read");
  const p = String(path);
  const k = key(p);
  const text = store.get(k);
  if (text !== undefined) return text;
  if (isDir(k)) throw new FsError("EISDIR", "illegal operation on a directory", "read");
  throw new FsError("ENOENT", "no such file or directory", "open", p);
}

export function existsSync(path: unknown): boolean {
  const k = key(String(path));
  return store.has(k) || isDir(k);
}

export function statSync(path: unknown) {
  const p = String(path);
  const k = key(p);
  const file = store.has(k);
  if (!file && !isDir(k)) throw new FsError("ENOENT", "no such file or directory", "stat", p);
  return { isFile: () => file, isDirectory: () => !file };
}

export function realpathSync(path: unknown): string {
  return String(path);
}

// ---- glob -------------------------------------------------------------------------------

function braces(p: string): string[] {
  const m = /\{([^{}]*)\}/.exec(p);
  if (!m) return [p];
  return m[1].split(",").flatMap((alt) => braces(p.slice(0, m.index) + alt + p.slice(m.index + m[0].length)));
}

function segmentRegex(seg: string): RegExp {
  let re = "";
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "[") {
      const end = seg.indexOf("]", i + 2);
      if (end === -1) re += "\\[";
      else {
        let body = seg.slice(i + 1, end);
        if (body[0] === "!") body = "^" + body.slice(1);
        re += `[${body.replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else re += c.replace(/[.+^${}()|\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

function matchSegments(pat: string[], path: string[]): boolean {
  if (pat.length === 0) return path.length === 0;
  const [head, ...rest] = pat;
  if (head === "**") {
    for (let i = 0; i <= path.length; i++) {
      if (i > 0 && path[i - 1].startsWith(".")) break; // ** does not enter dot-folders
      if (matchSegments(rest, path.slice(i))) return true;
    }
    return false;
  }
  if (path.length === 0) return false;
  if (path[0].startsWith(".") && !head.startsWith(".")) return false;
  return segmentRegex(head).test(path[0]) && matchSegments(rest, path.slice(1));
}

export function globSync(pattern: string | string[], options?: { cwd?: string; exclude?: (entry: string) => boolean }): string[] {
  const patterns = (Array.isArray(pattern) ? pattern : [pattern]).flatMap(braces);
  const base = key(options?.cwd ?? ".");
  const prefix = base === "" ? "" : base + "/";
  const exclude = options?.exclude;

  // every file and every folder implied by the file names, relative to cwd
  const entries = new Set<string>();
  for (const f of store.keys()) {
    if (!f.startsWith(prefix)) continue;
    const parts = f.slice(prefix.length).split("/");
    for (let i = 1; i <= parts.length; i++) entries.add(parts.slice(0, i).join("/"));
  }
  const out: string[] = [];
  for (const e of [...entries].sort()) {
    const parts = e.split("/");
    if (exclude && parts.some((_, i) => exclude(parts.slice(0, i + 1).join("/")))) continue;
    for (const p of patterns) {
      const segs = key(p) === "" ? [] : key(p).split("/");
      if (matchSegments(segs, parts)) {
        out.push(e);
        break;
      }
    }
  }
  return out;
}
