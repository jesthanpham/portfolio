import { describe, expect, it } from "vitest";
import { parseArgs as nodeParseArgs } from "node:util";
import { parseArgs as shimParseArgs } from "../src/shims/util";

const options = {
  json: { type: "boolean", default: false },
  max: { type: "string" },
  schema: { type: "string" },
  query: { type: "string", short: "q", multiple: true },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false },
} as const;

function run(fn: typeof nodeParseArgs, args: string[]) {
  try {
    const r = fn({ args, options, allowPositionals: true });
    return { values: { ...r.values }, positionals: r.positionals };
  } catch (e) {
    return { error: (e as Error).message, code: (e as { code?: string }).code };
  }
}

describe("shim parseArgs equals node:util parseArgs", () => {
  const pool = ["estimate", "check", "-", "--", "--json", "--json=1", "--max", "--max=5", "--max=", "-5", "--query", "-q", "-qx", "-q=x", "--query=a=b", "-h", "-v", "-hv", "-vh", "-j", "-jq", "--foo", "--foo=1", "--schema", "--schema=s", "--ma", "--JSON", "x.graphql", "-x", "--=x", "-=", "---", "--no-json", "a b", ""];
  it("matches on every pair and triple from a pool of tricky arguments", () => {
    let n = 0;
    const check = (args: string[]) => {
      expect(run(shimParseArgs as never, args), JSON.stringify(args)).toEqual(run(nodeParseArgs, args));
      n++;
    };
    check([]);
    for (const a of pool) {
      check([a]);
      for (const b of pool) {
        check([a, b]);
        for (const c of pool) check([a, b, c]);
      }
    }
    expect(n).toBeGreaterThan(40000);
  });
});
