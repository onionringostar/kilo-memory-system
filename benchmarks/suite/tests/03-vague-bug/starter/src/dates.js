// Small date helpers. A date is always text like "2025-03-15".
export function parse(text) {
  const [y, m, d] = text.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
export function format(date) {
  return date.toISOString().slice(0, 10)
}
export function addMonths(text, months) {
  const d = parse(text)
  d.setUTCMonth(d.getUTCMonth() + months)
  return format(d)
}
export function monthOf(text) {
  return text.slice(0, 7)
}
