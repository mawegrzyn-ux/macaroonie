# The automatic checks can run on a PC of our own

- The longest part of every check, the API tests, can now run on a spare PC in place of GitHub's machines, which are charged by the minute once the code is private. A setting on GitHub switches it on and off, and without it everything runs as before.
- The deploy stays on GitHub's machines, so the PC never holds the live server's key.
- A setup script prepares the PC, and stops if the code is still public. The steps are in docs/CHECKS_PC.md.
