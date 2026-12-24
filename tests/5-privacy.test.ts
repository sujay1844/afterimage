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

  test('removes credentials from URLs', () => {
    expect(redactUrl('/reset?token=abc&page=2#access_token=x', 'https://me:pw@shop.test/')).toBe(
      'https://shop.test/reset?token=redacted&page=2',
    )
  })
})
