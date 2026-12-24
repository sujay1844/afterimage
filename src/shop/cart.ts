import { findColour, findProduct } from './products.ts'

export type Line = { productId: string; colour: string; quantity: number }
export type Cart = { lines: Line[]; giftWrap: boolean; discountCode: string | null }
export type Delivery = keyof typeof DELIVERIES
export type Totals = { subtotal: number; discount: number; wrap: number; delivery: number; total: number }

export const MAX_QUANTITY = 12
export const WRAP_PRICE = 4.5
export const DELIVERIES = {
  standard: { name: 'Standard', detail: 'Three to five working days', price: 4.9 },
  express: { name: 'Express', detail: 'Tomorrow, if you order before two', price: 12.5 },
  collect: { name: 'Collect from the shed', detail: 'Thursday to Saturday, ten to five', price: 0 },
}

const DISCOUNTS: Record<string, number> = { WELCOME10: 0.1 }
const STORAGE_KEY = 'shop:cart'
const EMPTY: Cart = { lines: [], giftWrap: false, discountCode: null }

const listeners = new Set<() => void>()
let cart = load()

window.addEventListener('storage', ({ key }) => {
  if (key !== STORAGE_KEY) return
  cart = load()
  listeners.forEach((listener) => listener())
})

export function getCart(): Cart {
  return cart
}

export function updateCart(changes: Partial<Cart>): void {
  cart = { ...cart, ...changes }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cart))
  listeners.forEach((listener) => listener())
}

export function emptyCart(): void {
  updateCart(EMPTY)
}

export function onCartChange(listener: () => void): void {
  listeners.add(listener)
}

export function keyOf({ productId, colour }: Line): string {
  return `${productId}/${colour}`
}

export function nameOf({ productId, colour }: Line): string {
  return `${findProduct(productId)!.name}, ${colour}`
}

export function withAdded(lines: Line[], added: Line): Line[] {
  const existing = lines.find((line) => keyOf(line) === keyOf(added))
  if (!existing) return [...lines, added]
  return withQuantity(lines, keyOf(added), Math.min(existing.quantity + added.quantity, MAX_QUANTITY))
}

export function withQuantity(lines: Line[], key: string, quantity: number): Line[] {
  return lines.map((line) => (keyOf(line) === key ? { ...line, quantity } : line))
}

export function countItems({ lines }: Pick<Cart, 'lines'>): number {
  return lines.reduce((sum, { quantity }) => sum + quantity, 0)
}

export function priceOf({ productId, quantity }: Line): number {
  return findProduct(productId)!.price * quantity
}

export function isDiscountCode(code: string): boolean {
  return Object.hasOwn(DISCOUNTS, code)
}

export function totalsOf({ lines, giftWrap, discountCode }: Cart, method?: Delivery): Totals {
  const subtotal = lines.reduce((sum, line) => sum + priceOf(line), 0)
  const discount = toCents(subtotal * (DISCOUNTS[discountCode ?? ''] ?? 0))
  const wrap = giftWrap ? WRAP_PRICE : 0
  const delivery = method ? DELIVERIES[method].price : 0
  return { subtotal, discount, wrap, delivery, total: toCents(subtotal - discount + wrap + delivery) }
}

export function formatPrice(price: number): string {
  return `€${price.toFixed(2)}`
}

function toCents(price: number): number {
  return Math.round(price * 100) / 100
}

function load(): Cart {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (!stored) return EMPTY
  const saved = { ...EMPTY, ...(JSON.parse(stored) as Partial<Cart>) }
  return { ...saved, lines: saved.lines.filter(({ productId, colour }) => findColour(productId, colour)) }
}
