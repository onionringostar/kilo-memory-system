// how many lines the text has (a line break at the very end does not start a new line)
export default function lines(text) {
  return text === "" ? 0 : text.replace(/\n$/, "").split("\n").length
}
