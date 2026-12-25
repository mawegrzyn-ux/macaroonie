# Pepper's evaluation tests take a quarter of the time

- Each of Pepper's 119 evaluation tests starts with a clean made-up restaurant. It used to be built from nothing every time. Now it is built once and each test starts from an exact copy.
- Every check of a change uses about 13 fewer minutes of GitHub's machines, and ends a little sooner.
- The same tests run and check the same things. A new test compares every row of the copy with the restaurant it was made from.
