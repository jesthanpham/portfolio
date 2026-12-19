import { PROJECTS, type Project } from './content'

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}

function fill(dialog: HTMLDialogElement, p: Project): void {
  const bar = el('div', 'pbar')
  const dots = el('span', 'pdots')
  const close = el('button', 'pclose')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close')
  close.innerHTML = '<i aria-hidden="true">×</i>'
  const min = el('i'); min.setAttribute('aria-hidden', 'true'); min.textContent = '−'
  const max = el('i'); max.setAttribute('aria-hidden', 'true'); max.textContent = '+'
  dots.append(close, min, max)
  const title = el('h2', 'ptitle', p.name)
  title.id = 'project-title'
  bar.append(dots, title)

  const body = el('div', 'pbody')
  body.tabIndex = 0 // so the arrow keys can scroll it
  body.append(el('h3', undefined, 'What it is'), el('p', undefined, p.what))
  const how = el('ul', 'phow')
  for (const h of p.how) how.append(el('li', undefined, h))
  body.append(el('h3', undefined, 'How it works'), how)
  const built = el('dl', 'pbuilt')
  for (const t of p.built) {
    const row = el('div')
    row.append(el('dt', undefined, t.name), el('dd', undefined, t.does))
    built.append(row)
  }
  body.append(el('h3', undefined, 'Built with'), built)
  const links = el('p', 'plinks')
  for (const l of p.links) {
    const a = el('a', undefined, l.label)
    a.href = l.href
    links.append(a)
  }
  body.append(links)
  dialog.replaceChildren(bar, body)
}

/** Wires every `button[data-project]` to one shared macOS-style window. The window's text is only built on click. */
export function mountProjects(root: ParentNode = document): void {
  const names = root.querySelectorAll<HTMLButtonElement>('button[data-project]')
  if (!names.length) return
  const dialog = el('dialog', 'pwin')
  dialog.setAttribute('aria-labelledby', 'project-title')
  document.body.append(dialog)

  const html = document.documentElement
  let opener: HTMLElement | null = null
  let pressedInside = false

  const finish = () => {
    if (!html.classList.contains('plock')) return
    html.classList.remove('plock')
    html.style.removeProperty('--sbw')
    dialog.replaceChildren()
    const back = opener
    opener = null
    back?.focus()
  }
  const close = () => {
    if (dialog.open) dialog.close()
    finish() // also covers a close() that fires no event
  }

  dialog.addEventListener('close', finish)
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close() })
  dialog.addEventListener('pointerdown', (e) => { pressedInside = e.target !== dialog })
  dialog.addEventListener('click', (e) => {
    const outside = e.target === dialog && !pressedInside
    pressedInside = false
    if (outside) close()
    else if (e.target instanceof Element && e.target.closest('.pclose')) close()
  })

  for (const btn of names) {
    btn.addEventListener('click', () => {
      const p = PROJECTS.find((x) => x.id === btn.dataset.project)
      if (!p || dialog.open) return
      opener = btn
      fill(dialog, p)
      html.style.setProperty('--sbw', `${Math.max(0, window.innerWidth - html.clientWidth)}px`)
      html.classList.add('plock')
      dialog.showModal()
      // grow from the name: aim the animation at its centre
      const d = dialog.getBoundingClientRect()
      const b = btn.getBoundingClientRect()
      dialog.style.setProperty('--ox', `${Math.round(b.left + b.width / 2 - d.left)}px`)
      dialog.style.setProperty('--oy', `${Math.round(b.top + b.height / 2 - d.top)}px`)
    })
  }
}
