import type { Root } from '../shared/dom.ts'
import { hookMethod, hookSetter } from './hooks.ts'
import type { Recording, View } from './record.ts'
import { readCss, toAbsoluteCss } from './serialize.ts'

/** Chrome prints "border: 1px solid var(--c); border-bottom: 0" with blanks in place of the first border. */
const LOST_VALUE = /[\w-]+: ;/

/** Changes to a stylesheet's rules are not DOM changes, so the mutation observer never sees them. */
export function watchStylesheets(recording: Recording) {
  const { serializer, send, signal, source } = recording
  const { mirror } = serializer

  const sendLinkedCss = async (link: HTMLLinkElement) => {
    const css = readCss(link)
    if (css === undefined) return
    const complete = LOST_VALUE.test(css) ? ((await fetchCss(link.href)) ?? css) : css
    const id = mirror.getId(link)
    if (id !== undefined && !signal.aborted) send({ type: 'mutation', styles: [{ id, css: complete }] })
  }

  const sendRule = (sheet: CSSStyleSheet, index: number, rule: string | null) => {
    if (serializer.sheetId(sheet) !== undefined) return sendConstructed(sheet)
    const id = sheet.ownerNode ? mirror.getId(sheet.ownerNode) : undefined
    if (id === undefined) return
    const base = sheet.href ?? source.baseURI
    send({ type: 'rule', id, index, rule: rule === null ? null : toAbsoluteCss(rule, base) })
  }

  const sendConstructed = (sheet: CSSStyleSheet) => {
    const id = serializer.sheetId(sheet)
    if (id === undefined) return
    const css = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')
    send({ type: 'mutation', sheets: [{ id, css }] })
  }

  /** Rules nested in @media or @layer have no simple index, so the whole stylesheet is sent again. */
  const sendOwner = (rule: CSSRule) => {
    const sheet = rule.parentStyleSheet
    if (!sheet) return
    if (!sheet.ownerNode) return sendConstructed(sheet)
    recording.pending.styles.add(sheet.ownerNode as Element)
    recording.scheduleFlush()
  }

  const onAdopt = (root: Root) => {
    if (mirror.getId(root) === undefined) return
    recording.pending.adopters.add(root)
    recording.scheduleFlush()
  }

  return {
    onLoad: sendLinkedCss,

    /** Replaces copies that Chrome printed incompletely with the original text. */
    repair(document: Document) {
      for (const link of document.querySelectorAll('link')) {
        if (LOST_VALUE.test(readCss(link) ?? '')) void sendLinkedCss(link)
      }
    },

    watchDocument(view: View): (() => void)[] {
      return [
        hookMethod(view.CSSStyleSheet.prototype, 'insertRule', (insertRule) =>
          function (this: CSSStyleSheet, rule, index = 0) {
            const result = insertRule.call(this, rule, index)
            sendRule(this, index, rule)
            return result
          },
        ),
        hookMethod(view.CSSStyleSheet.prototype, 'deleteRule', (deleteRule) =>
          function (this: CSSStyleSheet, index) {
            deleteRule.call(this, index)
            sendRule(this, index, null)
          },
        ),
        hookMethod(view.CSSStyleSheet.prototype, 'replaceSync', (replaceSync) =>
          function (this: CSSStyleSheet, text) {
            replaceSync.call(this, text)
            sendConstructed(this)
          },
        ),
        hookMethod(view.CSSStyleSheet.prototype, 'replace', (replace) =>
          async function (this: CSSStyleSheet, text) {
            const sheet = await replace.call(this, text)
            sendConstructed(this)
            return sheet
          },
        ),
        hookMethod(view.CSSGroupingRule.prototype, 'insertRule', (insertRule) =>
          function (this: CSSGroupingRule, rule, index = 0) {
            const result = insertRule.call(this, rule, index)
            sendOwner(this)
            return result
          },
        ),
        hookMethod(view.CSSGroupingRule.prototype, 'deleteRule', (deleteRule) =>
          function (this: CSSGroupingRule, index) {
            deleteRule.call(this, index)
            sendOwner(this)
          },
        ),
        hookSetter(view.Document.prototype, 'adoptedStyleSheets', onAdopt),
        hookSetter(view.ShadowRoot.prototype, 'adoptedStyleSheets', onAdopt),
        hookMethod(view.Element.prototype, 'attachShadow', (attachShadow) =>
          function (this: Element, init) {
            const root = attachShadow.call(this, init)
            if (init.mode === 'closed') serializer.rememberClosedRoot(this, root)
            recording.pending.hosts.add(this)
            recording.scheduleFlush()
            return root
          },
        ),
      ]
    },
  }
}

/** Resolves to undefined when the network or the page's security policy blocks the request. */
async function fetchCss(url: string): Promise<string | undefined> {
  const response = await fetch(url, { cache: 'force-cache' }).catch(() => undefined)
  return response?.ok ? toAbsoluteCss(await response.text(), url) : undefined
}
