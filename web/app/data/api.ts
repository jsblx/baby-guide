/** Requests to our own server. */

const NO_ANSWER = 'The app does not answer. Check that it is running and try again.'

export async function api<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: object): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/${path}`, {
      method,
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
  } catch {
    throw new Error(NO_ANSWER)
  }
  // The preview was started again and wants its code: the page then becomes the form that asks for it.
  if (response.status === 401) window.location.reload()
  if (response.status === 204) return undefined as T
  const answer = (await response.json().catch(() => null)) as T | { error?: string } | null
  if (!response.ok) throw new Error((answer as { error?: string } | null)?.error ?? NO_ANSWER)
  if (answer === null) throw new Error(NO_ANSWER)
  return answer as T
}
