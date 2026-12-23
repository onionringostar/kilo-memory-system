import { load } from "./store.js"
import { daysBetween } from "./fees.js"

// members with books that are due within the next 3 days
export function remindersFor(today) {
  const { loans, members, books } = load()
  const letters = []
  for (var i = 0; i < loans.length; i++) {
    const loan = loans[i]
    if (loan.returned) continue
    const left = 21 - daysBetween(loan.since, today)
    if (left < 0 || left > 3) continue
    const member = members.find(m => m.id === loan.member)
    const book = books.find(b => b.id === loan.book)
    letters.push({ to: member.email, text: `Dear ${member.name}, please bring back "${book.title}" in ${left} days.` })
  }
  return letters
}

export function send(letters, mail) {
  letters.forEach(async l => { await mail(l.to, l.text) })
  return letters.length + " reminders sent"
}
