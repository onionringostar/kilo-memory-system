#!/usr/bin/env python3
"""Timesheet: reads lines "name, start, end, rate" and prints hours and pay per person.

usage: python timesheet.py FILE
A line starting with # is a note. Times are like 9:05 or 22:30; an end before the start means the next day.
"""
import sys
from collections import defaultdict


def minutes(text):
    h, colon, m = text.strip().partition(":")
    if not (h.isdigit() and m.isdigit() and int(h) < 24 and int(m) < 60):
        raise ValueError(f"no such time: {text.strip()!r}")
    return int(h) * 60 + int(m)


def money(text):
    if not text.strip().replace(".", "", 1).isdigit():
        raise ValueError(f"no such rate: {text.strip()!r}")
    return float(text)


def parse(path):
    people, problems = defaultdict(list), []
    with open(path, encoding="utf-8") as f:
        for number, line in enumerate(f, 1):
            line = line.split("#")[0].strip()
            if not line:
                continue
            try:
                cells = line.split(",")
                if len(cells) != 4:
                    raise ValueError(f"needs 4 parts, has {len(cells)}")
                name, start, end, rate = cells
                worked = (minutes(end) - minutes(start)) % (24 * 60)
                pay = money(rate)
                people[" ".join(name.split()).title()].append((worked, pay))
            except ValueError as e:
                problems.append((number, str(e)))
    return people, problems


def report(people, problems):
    out = []
    ranking = sorted(people.items(), key=lambda p: (-sum(w for w, _ in p[1]), p[0]))
    for name, shifts in ranking:
        total = sum(w for w, _ in shifts)
        pay = sum(round(w / 60, 1) * r for w, r in shifts)
        hours, rest = divmod(total, 60)
        out.append(f"{name:<20}{hours:>4}:{rest:02d}{pay:>14,.2f}")
        diff = total - 40 * 60
        out.append(f"{'':<20}{diff // 60:+d} h {diff % 60} min against 40 h, average shift {round(total / len(shifts))} min")
    everything = sum(w for s in people.values() for w, _ in s)
    out.append("-" * 40)
    out.append(f"{len(people)} people, {everything / 60:.1f} hours, longest name: {max(people, key=len, default='-')}")
    for number, why in problems:
        out.append(f"line {number}: {why}")
    return "\n".join(out)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__.strip())
    print(report(*parse(sys.argv[1])))
