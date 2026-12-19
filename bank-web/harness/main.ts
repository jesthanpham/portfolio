import { createBank } from '../src/index'

async function main() {
  const bank = await createBank()
  const req = { from: 'sam', to: 'mia', amountMinor: 500, idempotencyKey: 'harness-1' } as const
  const crash = await bank.pay({ ...req, crash: true })
  const retry = await bank.pay(req)
  const replay = await bank.pay(req)
  const audit = await bank.audit()
  const bad = await bank.sql('UPDATE entries SET amount_minor = 1')
  return { crash, retry: retry.outcome, replay: replay.outcome, balances: await bank.balances(), audit, bad: bad.error }
}
main().then((r) => { document.getElementById('result')!.textContent = JSON.stringify({ ok: true, ...r }, null, 1) },
  (e) => { document.getElementById('result')!.textContent = JSON.stringify({ ok: false, error: String(e) }) })
