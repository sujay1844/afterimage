/**
 * Splits a stylesheet into its top-level rules, like cssRules does, without understanding what they mean.
 * That is enough to insert and delete rules by index outside a browser.
 */
export function splitRules(css: string): string[] {
  const rules: string[] = []
  let start = 0
  let depth = 0
  /** Whether there has been nothing but space and comments since the last rule. */
  let isBlank = true

  const finish = (end: number) => {
    const rule = css.slice(start, end).trim()
    if (rule && !rule.startsWith('@charset')) rules.push(rule)
    start = end
    isBlank = true
  }

  for (let i = 0; i < css.length; i++) {
    const char = css[i]!
    if (char === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      i = end === -1 ? css.length : end + 1
      if (isBlank) start = i + 1
      continue
    }
    if (char.trim()) isBlank = false
    if (char === '\\') i++
    else if (char === '"' || char === "'") i = skipString(css, i)
    else if (char === '(' && /url$/i.test(css.slice(i - 3, i))) i = skipUrl(css, i)
    else if (char === '{') depth++
    else if (char === '}') {
      depth = Math.max(0, depth - 1)
      if (depth === 0) finish(i + 1)
    } else if (char === ';' && depth === 0) finish(i + 1)
  }
  finish(css.length)
  return rules
}

function skipString(css: string, start: number): number {
  for (let i = start + 1; i < css.length; i++) {
    if (css[i] === '\\') i++
    else if (css[i] === css[start]) return i
  }
  return css.length
}

/** Unquoted URLs may contain characters that mean something elsewhere, such as the semicolon in data URLs. */
function skipUrl(css: string, start: number): number {
  for (let i = start + 1; i < css.length; i++) {
    if (css[i] === '\\') i++
    else if (css[i] === '"' || css[i] === "'") i = skipString(css, i)
    else if (css[i] === ')') return i
  }
  return css.length
}
