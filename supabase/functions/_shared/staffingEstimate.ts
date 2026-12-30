// Use the same format for browser validation, email and retry comparisons.
export function staffingEstimate(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 32 || /[\x00-\x1f\x7f]/.test(value)) return null
  const text = value.trim()
  if (!text) return ''
  const parts = text.split(/\s*[-–—]\s*/)
  if (parts.length > 2 || parts.some(part => !/^(?:[1-9]\d{0,4}|[1-9]\d?,\d{3})$/.test(part))) return null
  const numbers = parts.map(part => Number(part.replace(',', '')))
  if (numbers.length === 2 && numbers[0] > numbers[1]) return null
  return numbers.join('-')
}
