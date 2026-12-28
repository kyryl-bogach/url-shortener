import { html } from 'hono/html'
import { assetUrl } from './assets.ts'
import type { Link } from './store.ts'

type Html = ReturnType<typeof html>

const REPO = 'https://github.com/kyryl-bogach/url-shortener'
const SITE = 'https://kyryl.bogach.es'

const layout = (title: string, body: Html, options: { script?: boolean; description?: string } = {}) => html`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#090b0e">
    <title>${title}</title>
    ${options.description ? html`<meta name="description" content="${options.description}">` : ''}
    <link rel="icon" type="image/png" href="${assetUrl('favicon.png')}">
    <link rel="stylesheet" href="${assetUrl('style.css')}">
    ${options.script ? html`<script type="module" src="${assetUrl('admin.js')}"></script>` : ''}
  </head>
  <body>${body}</body>
</html>`

const logo = (href: string, label: string) =>
  html`<a class="logo" href="${href}" aria-label="${label}"><img src="${assetUrl('logo.svg')}" alt="" width="38" height="38"></a>`

const poster = (heading: string, text: string, actions: Html) => html`
  <main class="poster">
    ${logo(SITE, 'Kyryl Bogach')}
    <h1>${heading}<span>.</span></h1>
    <p>${text}</p>
    <div class="actions">${actions}</div>
  </main>`

export const homePage = () => layout(
  'Kyryl Bogach | Short links',
  poster('Short links', 'A small URL shortener that I built and host myself.', html`
    <a class="button primary" href="${SITE}">My site</a>
    <a class="button" href="${REPO}">Source code</a>`),
  { description: 'A small, self-hosted URL shortener by Kyryl Bogach.' },
)

export const notFoundPage = () => layout(
  'Link not found',
  poster('Link not found', 'This short link does not exist. Names are case-sensitive.', html`
    <a class="button primary" href="${SITE}">Visit my site</a>`),
)

export const errorPage = (heading: string, text: string) => layout(
  heading,
  poster(heading, text, html`<a class="button primary" href="/">Go back</a>`),
)

export const loginPage = (error?: string) => layout('Log in', html`
  <main class="poster">
    ${logo('/', 'Short links')}
    <h1>Log in<span>.</span></h1>
    <form class="login" method="post" action="/login">
      <input type="text" name="username" value="admin" autocomplete="username" hidden>
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required autofocus
        ${error ? html`aria-invalid="true" aria-describedby="login-error"` : ''}>
      ${error ? html`<p class="error" id="login-error" role="alert">${error}</p>` : ''}
      <button class="primary" data-busy="Checking…">Log in</button>
    </form>
  </main>`, { script: true })

export type AdminState = {
  links: Link[]
  publicUrl: URL
  query?: string
  /** Key of the row that is open for an edit. */
  editing?: string
  /** Key that was created or changed by the last request. */
  saved?: string
  deleted?: string
  /** Rejected input of the create form or the edit form. */
  rejected?: { field: 'key' | 'target'; error: string; key: string; target: string }
}

const errorText = (id: string, error: string) => html`<p class="error" id="${id}" role="alert">${error}</p>`

const createForm = ({ publicUrl, rejected, editing }: AdminState) => {
  const failed = editing ? undefined : rejected
  const invalid = (field: string) => (failed?.field === field ? html`aria-invalid="true" aria-describedby="create-error" autofocus` : '')
  return html`
  <form class="create" method="post" action="/links" aria-label="New link">
    <div class="field">
      <label for="key">Name</label>
      <div class="prefixed">
        <span aria-hidden="true">${publicUrl.host}/</span>
        <input id="key" name="key" value="${failed?.key ?? ''}" placeholder="docs" maxlength="64" required
          autocomplete="off" autocapitalize="none" spellcheck="false" ${invalid('key')}>
      </div>
    </div>
    <div class="field">
      <label for="target">Target</label>
      <input id="target" name="target" value="${failed?.target ?? ''}" placeholder="https://example.com/page" maxlength="2048" required
        inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" ${invalid('target')}>
    </div>
    <button class="primary" data-busy="Creating…">Create</button>
    ${failed ? errorText('create-error', failed.error) : ''}
  </form>`
}

const matches = (link: Link, query: string) => `${link.key} ${link.target}`.toLowerCase().includes(query.toLowerCase())

const row = (link: Link, state: AdminState) => {
  const url = new URL(link.key, state.publicUrl).href
  const hidden = state.query && !matches(link, state.query) ? html`hidden` : ''
  const title = html`<a class="key" href="${url}">${link.key}</a>`

  if (state.editing === link.key) {
    const error = state.rejected?.error
    return html`
    <li class="editing" data-search="${link.key} ${link.target}">
      <form method="post" action="/links/${encodeURIComponent(link.key)}" aria-label="Edit ${link.key}">
        <label for="edit">Target of <strong>${link.key}</strong></label>
        <input id="edit" name="target" value="${state.rejected?.target ?? link.target}" maxlength="2048" required autofocus
          inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" ${error ? html`aria-invalid="true" aria-describedby="edit-error"` : ''}>
        ${error ? errorText('edit-error', error) : ''}
        <div class="actions">
          <button class="primary" data-busy="Saving…">Save</button>
          <a class="button" href="/" data-cancel>Cancel</a>
          <button class="danger" formaction="/links/${encodeURIComponent(link.key)}/delete" formnovalidate
            data-confirm="Delete “${link.key}”? The short link stops working." data-busy="Deleting…">Delete</button>
        </div>
      </form>
    </li>`
  }

  return html`
    <li class="${state.saved === link.key ? 'saved' : ''}" data-search="${link.key} ${link.target}" ${hidden}>
      <div class="link">
        ${title}
        ${link.problem ? html`<span class="problem">${link.problem}</span>` : ''}
        <a class="target" href="${link.target}" title="${link.target}" rel="noreferrer">${link.target}</a>
      </div>
      <span class="clicks" title="Clicks in the last 30 days">${link.clicks} ${link.clicks === 1 ? 'click' : 'clicks'}</span>
      <div class="actions">
        <button type="button" data-copy="${url}" aria-label="Copy ${link.key}">Copy</button>
        <a class="button" href="/?edit=${encodeURIComponent(link.key)}" aria-label="Edit ${link.key}">Edit</a>
      </div>
    </li>`
}

export const adminPage = (state: AdminState) => {
  const { links, query = '', saved, deleted } = state
  const visible = links.filter((link) => matches(link, query)).length
  const message = saved ? `Saved “${saved}”.` : deleted ? `Deleted “${deleted}”.` : ''
  return layout('Short links', html`
  <header>
    ${logo('/', 'Short links')}
    <form method="post" action="/logout"><button>Log out</button></form>
  </header>
  <main class="admin">
    <h1 class="sr-only">Short links</h1>
    ${createForm(state)}
    <p class="status" role="status">${message}</p>
    ${links.length === 0
      ? html`<p class="empty">No links yet. Create the first one above.</p>`
      : html`
    <form class="search" method="get" action="/" role="search">
      <input type="search" name="q" value="${query}" placeholder="Search" aria-label="Search links" autocomplete="off" aria-keyshortcuts="/">
      <span class="count"><span id="count">${visible}</span> of ${links.length}</span>
    </form>
    <ul class="links">${links.map((link) => row(link, state))}</ul>
    <p class="empty" id="no-match" ${visible ? html`hidden` : ''}>No link matches your search.</p>`}
  </main>`, { script: true })
}
