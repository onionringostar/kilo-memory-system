import { load } from "./store.js"

// books whose title or author contains all the words
export function search(text) {
  const words = text.toLowerCase().split(" ")
  return load().books.filter(b => words.some(w => (b.title + " " + b.author).toLowerCase().includes(w)))
}

// the most lent books first
export function popular(count) {
  const { books, loans } = load()
  const times = id => loans.filter(l => l.book === id).length
  return books.sort((a, b) => times(b.id) - times(a.id)).slice(0, count)
}
