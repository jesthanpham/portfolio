# qpc-web
The real `qpc` CLI (v0.2.3, vendored from the released single-file build) bundled to run in a browser
against an in-memory file system. Node's fs, path, url, util and process are replaced by small shims.

    npm install
    npm run build   # writes dist/qpc-web.js and dist/qpc-web.d.ts, fails if node: or require( remain
    npm test        # builds, then compares the bundle with the real CLI run by Node

`runQpc(argv, files)` never throws. `--schema` is refused (the schema is 6.9 MB). See vendor/NOTE.md.
