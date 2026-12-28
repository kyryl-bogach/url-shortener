// The page works without this file. It adds copy, live search, a delete check and busy buttons.
const status = document.querySelector('.status')
const search = document.querySelector('input[type=search]')

document.addEventListener('click', async ({ target }) => {
  const button = target.closest('[data-copy]')
  if (!button) return
  try {
    await navigator.clipboard.writeText(button.dataset.copy)
    button.textContent = 'Copied'
    status.textContent = `Copied ${button.dataset.copy}`
    setTimeout(() => (button.textContent = 'Copy'), 1500)
  } catch {
    status.textContent = `Copy failed. The link is ${button.dataset.copy}`
  }
})

document.addEventListener('submit', (event) => {
  const button = event.submitter
  if (!button?.dataset.busy) return
  if (button.dataset.confirm && !confirm(button.dataset.confirm)) return event.preventDefault()
  button.dataset.label = button.textContent
  button.textContent = button.dataset.busy
  button.disabled = true
})

// Restore the buttons when the browser brings back the page from its cache.
addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return
  for (const button of document.querySelectorAll('[data-label]')) {
    button.textContent = button.dataset.label
    button.disabled = false
  }
})

search?.addEventListener('input', () => {
  const query = search.value.trim().toLowerCase()
  let count = 0
  for (const row of document.querySelectorAll('[data-search]')) {
    row.hidden = !row.dataset.search.toLowerCase().includes(query)
    if (!row.hidden) count++
  }
  document.querySelector('#count').textContent = count
  document.querySelector('#no-match').hidden = count > 0
})
search?.form.addEventListener('submit', (event) => event.preventDefault())

document.addEventListener('keydown', (event) => {
  const typing = event.target.closest('input')
  if (event.key === '/' && !typing) {
    event.preventDefault()
    search?.focus()
  }
  if (event.key === 'Escape') document.querySelector('[data-cancel]')?.click()
})
