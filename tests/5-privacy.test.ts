import { describe, expect, test } from 'vitest'
import { redactUrl } from '../src/recorder/privacy.ts'
import { mirrorPage, wait } from './helpers.ts'

const PAGE = `<!DOCTYPE html>
  <input id="name" value="secret-default" placeholder="Your name">
  <input id="password" type="password" data-replay-unmask>
  <input id="card" autocomplete="cc-number" data-replay-unmask>
  <input id="search" data-replay-unmask>
  <textarea>secret-note</textarea>
  <div id="editor" contenteditable>secret-draft</div>
  <section data-replay-mask title="secret-title"><p>secret text</p><a href="/secret-link">secret</a></section>
  <figure data-replay-block style="width: 120px; height: 40px"><img alt="secret-photo"></figure>
  <button>Pay now</button>`

describe('privacy', () => {
  test('nothing private is in the raw recording, at the start or later', async () => {
    const { source, events } = mirrorPage(PAGE, {})
    const find = <T extends Element>(selector: string) => source.querySelector<T>(selector)!
    find<HTMLInputElement>('#name').value = 'secret-name'
    find<HTMLInputElement>('#password').value = 'secret-password'
    find<HTMLInputElement>('#card').value = 'secret-4242'
    find('#editor').append('secret-append')
    find('section').append(source.createElement('b'), 'secret-late')
    find('section p').firstChild!.nodeValue = 'secret-edit'
    find('section').setAttribute('title', 'secret-new-title')
    find('#name').setAttribute('value', 'secret-attribute')
    find('figure').append('secret-inside-block')
    find('img').setAttribute('alt', 'secret-alt')
    await wait()

    expect(JSON.stringify(events)).not.toMatch(/secret/)
  })

  test('hides the length of passwords, and keeps the layout of everything else', async () => {
    const { source, target } = mirrorPage(PAGE, {})
    source.querySelector<HTMLInputElement>('#password')!.value = 'hunter2'
    source.querySelector<HTMLInputElement>('#name')!.value = 'Ada Lovelace'
    source.querySelector<HTMLInputElement>('#search')!.value = 'red shoes'
    const valueOf = (id: string) => target.querySelector<HTMLInputElement>(id)!.value

    expect(valueOf('#password')).toBe('••••••••')
    expect(valueOf('#name')).toBe('••• ••••••••')
    expect(valueOf('#search')).toBe('red shoes')
    expect(target.querySelector('section p')!.textContent).toBe('•••••• ••••')
    expect(target.querySelector('[data-replay-blocked]')!.getBoundingClientRect()).toMatchObject({ width: 120, height: 40 })
    expect(target.querySelector('button')!.textContent).toBe('Pay now')
  })

  test('hides what is in attributes of masked areas, editable text and frames', async () => {
    const { source, events } = mirrorPage(
      `<!DOCTYPE html>
      <iframe srcdoc="<input value='secret-frame'>"></iframe><x-field value="secret-custom"></x-field>
      <div contenteditable><a href="/secret-link" data-mention="secret-friend">hi</a></div>
      <section data-replay-mask><i data-x="secret-data" aria-description="secret-aria" class="kept"
        style="color: red; background: url(/secret-image)">x</i><b style="background: image-set('/secret-set' 1x)"></b>
        <svg viewBox="0 0 9 9"><a xlink:href="/secret-svg" xlink:title="secret-hint"><path d="M0 0"/></a></svg>
        <select><option label="secret-label">secret-option</option></select><video poster="/secret-poster"></video>
      </section>`,
      {},
    )
    source.querySelector('[contenteditable]')!.insertAdjacentHTML('beforeend', '<img src="/secret-paste" alt="secret-alt">')
    source.querySelector('i')!.setAttribute('data-x', 'secret-later')
    await wait(100)

    const sent = JSON.stringify(events)
    expect(sent).not.toMatch(/secret/)
    expect(sent).toMatch(/"class":"kept".*color: red.*M0 0/)
  })

  test('hides everything inside editable text, however it got there', async () => {
    const CONTENT = `<!-- secret-comment --><span contenteditable="false" title="secret-a"><a href="/secret-b">secret-c</a><img src="/secret-d" alt="secret-e"></span>
      <svg><text>secret-f</text><a href="/secret-g"></a></svg><math><mi>secret-h</mi></math>`
    const { source, events } = mirrorPage(`<!DOCTYPE html><div contenteditable class="kept">${CONTENT}</div><p>public</p>`, {})
    const editor = source.querySelector('div')!
    editor.insertAdjacentHTML('beforeend', CONTENT)
    await wait()
    for (const text of source.querySelectorAll('mi, text, a')) text.textContent = 'secret-later'
    source.querySelector('span')!.append('secret-append')
    source.querySelector('img')!.setAttribute('alt', 'secret-alt')
    editor.firstChild!.nodeValue = 'secret-comment-later'
    await wait()

    const sent = JSON.stringify(events)
    expect(sent).not.toMatch(/secret/)
    expect(sent).toMatch(/"class":"kept".*public/)
  })

  test('says nothing about blocked fields, and replaces what is blocked or unblocked later', async () => {
    const { source, target, events } = mirrorPage(
      '<!DOCTYPE html><input id="a" data-replay-block><main><input id="b"><b>one</b></main>',
      { maskInputs: false },
    )
    source.querySelector<HTMLInputElement>('#a')!.value = 'secret-blocked'
    source.querySelector('main')!.setAttribute('data-replay-block', '')
    await wait()
    source.querySelector<HTMLInputElement>('#b')!.value = 'secret-later'
    source.querySelector('b')!.textContent = 'secret-text'
    await wait()
    expect(JSON.stringify(events)).not.toMatch(/secret/)
    expect(target.querySelector('main')).toBeNull()

    source.querySelector<HTMLInputElement>('#b')!.value = ''
    source.querySelector('b')!.textContent = 'two'
    source.querySelector('main')!.prepend('zero ')
    source.querySelector('main')!.removeAttribute('data-replay-block')
    await wait()
    expect(target.querySelector('main')!.textContent).toBe('zero two')
  })

  test('remembers that a revealed password is one', async () => {
    const { source, events } = mirrorPage('<!DOCTYPE html><input type="password">', { maskInputs: false })
    const input = source.querySelector('input')!
    input.type = 'text'
    input.value = 'secret-revealed'
    await wait()
    expect(JSON.stringify(events)).not.toMatch(/secret/)
  })

  test('removes credentials and what people wrote from URLs', () => {
    expect(redactUrl('/find?q=shoes&note=Ada+Lovelace&jwt=x&page=2&id=fenland-diamond', 'https://shop.test/')).toBe(
      'https://shop.test/find?q=redacted&note=redacted&jwt=redacted&page=2&id=fenland-diamond',
    )
    expect(redactUrl('/reset?token=abc&page=2#access_token=x', 'https://me:pw@shop.test/')).toBe(
      'https://shop.test/reset?token=redacted&page=2#access_token=redacted',
    )
    const redact = (value: string) => redactUrl(value, 'https://shop.test/').replace('https://shop.test', '')
    expect(redact('/#/find?q=blue+shoes&page=2')).toBe('/#/find?q=redacted&page=2')
    expect(redact('/#/note/Ada%20Lovelace')).toBe('/#/note/redacted')
    expect(redact('/u/ada@example.com/edit')).toBe('/u/redacted/edit')
    expect(redact('/reset/0123456789abcdef0123456789abcdef')).toBe('/reset/redacted')
    expect(redact('/blog/how-we-built-a-session-replay-engine-in-2026-from-scratch#why')).toBe(
      '/blog/how-we-built-a-session-replay-engine-in-2026-from-scratch#why',
    )
    expect(redact('data:image/png;base64,secret')).toBe('data:')
    expect(redact('https://me:pw@host:99999/?token=abc')).not.toMatch(/pw|abc/)
  })

  test('hides what is private in links, but not in addresses the page needs to look right', () => {
    const { events } = mirrorPage(
      '<!DOCTYPE html><a href="/reset?token=secret-a">x</a><form action="/go?key=secret-b"></form><a href="#top">y</a><img src="/kite.png?key=1">',
      {},
    )
    const sent = JSON.stringify(events)
    expect(sent).not.toMatch(/secret/)
    expect(sent).toMatch(/"href":"#top".*kite\.png\?key=1/)
  })
})
