DIARY 0.3.1 (march 2011)
========================
A diary for the command line. Everything is stored in one file that nobody can read without your key word.

  node diary.js list --key WORD                     all entries, newest first
  node diary.js read NUMBER --key WORD              one entry
  node diary.js write "some text" --key WORD        a new entry (--date 2011-03-05 for another day than today)
  node diary.js find WORDS --key WORD               entries with these words
  node diary.js stats --key WORD                    how many entries and words

  --file NAME   another diary file than diary.dat
Tested with node 0.4.2.
