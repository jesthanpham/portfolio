// POSIX-only subset of node:path (cwd is always "/").
export function normalize(p: string): string {
  if (p === "") return ".";
  const abs = p.startsWith("/");
  const out: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (out.length && out[out.length - 1] !== "..") out.pop();
      else if (!abs) out.push("..");
    } else out.push(seg);
  }
  let r = out.join("/");
  if (abs) r = "/" + r;
  else if (r === "") r = ".";
  if (p.endsWith("/") && r !== "/" && r !== ".") r += "/";
  return r;
}
export function join(...parts: string[]): string {
  const joined = parts.filter((p) => p !== "").join("/");
  return joined === "" ? "." : normalize(joined);
}
export function basename(p: string, ext?: string): string {
  let end = p.length;
  while (end > 1 && p[end - 1] === "/") end--;
  let b = p.slice(0, end).split("/").pop() ?? "";
  if (ext && b.endsWith(ext) && b !== ext) b = b.slice(0, -ext.length);
  return b;
}
export function extname(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf(".");
  return i <= 0 ? "" : b.slice(i);
}
export const sep = "/";
export default { normalize, join, basename, extname, sep };
