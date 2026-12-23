import { Mirror } from '../src/mirror'
import { rebuild } from '../src/rebuild'
import { snapshot } from '../src/snapshot'

const live = document.querySelector<HTMLIFrameElement>('#live')!
const rebuilt = document.querySelector<HTMLIFrameElement>('#rebuilt')!
const status = document.querySelector<HTMLOutputElement>('#status')!

window.addEventListener('error', (event) => {
  status.value = event.message
})

document.querySelector('#take')!.addEventListener('click', () => {
  const start = performance.now()
  const json = JSON.stringify(snapshot(live.contentDocument!, new Mirror()))
  const elapsed = performance.now() - start
  console.log(JSON.parse(json))

  rebuild(JSON.parse(json), rebuilt.contentDocument!, new Mirror())
  status.value = `${(new Blob([json]).size / 1024).toFixed(1)} KB, serialized in ${elapsed.toFixed(1)} ms`
})
