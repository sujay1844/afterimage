/** Runs afterSet whenever JavaScript assigns the property. Returns a function that removes the hook. */
export function hookSetter<T extends object>(prototype: T, key: keyof T, afterSet: (target: T) => void): () => void {
  const original = Object.getOwnPropertyDescriptor(prototype, key)
  if (!original?.set) return () => {}

  let isActive = true
  const set = function (this: T, value: unknown) {
    original.set!.call(this, value)
    if (isActive) afterSet(this)
  }
  Object.defineProperty(prototype, key, { ...original, set })
  return () => {
    isActive = false
    if (Object.getOwnPropertyDescriptor(prototype, key)?.set === set) Object.defineProperty(prototype, key, original)
  }
}

type MethodKey<T> = { [Key in keyof T]: T[Key] extends (...args: never[]) => unknown ? Key : never }[keyof T]

/**
 * Replaces a method with a wrapper around it. Returns a function that puts the original back.
 *
 * If someone else has wrapped our wrapper since then, it stays in place and does nothing.
 */
export function hookMethod<T extends object, Key extends MethodKey<T>>(
  owner: T,
  key: Key,
  wrap: (original: T[Key]) => T[Key],
): () => void {
  const original = owner[key] as ((...args: unknown[]) => unknown) | undefined
  if (!original) return () => {}

  const isInherited = !Object.hasOwn(owner, key)
  const hooked = wrap(original as T[Key]) as typeof original
  let isActive = true
  const wrapper = function (this: unknown, ...args: unknown[]) {
    return (isActive ? hooked : original).apply(this, args)
  } as T[Key]
  owner[key] = wrapper
  return () => {
    isActive = false
    if (owner[key] !== wrapper) return
    if (isInherited) delete owner[key]
    else owner[key] = original as T[Key]
  }
}

/** Runs after whenever the method has been called. Returns a function that removes the hook. */
export function hookAfter<T extends object>(owner: T, key: MethodKey<T>, after: (target: T) => void): () => void {
  return hookMethod(owner, key, (original) =>
    function (this: T, ...args: unknown[]) {
      const result = (original as (...args: unknown[]) => unknown).apply(this, args)
      after(this)
      return result
    } as T[typeof key],
  )
}
