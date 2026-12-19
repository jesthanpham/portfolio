// qpc-web: the real qpc CLI (vendored release build) running on an in-memory file system.
// @ts-expect-error the vendored release has no type declarations
import { runCli } from "../vendor/qpc-0.2.3.mjs";
import { store, key } from "./shims/fs";
import samples from "virtual:samples";
import pkg from "../vendor/qpc-package.json";

export interface QpcResult { lines: { stream: "out" | "err"; text: string }[]; code: number }

export const SAMPLE_FILES: Record<string, string> = samples;
export const QPC_VERSION: string = pkg.version;

const NO_SCHEMA = "--schema is not available in the browser version. Install qpc to use it: https://github.com/jesthanpham/query-price-check";

export function runQpc(argv: string[], files: Record<string, string>): QpcResult {
  const lines: QpcResult["lines"] = [];
  try {
    if (argv.some((a) => a === "--schema" || a.startsWith("--schema="))) {
      return { lines: [{ stream: "err", text: NO_SCHEMA }], code: 2 };
    }
    store.clear();
    for (const [name, text] of Object.entries(files)) store.set(key(name), String(text));
    const code = runCli([...argv], {
      out: (text: string) => lines.push({ stream: "out", text }),
      err: (text: string) => lines.push({ stream: "err", text }),
      readStdin: () => {
        throw new Error("reading standard input (-) is not available in the browser");
      },
    });
    return { lines, code: typeof code === "number" ? code : 1 };
  } catch (e) {
    lines.push({ stream: "err", text: e instanceof Error ? e.message : String(e) });
    return { lines, code: 1 };
  } finally {
    store.clear();
  }
}
