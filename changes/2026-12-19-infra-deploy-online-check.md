# Deploys finish again after the restart changes

- The first deploy after the restart changes stopped at its last check, the one that every API worker is online, although the API had already been updated and was answering. Nothing was down. The check now runs from its own small file, so the deploy finishes and saves the API's settings for a restart of the server.
- A new test reads the deploy's script the way GitHub's SSH step runs it, so this kind of mistake fails the pull request's checks instead of the deploy.
- No migration.
