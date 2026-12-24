/* The moved clock of a fake-clock run's Postgres (fake-clock-run.sh, LD_PRELOAD): the real
 * clock plus CLOCK_SHIFT seconds, always. Not libfaketime: while a process waits (epoll_wait,
 * poll, a sleep) libfaketime hands out the real time, and Postgres reads the clock in its
 * alarm's handler during such a wait. It then took every timer as weeks away and set it again,
 * so a deadlock, a lock_timeout or a statement_timeout never ended and the test waited for good.
 * CLOCK_MONOTONIC is left as it is. */
#define _GNU_SOURCE
#include <stdlib.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static long shift;
/* Read as the library loads: getenv() has no place in a signal handler. */
__attribute__((constructor)) static void read_shift(void) {
  const char *s = getenv("CLOCK_SHIFT");
  shift = s ? atol(s) : 0;
}

int clock_gettime(clockid_t id, struct timespec *t) {
  int r = syscall(SYS_clock_gettime, id, t);
  if (r == 0 && (id == CLOCK_REALTIME || id == CLOCK_REALTIME_COARSE)) t->tv_sec += shift;
  return r;
}

int gettimeofday(struct timeval *restrict tv, void *restrict tz) {
  int r = syscall(SYS_gettimeofday, tv, tz);
  if (r == 0 && tv) tv->tv_sec += shift;
  return r;
}

time_t time(time_t *out) {
  struct timespec t;
  clock_gettime(CLOCK_REALTIME, &t);
  if (out) *out = t.tv_sec;
  return t.tv_sec;
}
