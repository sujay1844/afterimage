import { html, type Markup } from './html.ts'
import type { Product, Shades } from './products.ts'

type Point = readonly [x: number, y: number]

/** Each drawing fills a square of 400 by 400, with the kite around its middle. */
const DRAWINGS: Record<string, (shades: Shades) => Markup> = {
  'fenland-diamond': drawDiamond,
  'heron-delta': drawDelta,
  'lantern-box': drawBox,
  'pocket-sled': drawSled,
  'sparrow-stunt': drawStunt,
  'razorbill-foil': drawFoil,
  'ribbon-tail': drawRibbon,
  'hoop-winder': drawWinder,
}

/** The lines run out of the bottom of the picture, to whoever is flying it. */
const LINES: Record<string, string> = {
  'fenland-diamond': 'M197 176Q215 300 120 400',
  'heron-delta': 'M200 262Q205 340 150 400',
  'lantern-box': 'M168 210Q150 320 70 400',
  'pocket-sled': 'M72 196L196 340L328 196M196 340L190 400',
  'sparrow-stunt': 'M150 214Q168 320 172 400M250 214Q222 320 202 400',
  'razorbill-foil': '',
}

export function drawProduct({ id, sky }: Product, shades: Shades, label?: string): Markup {
  const role = label ? html`role="img" aria-label="${label}"` : html`aria-hidden="true"`
  return html`<div class="picture sky-${sky}">
    <svg viewBox="0 0 400 400" ${role}>
      <path class="flying-line" d="${LINES[id] ?? ''}" />
      <g class="kite">${DRAWINGS[id]?.(shades)}</g>
    </svg>
  </div>`
}

export function drawHero(): Markup {
  return html`<svg class="hero-art" viewBox="0 0 800 600" aria-hidden="true">
    <path class="cloud" d="M560 96h150a26 26 0 0 0 0-52h-14a40 40 0 0 0-76-8a32 32 0 0 0-52 14a24 24 0 0 0-8 46z" />
    <path class="cloud" d="M20 300h118a20 20 0 0 0 0-40h-12a32 32 0 0 0-60-6a26 26 0 0 0-42 10a18 18 0 0 0-4 36z" />
    <path class="flying-line" d="M238 468Q370 410 452 250M238 468Q530 470 668 356M238 468Q196 330 204 180" />
    ${placeKite('heron-delta', ['#e5352b', '#ffc928', '#ffffff', '#12263a'], 'translate(450 190) rotate(14) scale(1.12)')}
    ${placeKite('fenland-diamond', ['#2148c7', '#ffffff', '#ffc928', '#12263a'], 'translate(676 330) rotate(8) scale(.58)')}
    ${placeKite('lantern-box', ['#0b7a57', '#f59ab5', '#ffffff', '#12263a'], 'translate(206 140) scale(.42)')}
    <path class="dune-far" d="M-2400 560H200C360 560 470 500 640 500S820 540 1000 540H3200V900H-2400z" />
    <path class="dune" d="M-2400 566H-60C60 566 120 530 220 530S430 590 620 584H3200V900H-2400z" />
    <path fill="#12263a" d="M209 531l2-26-2-22q9-7 18 0l-2 22 4 27h-6l-5-23-3 22z" />
    <path fill="none" stroke="#12263a" stroke-width="5" stroke-linecap="round" d="M211 487L238 470M224 489L238 470" />
    <circle cx="216" cy="467" r="8" fill="#12263a" />
  </svg>`
}

export function drawMark(): Markup {
  return html`<svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
    ${polygon('#e5352b', [16, 1], [16, 12], [5, 12])} ${polygon('#ffc928', [16, 1], [27, 12], [16, 12])}
    ${polygon('#12263a', [5, 12], [16, 12], [16, 31])} ${polygon('#2148c7', [27, 12], [16, 12], [16, 31])}
  </svg>`
}

function placeKite(id: string, shades: Shades, transform: string): Markup {
  return html`<g transform="${transform} translate(-200 -180)"><g class="kite">${DRAWINGS[id]?.(shades)}</g></g>`
}

function drawDiamond([main, second, pale, dark]: Shades): Markup {
  const bows = [
    [214, 300, 20],
    [194, 332, -30],
    [206, 364, 25],
  ].map(
    ([x, y, angle]) => html`<path transform="translate(${x} ${y}) rotate(${angle})" fill="${x === 194 ? main : second}" d="M0 0l-17-9v18zl17-9v18z" />`,
  )
  return html`<g transform="rotate(12 200 180)">
    ${line(dark, 2, 'M200 268C232 300 172 326 200 352S216 372 204 384')}
    <g transform="rotate(-12 200 268)">${bows}</g>
    ${polygon(main, [200, 44], [200, 136], [104, 136])} ${polygon(second, [200, 44], [296, 136], [200, 136])}
    ${polygon(pale, [104, 136], [200, 136], [200, 270])} ${polygon(main, [296, 136], [200, 136], [200, 270])}
    ${line(dark, 3.5, 'M200 40V274M100 136H300')}
  </g>`
}

function drawDelta([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    ${line(second, 7, 'M50 236C70 280 34 300 56 352')} ${line(second, 7, 'M350 236C330 280 366 300 344 352')}
    ${polygon(second, [200, 82], [118, 168], [132, 238], [26, 232])}
    ${polygon(second, [200, 82], [282, 168], [268, 238], [374, 232])}
    ${polygon(main, [200, 82], [122, 238], [200, 262])} ${polygon(main, [200, 82], [278, 238], [200, 262])}
    ${polygon(pale, [200, 82], [122, 238], [162, 250])} ${polygon(pale, [200, 82], [278, 238], [238, 250])}
    ${polygon(dark, [200, 150], [212, 226], [200, 262], [188, 226])}
    ${line(dark, 3.5, 'M26 232L200 80L374 232M200 80V264M112 158H288')}
  </g>`
}

function drawBox([main, second, pale, dark]: Shades): Markup {
  const cell = (top: number, front: string, side: string) => html`
    ${polygon(dark, [118, top], [200, top - 34], [200, top + 44], [118, top + 78])}
    ${polygon(dark, [200, top - 34], [282, top], [282, top + 78], [200, top + 44])}
    ${polygon(front, [118, top], [200, top + 34], [200, top + 112], [118, top + 78])}
    ${polygon(side, [200, top + 34], [282, top], [282, top + 78], [200, top + 112])}
    ${polygon(pale, [118, top + 28], [200, top + 62], [200, top + 84], [118, top + 50])}
    ${polygon(pale, [282, top + 28], [200, top + 62], [200, top + 84], [282, top + 50])}`
  return html`<g transform="rotate(16 200 180)">
    ${line(dark, 3, 'M200 34V300')} ${cell(74, main, second)} ${cell(222, second, main)}
    ${line(dark, 3.5, 'M118 66V308M282 66V308M200 100V342')}
  </g>`
}

function drawSled([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    ${polygon(main, [122, 70], [72, 196], [122, 290])} ${polygon(main, [278, 70], [328, 196], [278, 290])}
    ${polygon(second, [122, 70], [174, 70], [174, 290], [122, 290])}
    ${polygon(pale, [174, 70], [226, 70], [226, 290], [174, 290])}
    ${polygon(second, [226, 70], [278, 70], [278, 290], [226, 290])}
    ${polygon(dark, [148, 200], [162, 268], [134, 268])} ${polygon(dark, [252, 200], [266, 268], [238, 268])}
    ${line(dark, 3, 'M122 70V290M278 70V290')}
  </g>`
}

function drawStunt([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    ${polygon(main, [200, 92], [18, 246], [110, 226])} ${polygon(main, [200, 92], [382, 246], [290, 226])}
    ${polygon(second, [200, 92], [110, 226], [152, 214])} ${polygon(second, [200, 92], [290, 226], [248, 214])}
    ${polygon(pale, [200, 92], [152, 214], [200, 240])} ${polygon(pale, [200, 92], [248, 214], [200, 240])}
    ${polygon(dark, [200, 92], [222, 134], [200, 152], [178, 134])}
    ${line(dark, 4, 'M18 246L200 90L382 246M200 92V240M128 154H272M152 214L172 116M248 214L228 116')}
  </g>`
}

function drawFoil([main, second, pale, dark]: Shades): Markup {
  const cells = 9
  const at = (radius: number, step: number): Point => {
    const angle = ((step / cells - 0.5) * 104 * Math.PI) / 180
    return [round(200 + radius * Math.sin(angle)), round(318 - radius * Math.cos(angle))]
  }
  const fills = [main, pale, second]
  const panels = Array.from({ length: cells }, (_, cell) => {
    const fill = fills[Math.abs(cell - 4) % fills.length]!
    const [start, bulge, end] = [at(214, cell), at(232, cell + 0.5), at(214, cell + 1)]
    return html`<path fill="${fill}" d="M${start.join(' ')}Q${bulge.join(' ')} ${end.join(' ')}L${at(128, cell + 1).join(' ')}L${at(128, cell).join(' ')}z" />
      <path fill="${dark}" d="M${start.join(' ')}Q${bulge.join(' ')} ${end.join(' ')}Q${at(204, cell + 0.5).join(' ')} ${start.join(' ')}" />`
  })
  const bridle = Array.from({ length: cells + 1 }, (_, step) => `M${at(128, step).join(' ')}L${step < 5 ? 178 : 222} 336`)
  return html`<path class="flying-line" d="${bridle.join('')}M178 336V400M222 336V400" />${panels}`
}

function drawRibbon([main, second, pale]: Shades): Markup {
  const path = 'M96 70C250 30 330 90 270 140S70 170 106 232S330 214 312 286S160 330 122 352'
  const ribbon = (color: string, dashes = 'none', offset = 0) =>
    html`<path d="${path}" fill="none" stroke="${color}" stroke-width="34" stroke-dasharray="${dashes}" stroke-dashoffset="${offset}" />`
  return html`${ribbon(main)} ${ribbon(second, '56 168')} ${ribbon(pale, '56 168', -112)}
    <circle cx="86" cy="73" r="11" fill="none" stroke="#c99a2e" stroke-width="6" />`
}

function drawWinder([main, second, pale, dark]: Shades): Markup {
  const turns = Array.from({ length: 7 }, (_, turn) => html`<circle cx="200" cy="190" r="${74 + turn * 6}" />`)
  return html`<path class="flying-line" d="M310 190C330 280 250 330 330 400" />
    <circle cx="200" cy="190" r="128" fill="none" stroke="${main}" stroke-width="20" />
    <circle cx="200" cy="190" r="92" fill="none" stroke="${second}" stroke-width="52" />
    <g fill="none" stroke="${pale}" stroke-width="2.5">${turns}</g>
    <circle cx="200" cy="190" r="62" fill="none" stroke="#dcb57c" stroke-width="16" />
    <circle cx="200" cy="190" r="139" fill="none" stroke="${dark}" stroke-width="3" />`
}

function polygon(fill: string, ...points: Point[]): Markup {
  return html`<path fill="${fill}" d="M${points.map((point) => point.join(' ')).join('L')}z" />`
}

function line(stroke: string, width: number, path: string): Markup {
  return html`<path fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${path}" />`
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}
