import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// A checkout of the qpc repo to compare with: next to this repo, or wherever QPC_REPO says.
const QPC_REPO = process.env.QPC_REPO ?? fileURLToPath(new URL("../../../query-price-check", import.meta.url));
const REAL_CLI = join(QPC_REPO, "bin/qpc.mjs");
const EXAMPLES = join(QPC_REPO, "examples/queries");
const bundle = await import(pathToFileURL(join(root, "dist/qpc-web.js")).href);
const { runQpc, SAMPLE_FILES, QPC_VERSION } = bundle as {
  runQpc: (a: string[], f: Record<string, string>) => { lines: { stream: "out" | "err"; text: string }[]; code: number };
  SAMPLE_FILES: Record<string, string>;
  QPC_VERSION: string;
};

const files = readdirSync(EXAMPLES).filter((f) => f.endsWith(".graphql")).sort();
const bad = mkdtempSync(join(tmpdir(), "qpc-web-"));
const BAD_FILE = "bad.graphql";
const BAD_TEXT = "query { products(first: 5 { nodes { title } } }\n";
writeFileSync(join(bad, BAD_FILE), BAD_TEXT);

function real(argv: string[], cwd = EXAMPLES) {
  const r = spawnSync("node", [REAL_CLI, ...argv], { cwd, encoding: "utf8" });
  return { stdout: r.stdout, stderr: r.stderr, code: r.status };
}
function web(argv: string[], fileMap: Record<string, string> = SAMPLE_FILES) {
  const r = runQpc(argv, fileMap);
  const join = (s: "out" | "err") => r.lines.filter((l) => l.stream === s).map((l) => l.text + "\n").join("");
  return { stdout: join("out"), stderr: join("err"), code: r.code };
}

const cases: [string, string[], string?][] = [
  ...files.map((f): [string, string[]] => [`estimate ${f}`, ["estimate", f]]),
  ["estimate all four", ["estimate", ...files]],
  ["estimate .", ["estimate", "."]],
  ["check --max 300 all four", ["check", "--max", "300", ...files]],
  ["check --max 50 products-with-variants", ["check", "--max", "50", "products-with-variants.graphql"]],
  ["estimate --json too-expensive", ["estimate", "--json", "too-expensive.graphql"]],
  ["check --json all", ["check", "--json", ...files]],
  ["estimate glob", ["estimate", "*.graphql"]],
  ["estimate --query", ["estimate", "--query", "{ products(first: 50) { nodes { title variants(first: 10) { nodes { price } } } } }"]],
  ["estimate -q short", ["estimate", "-q", "{ shop { name } }"]],
  ["--help", ["--help"]],
  ["no arguments", []],
  ["--version", ["--version"]],
  ["unknown subcommand", ["frobnicate"]],
  ["missing file", ["estimate", "nope.graphql"]],
  ["unknown flag", ["estimate", "--bogus", "shop-info.graphql"]],
  ["--max without value", ["check", "--max"]],
  ["--max not a number", ["check", "--max", "abc", "shop-info.graphql"]],
  ["--json with value", ["estimate", "--json=1", "shop-info.graphql"]],
  ["non-query file", ["estimate", "nope.txt"]],
  ["stdin dash is unavailable", ["estimate", "-"]],
];

describe("browser bundle matches the real CLI", () => {
  for (const [name, argv] of cases) {
    it(name, () => {
      const expected = real(argv);
      const actual = web(argv);
      if (name === "stdin dash is unavailable") {
        // The one deliberate difference: there is no stdin in a browser.
        expect(actual.code).toBe(2);
        expect(actual.stderr).toContain("Could not read standard input");
        return;
      }
      expect(actual).toEqual(expected);
    });
  }

  it("a GraphQL syntax error", () => {
    const argv = ["estimate", BAD_FILE];
    expect(web(argv, { [BAD_FILE]: BAD_TEXT })).toEqual(real(argv, bad));
    expect(web(argv, { [BAD_FILE]: BAD_TEXT }).code).toBe(2);
  });

  it("subfolders: estimate . and a glob match the real CLI", () => {
    const dir = mkdtempSync(join(tmpdir(), "qpc-web-tree-"));
    const tree: Record<string, string> = {
      "a.graphql": SAMPLE_FILES["shop-info.graphql"],
      "sub/b.graphql": SAMPLE_FILES["products-with-variants.graphql"],
      "sub/deep/c.gql": SAMPLE_FILES["orders-with-line-items.graphql"],
      "app/d.js": "export const q = `#graphql\n  query { shop { name } }\n`;\n",
      "node_modules/x/e.graphql": SAMPLE_FILES["shop-info.graphql"],
      ".hidden/f.graphql": SAMPLE_FILES["shop-info.graphql"],
      "notes.txt": "hello",
    };
    const { mkdirSync } = require("node:fs") as typeof import("node:fs");
    for (const [p, t] of Object.entries(tree)) {
      mkdirSync(join(dir, p, ".."), { recursive: true });
      writeFileSync(join(dir, p), t);
    }
    for (const argv of [["estimate", "."], ["estimate", "sub"], ["check", "**/*.graphql"], ["estimate", "sub/*.graphql"], ["estimate", "app"], ["estimate", "notes.txt"], ["estimate", "empty-*.graphql"]]) {
      expect(web(argv, tree), argv.join(" ")).toEqual(real(argv, dir));
    }
  });
});

describe("runQpc contract", () => {
  it("--schema returns the fixed message and code 2", () => {
    for (const argv of [["estimate", "--schema", "s.json", "shop-info.graphql"], ["estimate", "--schema=s.json", "shop-info.graphql"]]) {
      expect(runQpc(argv, SAMPLE_FILES)).toEqual({
        lines: [{ stream: "err", text: "--schema is not available in the browser version. Install qpc to use it: https://github.com/jesthanpham/query-price-check" }],
        code: 2,
      });
    }
  });

  it("does not leak files between calls", () => {
    const a = runQpc(["estimate", "one.graphql"], { "one.graphql": "{ shop { name } }" });
    expect(a.code).toBe(0);
    const b = runQpc(["estimate", "one.graphql"], { "two.graphql": "{ shop { name } }" });
    expect(b.code).toBe(2);
    expect(b.lines.map((l) => l.text).join("\n")).toContain("file not found");
    const c = runQpc(["estimate", "."], { "two.graphql": "{ shop { name } }" });
    expect(c.code).toBe(0);
    expect(c.lines.map((l) => l.text).join("\n")).not.toContain("one.graphql");
    // and the same call twice gives the same answer
    expect(runQpc(["estimate", "."], SAMPLE_FILES)).toEqual(runQpc(["estimate", "."], SAMPLE_FILES));
  });

  it("never throws, even on odd input", () => {
    const weird: unknown[] = [[null], [undefined], [{}], ["estimate", "\0"]];
    for (const argv of weird) expect(() => runQpc(argv as string[], SAMPLE_FILES)).not.toThrow();
    expect(() => runQpc(["estimate", "x"], null as never)).not.toThrow();
    const r = runQpc(["estimate", "x"], null as never);
    expect(r.code).toBe(1);
    expect(r.lines[0].stream).toBe("err");
  });

  it("keeps lines in print order (check: failure, then summary)", () => {
    const r = runQpc(["check", "too-expensive.graphql"], SAMPLE_FILES);
    expect(r.code).toBe(1);
    expect(r.lines.every((l) => l.stream === "err")).toBe(true);
    expect(r.lines[0].text).toMatch(/^FAIL/);
    expect(r.lines.at(-1)!.text).toMatch(/quer(y|ies) checked/);
  });

  it("exports the four sample files and the vendored version", () => {
    expect(Object.keys(SAMPLE_FILES).sort()).toEqual(files);
    for (const f of files) expect(SAMPLE_FILES[f]).toBe(readFileSync(join(EXAMPLES, f), "utf8"));
    expect(QPC_VERSION).toBe(JSON.parse(readFileSync(join(root, "vendor/qpc-package.json"), "utf8")).version);
    expect(QPC_VERSION).toBe("0.2.3");
  });
});

describe("bundle hygiene", () => {
  const text = readFileSync(join(root, "dist/qpc-web.js"), "utf8");
  it("has no node: imports and no require(", () => {
    expect(text).not.toMatch(/["'`]node:[a-z]/);
    expect(text).not.toContain("require(");
  });
  it("has a d.ts with the contract", () => {
    const d = readFileSync(join(root, "dist/qpc-web.d.ts"), "utf8");
    for (const s of ["runQpc", "SAMPLE_FILES", "QPC_VERSION", "QpcResult"]) expect(d).toContain(s);
  });
  it("loads and runs in a context with no process, require, Buffer or module", async () => {
    const vm = await import("node:vm");
    // Evaluate the ES module as a function body by turning `export{...}` into a returned object.
    const m = /export\s*\{([^}]*)\}\s*;?\s*$/.exec(text);
    expect(m).not.toBeNull();
    const pairs = m![1].split(",").map((p) => p.trim().split(/\s+as\s+/));
    const ret = "return {" + pairs.map(([a, b]) => `${b ?? a}: ${a}`).join(",") + "};";
    const body = text.slice(0, m!.index).replace(/import\.meta/g, '({url:"file:///qpc-web.js"})') + ret;
    const ctx = vm.createContext({});
    const exported = vm.runInContext(`(function(){${body}})()`, ctx) as typeof bundle;
    expect(vm.runInContext("typeof process + typeof require + typeof Buffer + typeof module", ctx)).toBe("undefinedundefinedundefinedundefined");
    const r = exported.runQpc(["estimate", "shop-info.graphql"], exported.SAMPLE_FILES);
    expect(r.code).toBe(0);
    expect(r.lines.length).toBeGreaterThan(0);
  });
});
