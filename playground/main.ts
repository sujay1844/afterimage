import { applyEvent } from '../src/replayer/apply.ts'
import { Mirror } from '../src/shared/mirror.ts'
import { PageBuilder } from '../src/replayer/rebuild.ts'
import { record } from '../src/recorder/record.ts'
import type { RecordedEvent } from '../src/shared/types.ts'

const live = document.querySelector<HTMLIFrameElement>('#live')!
const rebuilt = document.querySelector<HTMLIFrameElement>('#rebuilt')!
const status = document.querySelector<HTMLOutputElement>('#status')!

window.addEventListener('error', (event) => {
  status.value = event.message
})

function start() {
  const page = new PageBuilder(rebuilt.contentDocument!, new Mirror())
  let count = 0
  let bytes = 0

  record(live.contentDocument!, (event) => {
    const json = JSON.stringify(event)
    count += 1
    bytes += new Blob([json]).size
    console.log(event.type, event)
    applyEvent(JSON.parse(json) as RecordedEvent, page)
    status.value = `${count} events, ${(bytes / 1024).toFixed(1)} KB. Latest: ${event.type}`
  })
}

if (live.contentDocument?.readyState === 'complete' && live.contentWindow!.location.href !== 'about:blank') start()
live.addEventListener('load', start)
