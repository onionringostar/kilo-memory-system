# sheetcalc - to do

Reported by people who use sheetcalc. Items 1-3 are bugs, items 4-5 are new features.

## 1. Bug: formulas do the maths in the wrong order
`=1+2*3` shows 9, it should be 7. Multiplication and division must come before
addition and subtraction, like on a calculator. Minus signs in front of a number,
a cell or brackets don't work at all: `=-A1`, `=2*-3` and `=-(1+2)` all give #ERROR!.

## 2. Bug: changing a cell doesn't update the cells that use it
Put 1 in A1 and `=A1+1` in B1: B1 shows 2. Now change A1 to 5: B1 still shows 2.
Every cell that depends on a changed cell, directly or through other cells, must
show the new result. Big sheets must stay fast.

## 3. Bug: saving and loading CSV files breaks text
A cell with a comma in it (`Smith, John`) becomes two cells after saving and
loading. Text with double quotes or a line break in it is broken too. CSV files
saved by Excel (Windows line endings, quoted fields) don't load correctly.
Use normal CSV rules: a field with a comma, a double quote or a line break is
written inside double quotes, and a double quote inside it is written twice.

## 4. Feature: functions
Formulas need SUM, MIN, MAX, AVERAGE and COUNT. They take ranges and single values,
in any mix: `=SUM(A1:A10)`, `=MAX(A1:C3)`, `=SUM(A1, 5, B1:B3)`, `=SUM(1, MAX(2, 3)) * 2`.
- A range is the rectangle between two corners, in either order (`B3:A1` is the same as `A1:B3`).
- Empty cells and text cells inside a range are skipped (COUNT counts only numbers).
- Function names work in any case (`sum` = `SUM`). An unknown function gives `#NAME?`.
- AVERAGE with no numbers gives `#DIV/0!`. MIN and MAX with no numbers give 0.

## 5. Feature: clear errors instead of crashes and nonsense
- Dividing by zero (or by an empty cell) gives `#DIV/0!` (today it shows Infinity).
- Text used in maths (`=A1*2` when A1 holds text) gives `#VALUE!`.
- A reference outside A1:Z999, like `=A0` or `=A1000`, gives `#REF!`.
- A circular reference (a cell that uses itself, directly or through other cells)
  gives `#CYCLE!` in every cell of the loop, and in every cell that uses one of them.
  Today the program crashes. When the loop is broken, the cells show normal results again.
- An error spreads: a formula that uses a cell with an error gives that error
  (if there are several, the first one from the left).
- `get` and the command line never crash on any of these.
