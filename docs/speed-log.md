# Speed log

How long HYPERSPACE takes to open, so each change can be compared with the last. Times are the middle of several runs.

| Date | Version | Test PC | Page loaded: before | after | What changed |
| --- | --- | --- | --- | --- | --- |
| 2027-01-01 | 0.55.2 + this change | Linux cloud box, 4 cores, no graphics chip (5 runs each) | 1.86 s | 1.14 s | The moving background starts after loading, module scripts are fetched side by side |
| 2027-01-01 | 0.55.2 + this change | The same box held to 1 core, as a slow PC (4 runs each) | 5.31 s | 3.05 s | Same |

Processor use with the window open and nothing happening, on a PC with no graphics acceleration: 108% of one core before,
7% after (AUTO now calms the looks there; EXTRA still forces them).

Not measured yet: a real everyday PC, and a PC with working graphics acceleration.
