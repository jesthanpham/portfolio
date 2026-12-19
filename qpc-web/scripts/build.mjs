import { build } from "esbuild";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (p) => root + p;

const shims = { "node:fs": "fs", "node:path": "path", "node:url": "url", "node:util": "util" };
const plugin = {
  name: "qpc-web-shims",
  setup(b) {
    b.onResolve({ filter: /^node:/ }, (a) => {
      const s = shims[a.path];
      if (!s) return { errors: [{ text: `no shim for ${a.path}` }] };
      return { path: at(`src/shims/${s}.ts`) };
    });
    // graphql-js probes process.getBuiltinModule("node:diagnostics_channel") behind a guard that is
    // always false in a browser (and one dead build-script string). Rewrite the string so the bundle holds no "node:" text at all.
    b.onLoad({ filter: /qpc-0\.2\.3\.mjs$/ }, () => ({
      contents: readFileSync(at("vendor/qpc-0.2.3.mjs"), "utf8").replace('"node:diagnostics_channel"', '"diagnostics_channel"')
        // the release embeds its own package.json, whose build script text contains require(
        .replace(/^(\s*build: `).*(`,?)$/m, "$1$2"),
      loader: "js",
    }));
    b.onResolve({ filter: /^virtual:samples$/ }, () => ({ path: "samples", namespace: "samples" }));
    b.onLoad({ filter: /.*/, namespace: "samples" }, () => {
      const dir = at("vendor/queries/");
      const files = Object.fromEntries(readdirSync(dir).sort().map((f) => [f, readFileSync(dir + f, "utf8")]));
      return { contents: `export default ${JSON.stringify(files)};`, loader: "js" };
    });
  },
};

mkdirSync(at("dist"), { recursive: true });
await build({
  entryPoints: [at("src/index.ts")],
  outfile: at("dist/qpc-web.js"),
  bundle: true,
  platform: "browser",
  format: "esm",
  minify: true,
  target: "es2022",
  legalComments: "none",
  inject: [at("src/shims/process.ts")],
  plugins: [plugin],
  logLevel: "warning",
});

const out = readFileSync(at("dist/qpc-web.js"), "utf8");
if (/["'`]node:[a-z]/.test(out)) throw new Error("bundle still imports a node: module");
if (/require\(/.test(out)) throw new Error("bundle contains require(");

writeFileSync(
  at("dist/qpc-web.d.ts"),
  `export interface QpcResult { lines: { stream: 'out' | 'err'; text: string }[]; code: number }
/** Runs the real CLI. \`files\` is the in-memory disk: path -> contents. Never throws. */
export function runQpc(argv: string[], files: Record<string, string>): QpcResult
/** The four example queries from query-price-check/examples/queries, keyed by bare file name. */
export const SAMPLE_FILES: Record<string, string>
export const QPC_VERSION: string
`,
);
console.log(`dist/qpc-web.js ${out.length} bytes raw, ${gzipSync(out).length} bytes gzipped`);
