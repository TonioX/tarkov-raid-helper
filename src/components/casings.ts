/** Throws spent casings out of an element. They fall, bounce once and vanish. */
export function ejectCasings(source: HTMLElement, count: number) {
  const box = source.getBoundingClientRect()
  const layer = document.createElement('div')
  layer.className = 'casings'
  layer.setAttribute('aria-hidden', 'true')
  document.body.append(layer)
  const originX = box.left + box.width * 0.42
  const originY = box.top + box.height * 0.42
  const floor = Math.min(innerHeight - 14, box.bottom + 40)
  const flights = Array.from({ length: count }, (_, i) => {
    const casing = document.createElement('i')
    layer.append(casing)
    const reach = 90 + Math.random() * 330
    const rise = 60 + Math.random() * 130
    const turn = 540 + Math.random() * 900
    const at = (x: number, y: number, angle: number, opacity = 1) =>
      ({ transform: `translate(${originX + x}px, ${y}px) rotate(${angle}deg)`, opacity })
    return casing.animate([
      { ...at(0, originY, 0), easing: 'cubic-bezier(.2, .7, .5, 1)' },
      { ...at(reach * 0.45, originY - rise, turn * 0.4), offset: 0.3, easing: 'cubic-bezier(.5, 0, .9, .6)' },
      { ...at(reach * 0.85, floor, turn * 0.8), offset: 0.62, easing: 'ease-out' },
      { ...at(reach * 0.95, floor - 24, turn * 0.92), offset: 0.74, easing: 'ease-in' },
      { ...at(reach, floor, turn), offset: 0.86 },
      { ...at(reach, floor, turn, 0) },
    ], { duration: 1300 + Math.random() * 400, delay: i * 45, fill: 'both' }).finished
  })
  void Promise.allSettled(flights).then(() => layer.remove())
}
