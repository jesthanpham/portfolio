// A small faithful copy of node:util parseArgs, covering what qpc uses:
// string/boolean options, short aliases, multiple, defaults, allowPositionals, strict mode.
interface OptDef { type: "string" | "boolean"; short?: string; multiple?: boolean; default?: unknown }
interface Config { args?: string[]; options?: Record<string, OptDef>; allowPositionals?: boolean }

class ParseError extends TypeError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
const INVALID = "ERR_PARSE_ARGS_INVALID_OPTION_VALUE";
const UNKNOWN = "ERR_PARSE_ARGS_UNKNOWN_OPTION";

export function parseArgs(config: Config) {
  const args = config.args ?? [];
  const options = config.options ?? {};
  const allowPositionals = !!config.allowPositionals;
  const has = (k: string) => Object.prototype.hasOwnProperty.call(options, k);
  const longOf = (short: string) => Object.keys(options).find((k) => options[k].short === short);

  const values: Record<string, unknown> = {};
  const positionals: string[] = [];

  const unknown = (shown: string) =>
    new ParseError(
      UNKNOWN,
      `Unknown option '${shown}'` +
        (allowPositionals ? `. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- "${shown}"` : ""),
    );
  const store = (name: string, value: unknown) => {
    if (options[name].multiple) ((values[name] ??= []) as unknown[]).push(value);
    else values[name] = value;
  };
  // Handles one option occurrence. `value` is undefined when none was given inline;
  // `next` is the following argument (only used when the option takes a value and none is inline).
  // Returns true if `next` was consumed.
  const handle = (name: string | undefined, shown: string, shortForm: string | undefined, value: string | undefined, inline: boolean, next: string | undefined): boolean => {
    if (name === undefined) throw unknown(shown);
    const def = options[name];
    if (def.type === "boolean") {
      if (value !== undefined) throw new ParseError(INVALID, `Option '${def.short ? `-${def.short}, ` : ""}--${name}' does not take an argument`);
      store(name, true);
      return false;
    }
    let consumed = false;
    if (value === undefined && next !== undefined) {
      value = next;
      consumed = true;
    }
    if (value === undefined) {
      throw new ParseError(INVALID, `Option '${def.short ? `-${def.short}, ` : ""}--${name} <value>' argument missing`);
    }
    if (!inline && value.length > 1 && value[0] === "-") {
      const used = shortForm ?? `--${name}`;
      const how = shortForm && def.short ? `'--${name}=-XYZ' or '-${def.short}-XYZ'` : `'--${name}=-XYZ'`;
      throw new ParseError(INVALID, `Option '${used}' argument is ambiguous.\nDid you forget to specify the option argument for '${used}'?\nTo specify an option argument starting with a dash use ${how}.`);
    }
    store(name, value);
    return consumed;
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      if (!allowPositionals && i + 1 < args.length) throw new ParseError("ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL", `Unexpected argument '${args[i + 1]}'. This command does not take positional arguments`);
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (arg.length > 2 && arg[0] === "-" && arg[1] !== "-") {
      // short group: -abc, -qvalue
      for (let j = 1; j < arg.length; j++) {
        const letter = arg[j];
        const name = longOf(letter);
        const shown = `-${letter}`;
        if (name !== undefined && options[name].type === "string") {
          const rest = arg.slice(j + 1);
          if (rest !== "") handle(name, shown, `-${letter}`, rest, true, undefined);
          else if (handle(name, shown, `-${letter}`, undefined, false, args[i + 1])) i++;
          break;
        }
        handle(name, shown, `-${letter}`, undefined, false, undefined);
      }
      continue;
    }
    if (arg.length === 2 && arg[0] === "-" && arg[1] !== "-") {
      const name = longOf(arg[1]);
      if (handle(name, arg, arg, undefined, false, args[i + 1])) i++;
      continue;
    }
    if (arg.startsWith("--") && arg.length > 2) {
      const eq = arg.indexOf("=");
      const longName = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      const inlineValue = eq === -1 ? undefined : arg.slice(eq + 1);
      const name = has(longName) ? longName : undefined;
      const shown = longName === "" ? arg : `--${longName}`;
      if (inlineValue !== undefined) handle(name, shown, undefined, inlineValue, true, undefined);
      else if (handle(name, shown, undefined, undefined, false, name !== undefined && options[name].type === "string" ? args[i + 1] : undefined)) i++;
      continue;
    }
    // positional
    if (!allowPositionals) throw new ParseError("ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL", `Unexpected argument '${arg}'. This command does not take positional arguments`);
    positionals.push(arg);
  }
  for (const [k, def] of Object.entries(options)) {
    if (def.default !== undefined && values[k] === undefined) values[k] = def.default;
  }
  return { values, positionals };
}
