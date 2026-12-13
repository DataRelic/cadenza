export function element<T extends HTMLElement = HTMLElement>(id: string) {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element ${id}`)
  return node as T
}

export function icon(id: string, name: string, label: string) {
  const button = element(id)
  button.setAttribute("aria-label", label)
  button.title = label
  button.querySelector("use")?.setAttribute("href", `#${name}`)
}

export function timecode(time: number) {
  const seconds = Math.floor(time)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

export function showText(id: string, text: string) {
  const node = element(id)
  if (node.textContent !== text) node.textContent = text
}

export function message(text: string) {
  showText("notice", text)
  element("notice").hidden = !text
}
