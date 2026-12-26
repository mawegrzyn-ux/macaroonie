# The automatic checks on a PC of our own

Every pull request is checked on GitHub's machines. That is free while the repository is public
and charged by the minute once it is private. Nine tenths of the time is the API tests
(`api-tests` in `.github/workflows/ci.yml`: four parts and the cross-tenant sweep), so those can
run on a spare PC instead. The rest stays on GitHub's machines.

| Runs on | What |
|---|---|
| The PC | The API tests: no secret, a read-only token, databases that are thrown away |
| GitHub's machines | The short checks, the builds, the weekly fake clock run, the phone apps, and the **deploy**, which holds the live server's key |

What it costs (26 Dec 2026, December's pace, about 300 checks a month): $130 a month with
everything on GitHub's machines, $15 with the API tests on the PC, both after GitHub's $12 a month
allowance, and the PC's electricity on top. GitHub planned a small charge for using your own
machine in 2026 and postponed it.

## Two rules

1. **The repository is private before the PC is connected, and stays private while it is.** Anyone
   can open a pull request on a public repository, and its checks could then run any program on
   the PC. To make the repository public again, take the PC off first. The setup script refuses a
   public repository, and the workflow sends nothing to the PC while it is public; the second is a
   help and not a lock, because a pull request can change the workflow.
2. **Nothing personal on the PC, and never the live server.** Whoever can push to the repository
   can run programs on it. The tests also empty databases and use the whole processor.

## What the PC needs

Ubuntu 24.04, an Intel or AMD processor, 4 GB of memory (8 or more is better), 30 GB of disk free
(an SSD), a cable to the internet, and to stay on. Each test job at once takes about one and a
half processor threads and 1.5 GB of memory. A check has five jobs:

| Processor threads | Memory | Jobs at once | One check takes about |
|---|---|---|---|
| 4 | 8 GB | 2 | 40 minutes |
| 8 or more | 16 GB | 5 | 20 minutes |

These times are worked out from GitHub's machines, not measured on a PC. Two pull requests at once
wait for each other: 23 December, with 89 checks, would not have fitted in a day.

## Setting it up

1. **Make the repository private** (Settings, General, Change visibility), run the last deploy
   again and read its log: it proves the deploy can still sign in (outstanding 778).
2. **Put Ubuntu on the PC.** This erases it. On another computer download Ubuntu Desktop 24.04 LTS
   from ubuntu.com and put it on a USB stick of 8 GB or more with balenaEtcher or Rufus. Start the
   PC from the stick and choose to erase the disk and install. In the PC's BIOS, switch on
   starting again after a power cut if it has the choice.
3. **Copy `scripts/checks-pc/setup.sh` to the PC**, open a terminal in that folder and run
   `bash setup.sh --check`. It changes nothing, and says whether the PC is fit and how many jobs
   it can run.
4. **Connect it:** `sudo bash setup.sh`. It asks for a token: on GitHub, the repository's
   Settings, Actions, Runners, New self-hosted runner, Linux, the code after `--token`. It works
   for an hour. Never paste it into a chat. Open GitHub in a private window on this PC and close
   it after, so the PC stays signed in to nothing.
5. **Send the checks there:** Settings, Secrets and variables, Actions, Variables, New repository
   variable, name `CHECKS_RUNNER`, value `checks-pc`. The next check uses the PC.

## Day to day

- **The PC is off or broken:** its jobs wait (GitHub gives up after a day). Delete the variable
  `CHECKS_RUNNER`, then cancel the waiting run and run it again: it goes to GitHub's machines.
- **It looks after itself:** GitHub's runner program updates itself, Ubuntu installs its security
  updates, and old test databases are cleared every hour.
- **More memory or a better processor:** run `sudo bash setup.sh` again.
- **Taking it off:** delete the variable, then `sudo bash setup.sh --remove`.

## How the jobs share one computer

The jobs run side by side as the user `checks`, so nothing in `api-tests` is fixed: Postgres and
Redis take free ports (`job.services.<name>.ports`), and uploads, private files and `TMPDIR` are in
the job's own `$RUNNER_TEMP`, which the runner empties. The services answer on 127.0.0.1 only
(`/etc/docker/daemon.json`). `scripts/testing/test/checks-pc.test.mjs` fails when a job with a
secret, or one with a fixed port or `/tmp`, could go to the PC.
