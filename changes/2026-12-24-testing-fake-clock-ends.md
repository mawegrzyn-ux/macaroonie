# The nightly fake clock run finishes again

- Since 23 December one part of the nightly run at risky hours never finished, at every hour it tries. One test waits for the database to notice a deadlock, and with the clock moved the database's own timers never went off. They do now.
- A test file that takes over 15 minutes is stopped and named as failed, and the rest still run. Before, it used up the whole job and hid every test after it.
- One recipe cost test failed at 23:30 on a summer evening because it asked for yesterday's date. The report it checks was right.
