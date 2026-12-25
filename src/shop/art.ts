import { html, type Markup } from './html.ts'
import type { Product, Shades } from './products.ts'

/** Each drawing fills a square of 400 by 400 and stands on a line at 340. */
const DRAWINGS: Record<string, (shades: Shades) => Markup> = {
  'house-blend': (shades) => drawPacket(shades, drawBean(200, 226, 1)),
  'estate-peaberry': (shades) => drawPacket(shades, html`${drawBean(174, 226, 0.72)} ${drawBean(226, 226, 0.72)}`),
  'coorg-robusta': (shades) => drawPacket(shades, line(shades[3], 7, 'M206 194L184 230H214L194 262')),
  'monsoon-malabar': (shades) => drawPacket(shades, line(shades[3], 6, 'M168 204L158 232M200 204L190 232M232 204L222 232M184 226L174 254M216 226L206 254')),
  'cold-brew-bags': drawBottle,
  'two-cup-filter': drawFilter,
  'davara-set': (shades) => html`${drawSteam()} ${drawTumbler(shades)} ${drawDavara(shades)}`,
  'powder-tin': drawTin,
}

export function drawProduct({ id, wall }: Product, shades: Shades, label?: string): Markup {
  const role = label ? html`role="img" aria-label="${label}"` : html`aria-hidden="true"`
  return html`<div class="picture wall-${wall}">
    <svg viewBox="0 0 400 400" ${role}>
      <path class="counter" d="M0 326H400V400H0z" />
      <g class="item">${DRAWINGS[id]?.(shades)}</g>
    </svg>
  </div>`
}

/** Pouring from a height cools the coffee and makes the froth. */
export function drawHero(): Markup {
  const brass: Shades = ['#e2a82b', '#b67a14', '#fbe39c', '#2b1712']
  const steel: Shades = ['#c3ced1', '#93a5ab', '#f4f8f8', '#2b1712']
  return html`<svg class="hero-art" viewBox="0 0 800 600" aria-hidden="true">
    <path class="hill-far" d="M-2400 470H-200C0 470 90 330 250 330S470 420 560 400S760 300 900 300S1300 470 1500 470H3200V900H-2400z" />
    <path class="hill" d="M-2400 520H-300C-60 520 40 420 200 430S420 500 600 480S860 430 1000 450S1300 520 1500 520H3200V900H-2400z" />
    <path class="hero-counter" d="M-2400 530H3200V900H-2400z" />
    <path class="ropes" d="M110 64V-400M330 64V-400" />
    <rect x="50" y="64" width="340" height="104" fill="#0b6b47" stroke="#2b1712" stroke-width="4" />
    <text class="sign" x="220" y="132" lang="kn">ಫಿಲ್ಟರ್ ಕಾಫಿ</text>
    <g transform="translate(74 225.6) scale(.91)">${DRAWINGS['two-cup-filter']!(brass)}</g>
    <g transform="translate(545 269) scale(.78)">${DRAWINGS['house-blend']!(['#c8322b', '#ffc421', '#fff6e6', '#2b1712'])}</g>
    <path fill="none" stroke="#7a4426" stroke-width="15" stroke-linecap="round" d="M566 152C520 176 500 260 500 470" />
    <g transform="translate(640 128) rotate(-112) scale(.72) translate(-200 -205)">${drawTumbler(steel)}</g>
    <g transform="translate(330 241) scale(.85)">${drawDavara(steel)}</g>
  </svg>`
}

export function drawMark(): Markup {
  return html`<svg class="mark" viewBox="0 0 32 32" aria-hidden="true">
    <path fill="#0b6b47" d="M9 3H23L21.4 20H10.6z" /><path fill="#ee6c95" d="M9 3H23L22.6 8H9.4z" /><path fill="#ffc421" d="M3 18H29L25.5 29H6.5z" />
  </svg>`
}

function drawPacket([main, second, pale, dark]: Shades, emblem: Markup): Markup {
  return html`<g>
    <path fill="${main}" d="M116 92H284L298 330Q200 348 102 330z" />
    <path fill="${pale}" d="M111 176H289L293.700 256H106.300z" />
    <path fill="${second}" d="M106.300 256H293.700L295.800 292H104.200z" />
    ${emblem}
    <path fill="${dark}" d="M112 62H288V96H112z" />
    ${line(pale, 2.5, 'M124 79H276')}
    <circle cx="200" cy="134" r="9" fill="none" stroke="${dark}" stroke-width="3.5" />
  </g>`
}

function drawBean(x: number, y: number, size: number): Markup {
  return html`<g transform="translate(${x} ${y}) rotate(28) scale(${size})">
    <ellipse rx="22" ry="31" fill="#5b2f1c" /><path fill="none" stroke="#fff6e6" stroke-width="4" stroke-linecap="round" d="M2 -24C-12 -8 12 8 -2 24" />
  </g>`
}

function drawBottle([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    <path fill="${pale}" d="M172 84V118C140 130 122 152 122 186V322Q122 338 138 338H262Q278 338 278 322V186C278 152 260 130 228 118V84z" />
    <path fill="${main}" d="M122 186V322Q122 338 138 338H262Q278 338 278 322V186Q238 200 200 186T122 186z" />
    ${line(dark, 2.5, 'M208 84C214 130 190 160 200 206')}
    <path fill="${second}" d="M176 206H224L230 280H170z" />
    ${line(dark, 3, 'M176 206H224')}
    <path fill="${dark}" d="M164 54H236V86H164z" />
  </g>`
}

function drawFilter([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    <circle cx="200" cy="66" r="12" fill="${second}" />
    <path fill="${second}" d="M132 96Q200 60 268 96z" />
    <path fill="${main}" d="M136 104H264V208H136z" /><path fill="${main}" d="M126 216H274V334H126z" />
    <path fill="${pale}" d="M152 112H168V204H152zM142 226H158V326H142z" />
    <path fill="${second}" d="M240 112H264V208H240zM248 226H274V334H248z" />
    <path fill="${dark}" d="M126 94H274V104H126zM118 206H282V218H118zM120 330H280V340H120z" />
  </g>`
}

function drawTumbler([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    <path fill="#fdeedd" d="M142 112Q152 84 176 94Q198 72 222 92Q250 82 258 112z" />
    <path fill="${main}" d="M138 112H262L248 306H152z" />
    <path fill="${pale}" d="M154 124H170L177 296H166z" /><path fill="${second}" d="M240 124H261L248 306H228z" />
    <path fill="${dark}" d="M130 106H270V117H130z" />
  </g>`
}

function drawDavara([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    <path fill="${main}" d="M94 268H306L284 336H116z" />
    <path fill="${pale}" d="M112 280H128L140 326H127z" /><path fill="${second}" d="M276 280H302L284 336H256z" />
    <path fill="${dark}" d="M84 262H316V273H84z" />
  </g>`
}

function drawSteam(): Markup {
  return html`<path class="steam" d="M172 74C160 58 184 46 172 28M202 66C190 50 214 38 202 20M232 74C220 58 244 46 232 28" />`
}

function drawTin([main, second, pale, dark]: Shades): Markup {
  return html`<g>
    <path fill="${main}" d="M118 122H282V338H118z" />
    <path fill="${pale}" d="M118 176H282V270H118z" />
    <path fill="${second}" d="M118 270H282V282H118zM118 164H282V176H118z" />
    ${drawBean(200, 223, 0.95)}
    <path fill="${second}" d="M108 82H292V122H108z" /><path fill="${dark}" d="M108 114H292V124H108zM114 332H286V340H114z" />
  </g>`
}

function line(stroke: string, width: number, path: string): Markup {
  return html`<path fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${path}" />`
}
