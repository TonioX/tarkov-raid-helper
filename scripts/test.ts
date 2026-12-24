// VS Code opens terminals in "d:\" while Windows reports "D:\". Vitest then loads
// itself twice and finds no test, so it must be started from the real path.
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'

const cwd = realpathSync.native('.')
const { status } = spawnSync(
  process.execPath,
  [join(cwd, 'node_modules/vitest/vitest.mjs'), 'run', ...process.argv.slice(2)],
  { cwd, stdio: 'inherit' },
)
process.exit(status ?? 1)
