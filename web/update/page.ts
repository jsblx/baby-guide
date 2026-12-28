import { parse as parseHtml, type DefaultTreeAdapterTypes as Html } from 'parse5'

/** The text of a web page as a small tree. parse5 reads the page the way a browser does. */

export const UNSEEN: ReadonlySet<string> = new Set(['script', 'style', 'svg', 'template', 'noscript'])
/** These start on a line of their own, so the words around them are kept apart. */
const APART: ReadonlySet<string> = new Set(['br', 'p', 'li'])

// "\s" also has U+FEFF, which is not a space: a section's code would then not match its heading.
const SPACES = /(?:(?!\uFEFF)\s|\u0085)+/

export const splitWords = (text: string) => text.split(SPACES).filter(Boolean)
/** With single spaces, and none at the ends. */
export const tidy = (text: string) => splitWords(text).join(' ')

export class PageNode {
  readonly tag: string
  readonly attrs: Record<string, string | undefined>
  readonly parent: PageNode | null
  /** Elements and text, in page order. */
  children: (PageNode | string)[] = []

  constructor(tag: string, attrs: Record<string, string | undefined> = {}, parent: PageNode | null = null) {
    this.tag = tag
    this.attrs = attrs
    this.parent = parent
  }

  get classes(): string[] {
    return splitWords(this.attrs.class ?? '')
  }

  text(): string {
    return tidy(this.#words())
  }

  #words(): string {
    return this.children
      .map((child) => {
        if (typeof child === 'string') return child
        if (UNSEEN.has(child.tag)) return ''
        return (APART.has(child.tag) ? ' ' : '') + child.#words()
      })
      .join('')
  }

  /** Every element below this one, in page order. */
  *walk(): Generator<PageNode, void, undefined> {
    for (const child of this.children) {
      if (typeof child === 'string') continue
      yield child
      yield* child.walk()
    }
  }

  find(matches: (node: PageNode) => boolean): PageNode | undefined {
    for (const node of this.walk()) if (matches(node)) return node
    return undefined
  }
}

function fill(node: PageNode, children: Html.ChildNode[]) {
  for (const child of children) {
    if ('value' in child) node.children.push(child.value)
    else if ('tagName' in child) {
      const attrs = Object.fromEntries(child.attrs.map(({ name, value }) => [name, value]))
      const element = new PageNode(child.tagName, attrs, node)
      fill(element, child.childNodes)
      node.children.push(element)
    }
  }
}

export function parsePage(text: string): PageNode {
  const root = new PageNode('')
  // Scripts do not run here, so what is in a <noscript> is read as elements.
  fill(root, parseHtml(text, { scriptingEnabled: false }).childNodes)
  return root
}
