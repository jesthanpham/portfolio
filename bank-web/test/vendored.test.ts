import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

const orig = '/Users/jp/Dev/payments-ledger/src/main/resources/db/migration/'
describe('vendored migrations', () => {
  for (const f of ['V1__ledger.sql', 'V2__reconciliation.sql']) {
    it.skipIf(!existsSync(orig + f))(`${f} is byte-identical to the ledger's`, () => {
      expect(readFileSync(`vendor/migrations/${f}`).equals(readFileSync(orig + f))).toBe(true)
    })
  }
})
