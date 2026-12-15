# A platform admin's AI app can reach the platform's own pages, and nothing more

- A platform admin's access token (Pepper page, Connect) now passes the checks on the platform's own pages, such as the Backlog board, when Pepper's tools ask for them. Taking someone off the platform admins stops their tokens on the next request.
- Everything else such a token does is as its person's own role in its restaurant group: it doesn't get a platform admin's full access to every module, every role check or the views across every group (such as the issue log's All restaurant groups). A platform admin signed in to Macaroonie keeps all of that.
