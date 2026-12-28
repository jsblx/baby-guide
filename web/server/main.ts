import { asksForHelp } from './options.ts'
import { HELP, start } from './start.ts'

const args = process.argv.slice(2)
if (asksForHelp(args, process.env)) {
  console.log(HELP)
  process.exit()
}
await start(args).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
