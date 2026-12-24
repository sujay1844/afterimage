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

  /** Stylesheets whose rules the player has counted like this browser does. */
  const counted = new WeakSet<CSSStyleSheet>()

  const sendRule = (sheet: CSSStyleSheet, index: number, rule: string | null) => {
    const owner = sheet.ownerNode as Element | null
    if (!owner) return sendSheet(sheet)
    const id = mirror.getId(owner)
    if (id === undefined || recording.pending.styles.has(owner)) return
    if (!counted.has(sheet)) return sendSheet(sheet)
    const base = sheet.href ?? source.baseURI
    send({ type: 'rule', id, index, rule: rule === null ? null : toAbsoluteCss(String(rule), base) })
  }

  /** Sends all rules again, once the current script has finished. */
  const sendSheet = (sheet: CSSStyleSheet | null) => {
    if (!sheet) return
    counted.add(sheet)
    if (sheet.ownerNode) recording.pending.styles.add(sheet.ownerNode as Element)
    else if (serializer.sheetId(sheet) !== undefined) recording.pending.sheets.add(sheet)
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
            sendSheet(this)
          },
        ),
        hookMethod(view.CSSStyleSheet.prototype, 'replace', (replace) =>
          async function (this: CSSStyleSheet, text) {
            const sheet = await replace.call(this, text)
            sendSheet(this)
            return sheet
          },
        ),
        // Rules nested in @media or @layer have no simple index.
        hookMethod(view.CSSGroupingRule.prototype, 'insertRule', (insertRule) =>
          function (this: CSSGroupingRule, rule, index = 0) {
            const result = insertRule.call(this, rule, index)
            sendSheet(this.parentStyleSheet)
            return result
          },
        ),
        hookMethod(view.CSSGroupingRule.prototype, 'deleteRule', (deleteRule) =>
          function (this: CSSGroupingRule, index) {
            deleteRule.call(this, index)
            sendSheet(this.parentStyleSheet)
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
