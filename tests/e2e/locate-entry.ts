import { locate } from '../../src/engine/locator.ts'
import { VirtualPage } from '../../src/engine/page.ts'
import { writeLocator } from '../../src/engine/playwright.ts'
import { snapshot } from '../../src/recorder/serialize.ts'
import { Mirror } from '../../src/shared/mirror.ts'

/** Writes the locator for the element with the attribute "x" in this page. */
export function locatorInPage(): string {
  const mirror = new Mirror()
  const page = new VirtualPage()
  page.apply({ type: 'snapshot', document: snapshot(document, mirror), sheets: [], width: 1, height: 1, scroll: {}, timestamp: 0 })
  return writeLocator(locate(page.get(mirror.getId(document.querySelector('[x]')!)!)!))
}
