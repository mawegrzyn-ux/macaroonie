# Ready to make the code private

- The deploy now signs in to GitHub for the moment it fetches the new code, with a pass that only reads and stops working when the deploy ends. Before, it relied on the code being public. Nothing changes on the site.
- Each change is checked once, on its pull request, and not a second time after it is merged. The whole of main is checked every Sunday morning, or at any time with Run workflow on GitHub.
- The tests at risky hours (the fake clock) run every Sunday instead of every night.
- On Platform, Services, the card "Tests last night" is now "Scheduled tests": the simulator every night, CI and the fake clock every week. The Monday mail says the same.
- A test counts as flaky on main only when it failed and passed within two days: a week between two runs is time enough for a real fix.
