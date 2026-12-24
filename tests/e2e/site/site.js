window.client = Replay.start({ server: location.origin, writeKey: 'key' })

let count = 0
document.querySelector('#add').addEventListener('click', () => {
  const item = document.createElement('li')
  item.textContent = `Teapot number ${++count}`
  document.querySelector('ul').append(item)
})
document.querySelector('#pay').addEventListener('click', () => {
  if (new URLSearchParams(location.search).has('fixed')) return
  throw new Error('No payment provider')
})
