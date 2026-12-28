import { spawn, type ChildProcess } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, onTestFinished } from 'vitest'
import { API_PORT, WEB_PORT } from '../../scripts/dev-ports.ts'
import { copyOfWeb } from './copy-of-web.ts'
import { freePort } from './real-server.ts'

/** For tests that run the commands a person types. */

const web = path.resolve(import.meta.dirname, '../..')
const { packageManager } = JSON.parse(readFileSync(path.join(web, 'package.json'), 'utf8')) as { packageManager: string }

/** The text with something else for each placeholder, which must all be there. */
export function filledIn(text: string, values: Record<string, string>): string {
  for (const [placeholder, value] of Object.entries(values)) {
    expect(text.split(placeholder), placeholder).toHaveLength(2)
    text = text.replace(placeholder, value)
  }
  return text
}

/**
 * A copy of the project to run commands in, with an empty home folder. A stand-in for pnpm installs
 * nothing, so nothing is downloaded.
 */
export function project() {
  const copy = copyOfWeb()
  const top = path.dirname(copy)
  const [home, bin] = [path.join(top, 'home'), path.join(top, 'bin')]
  mkdirSync(home)
  mkdirSync(bin)
  // Nothing else is on the PATH, so npm cannot be used either.
  symlinkSync(process.execPath, path.join(bin, 'node'))
  const pnpmLog = path.join(top, 'pnpm.txt')
  writeFileSync(
    path.join(bin, 'pnpm'),
    `#!/bin/sh\n[ "$1" = --version ] && echo ${packageManager.replace('pnpm@', '')} && exit\necho "$@" >> "${pnpmLog}"\n`,
  )
  chmodSync(path.join(bin, 'pnpm'), 0o755)

  /** Runs it until the test ends, in the project's top folder unless told otherwise. */
  const run = (command: string, env: Record<string, string> = {}, cwd = top) => {
    const child: ChildProcess = spawn('/bin/sh', ['-c', command], {
      cwd,
      detached: true, // a group of its own, so that all it started can be stopped
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, TMPDIR: top, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let ended = false
    child.stdout!.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr!.on('data', (chunk: Buffer) => (output += chunk.toString()))
    const exit = new Promise<number | null>((resolve) => {
      child.on('close', (code) => {
        ended = true
        resolve(code)
      })
    })
    const stop = async () => {
      if (!ended) process.kill(-child.pid!, 'SIGKILL')
      await exit
    }
    onTestFinished(stop)
    /** What `read` gives once it gives something. */
    const until = async <T,>(what: string, read: () => T | undefined | Promise<T | undefined>): Promise<T> => {
      const end = Date.now() + 45_000
      for (;;) {
        const found = await read()
        if (found !== undefined) return found
        if (ended || Date.now() > end) throw new Error(`${ended ? 'It ended' : 'Too long'} before ${what}:\n${output}`)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
    return { output: () => output, until, /** With its exit code. */ ended: exit }
  }
  return { copy, top, home, run, pnpm: () => readFileSync(pnpmLog, 'utf8') }
}

/** Gives the development start of this copy other ports: the usual ones may be in use here. */
export async function useFreePorts(copy: string) {
  const [webPort, apiPort] = [await freePort(), await freePort()]
  const ports = path.join(copy, 'scripts/dev-ports.ts')
  writeFileSync(ports, filledIn(readFileSync(ports, 'utf8'), { [String(WEB_PORT)]: String(webPort), [String(API_PORT)]: String(apiPort) }))
  return { webPort, apiPort }
}
