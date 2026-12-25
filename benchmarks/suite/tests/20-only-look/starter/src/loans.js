import { save, load } from "./store.js"

const MAX_BOOKS = 5

export function lend(memberId, bookId, today) {
  const data = load()
  const mine = data.loans.filter(l => l.member === memberId && !l.returned)
  if (mine.length > MAX_BOOKS) throw new Error("too many books")
  const taken = data.loans.some(l => l.book === bookId && !l.returned)
  if (taken) throw new Error("this book is lent already")
  data.loans.push({ member: memberId, book: bookId, since: today, returned: null })
  save(data)
}

export function giveBack(bookId, today) {
  const data = load()
  const loan = data.loans.find(l => l.book === bookId)
  if (!loan) throw new Error("this book is not lent")
  loan.returned = today
  save(data)
  return loan
}
