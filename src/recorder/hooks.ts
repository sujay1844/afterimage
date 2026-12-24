/** Runs afterSet whenever JavaScript assigns the property. Returns a function that removes the hook. */
export function hookSetter<T extends object>(prototype: T, key: keyof T, afterSet: (target: T) => void): () => void {
  const original = Object.getOwnPropertyDescriptor(prototype, key)
  if (!original?.set) return () => {}

  Object.defineProperty(prototype, key, {
    ...original,
    set(value) {
      original.set!.call(this, value)
      afterSet(this)
    },
  })
  return () => Object.defineProperty(prototype, key, original)
}

type MethodKey<T> = { [Key in keyof T]: T[Key] extends (...args: never[]) => unknown ? Key : never }[keyof T]

/** Replaces a method with a wrapper around it. Returns a function that puts the original back. */
export function hookMethod<T extends object, Key extends MethodKey<T>>(
  owner: T,
  key: Key,
  wrap: (original: T[Key]) => T[Key],
): () => void {
  const original = owner[key]
  if (!original) return () => {}

  owner[key] = wrap(original)
  return () => {
    owner[key] = original
  }
}
