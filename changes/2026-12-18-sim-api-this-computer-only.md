# Developers: the simulator's APIs answer on this computer only

- The APIs the simulator starts (`sim/scripts/local-api.sh` and `stack.sh`) take the test sign-in, and until now they answered on every address of the computer, so someone on the same Wi-Fi or container network could sign in to them as the platform admin while they ran. They now listen on 127.0.0.1 only, as a stack's Redis and Postgres already did. Point a run at `http://127.0.0.1:<port>`, as before.
- The API has a new optional setting, `HOST`: the address it listens on. Unset, it listens on every interface as before, so the server needs no change (nginx reaches it on 127.0.0.1). It takes an IP address or `localhost`; anything else, such as a machine name, stops the API at start with the reason.
- No migration.
