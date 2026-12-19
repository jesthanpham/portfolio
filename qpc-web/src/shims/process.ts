// Stand-in for Node's `process`. Only what the bundled CLI touches at import time.
export const process = { argv: [] as string[], env: {} as Record<string, string>, exitCode: undefined as number | undefined };
