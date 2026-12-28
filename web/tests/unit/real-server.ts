import { mkdirSync, writeFileSync } from 'node:fs'
import { request, type IncomingHttpHeaders } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import path from 'node:path'
import { tempFolder } from './temp-folder.ts'

/** For tests that talk to a server that really listens. */

/** What is in a file that nobody may read. */
export const SECRET = 'the secret text'

export async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => probe.once('listening', resolve))
  const { port } = probe.address() as AddressInfo
  await new Promise((resolve) => probe.close(resolve))
  return port
}

/** A build of its own, with a file beside it that nobody may read. */
export function makeBuild(): string {
  const build = tempFolder()
  const buildDir = path.join(build, 'client')
  mkdirSync(path.join(buildDir, 'assets'), { recursive: true })
  writeFileSync(path.join(buildDir, 'index.html'), '<title>the page</title>')
  writeFileSync(path.join(buildDir, 'assets/app.js'), 'the script')
  writeFileSync(path.join(buildDir, 'assets/app.css'), 'the styles')
  writeFileSync(path.join(build, 'secret.txt'), SECRET)
  return buildDir
}

export interface RawAnswer {
  status: number
  headers: IncomingHttpHeaders
  body: string
  /** The cookie that was set, without its attributes. */
  cookie: string
}

/** The address goes out exactly as written; fetch() and URL would tidy it up first. */
export const raw = (
  port: number,
  address: string,
  { method = 'GET', headers = {}, body = '' }: { method?: string; headers?: Record<string, string>; body?: string } = {},
) =>
  new Promise<RawAnswer>((resolve, reject) => {
    // An empty Host goes out as it is too; node would put its own there.
    const options = { host: '127.0.0.1', port, path: address, method, headers, agent: false, setHost: !('Host' in headers) }
    const sent = request(options, (answer) => {
      let text = ''
      answer.on('data', (chunk: Buffer) => (text += chunk.toString()))
      answer.on('end', () =>
        resolve({
          status: answer.statusCode!,
          headers: answer.headers,
          body: text,
          cookie: answer.headers['set-cookie']?.[0]?.split(';')[0] ?? '',
        }),
      )
    })
    sent.on('error', reject).end(body)
  })
