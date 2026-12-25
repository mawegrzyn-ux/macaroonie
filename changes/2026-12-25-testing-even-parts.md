# The checks on a pull request end sooner

- The API tests run in four parts side by side, and a check is as long as its longest part. The test files are now shared out by how long they take, so the four parts end close together. Before, one took 30 minutes and another 11.
- The weekly tests at risky hours use the same shares.
- The machine time paid for is about the same: this makes the wait shorter, not the bill.
