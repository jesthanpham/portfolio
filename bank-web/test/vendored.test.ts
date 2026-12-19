import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

// The payments-ledger checkout: LEDGER_REPO on GitHub Actions, or a folder next to this repository.
const repo = process.env.LEDGER_REPO ?? '../../payments-ledger'
const orig = `${repo}/src/main/resources/db/migration/`
// Skipped only on a computer without that checkout. With LEDGER_REPO set, a missing file fails the test.
const skip = !process.env.LEDGER_REPO && !existsSync(orig)
describe('vendored migrations', () => {
  for (const f of ['V1__ledger.sql', 'V2__reconciliation.sql']) {
    it.skipIf(skip)(`${f} is byte-identical to the ledger's`, () => {
      expect(readFileSync(`vendor/migrations/${f}`).equals(readFileSync(orig + f))).toBe(true)
    })
  }
})
