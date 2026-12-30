# What keeps a registration read-only

The read-only database principal you create is the guarantee. A registration on a login that can
write is not read-only, whatever the reject list does. A **guarantee** holds whatever SQL the agent
sends; a **heuristic** holds only until the agent's SQL undoes or evades it.

| Control | Label |
| --- | --- |
| Read-only principal (a login or Entra identity with read grants only) | guarantee (you create it) |
| Request timeout & per-call wall-clock budget | guarantee |
| Streaming row cap and result-size bound with prompt cancel | guarantee |
| Server identity check (`expect`) in the first batch | guarantee |
| Transaction check after each call (`@@TRANCOUNT > 0` discards connection) & rollback guard before each call | guarantee |
| Discard the connection after a timeout, cancel, or error | guarantee |
| `SET XACT_ABORT ON`, pinned `READ COMMITTED`, `SET LOCK_TIMEOUT`, `SET DEADLOCK_PRIORITY`, `OPTION (MAXDOP, MAX_GRANT_PERCENT)` | heuristic |
| Single-statement reject list | heuristic |

## The executor

Each call takes a connection from the process's pools and runs, in order:

1. One batch: `IF @@TRANCOUNT > 0 ROLLBACK`, `SET IMPLICIT_TRANSACTIONS OFF`, `SET XACT_ABORT ON`,
   `SET TRANSACTION ISOLATION LEVEL READ COMMITTED`, `SET LOCK_TIMEOUT <lockTimeoutMs>` and
   `SET DEADLOCK_PRIORITY <deadlockPriority>`, a check that the session is signed in as its own
   login that refuses one that is not with `identity-drift`, and, when the environment sets
   `expect`, a check of `@@SERVERNAME` and `SERVERPROPERTY('EngineEdition')` that refuses a
   different server with `refused-identity` before the statement is sent. It runs as a plain
   batch, because SQL Server restores a `SET` made inside `sp_executesql` when that batch returns.
2. The statement, in autocommit: no transaction is opened around it. On `query`, when the
   environment sets `limits.maxDop` or `limits.maxGrantPercent`, the server appends
   `OPTION (MAXDOP n, MAX_GRANT_PERCENT = p)` on a line of its own, after any trailing semicolon
   or comment, once the reject list has accepted the statement.
3. `SELECT @@TRANCOUNT`. Above 0, the connection is closed, never reused.

Each call has one time budget, `limits.wallClockMs` (left out, `requestTimeoutMs` plus
`connection.connectTimeoutMs`), that starts when the call arrives and covers the wait for a
connection, resolving its credentials, the connect and the request. The request's own timer is the
smaller of `requestTimeoutMs` and the budget left, and cancels the running request when it fires.
A call that outruns its budget fails with `busy` (still waiting for a connection) or `timeout`,
naming the phase. A `write` takes `requestTimeoutMs`, `lockTimeoutMs` and `wallClockMs` from
`write.limits` where it sets them.
The row cap counts rows as they stream: the first row past `rowCap` cancels the request, and the
call returns the rows it kept with `truncated: true` and `truncatedBy: "rows"`. A `query` result
is also bounded in size: the row that would take its JSON text past `limits.maxResultChars`
cancels the request, and the call returns the rows before it with `truncatedBy: "chars"`. The
default bound is `MAX_RESULT_CHARS`, the size above which Claude Code saves a tool result to a
file; raise it for a consumer that wants wider results whole. After a timeout, a cancel, an
error or a truncated result, the connection is closed. The defaults for `requestTimeoutMs`,
`lockTimeoutMs` and `rowCap` come from a measurement against a local container with a concurrent
writer: [read-safety-measurement.md](read-safety-measurement.md) holds the
results, the chosen row of every default and how to rerun `scripts/measure-read-safety.mjs`, and
`describe_environments` returns the values in force.

One process holds one pool for each environment and principal it serves, created on first use.
A pool holds at most `connection.poolMax` connections (default `POOL_MAX`), each opened to one
database of the allow-list; when every connection is in use, calls wait in arrival order, each
until its own budget ends, and `limits.maxQueue` caps how many may wait. A connection closes
after `connection.idleTimeoutMs` idle (default `IDLE_TIMEOUT_MS`), and one older than
`connection.maxLifetimeMs` (default `MAX_LIFETIME_MS`) closes when it is next checked out or
returned; no timer ever opens one. A connection returns to its pool only after a clean call. The
config's top-level `limits` adds two optional caps across environments, off when unset:
`limits.maxPools`, the most pools holding connections at once, and `limits.maxInFlightPerHost`,
the most calls in flight to one server and port. An environment's own `limits.maxInFlight`
replaces `limits.maxInFlightPerHost` for that environment's calls, higher or lower, so a
constrained server (one reached through a tunnel, say) keeps a lower cap than the rest; a call
past it waits like any queued call while other environments still run. A read whose connect fails with a transient
error retries once on a new connection after `retry.baseDelayMs` (with up to 20% added), inside
its budget; a write never retries. After `breaker.failureThreshold` connect failures in a row an
environment's breaker fails its calls at once with `unreachable` for `breaker.breakMs`, then lets
one call try, doubling the break up to `breaker.maxBreakMs` while that call fails. A sign-in one
database refuses (4060 cannot open database, 40613 database unavailable) reports
`database-unavailable` and leaves the breaker alone,
so a dropped database does not hold off reads of the others. `breaker.enabled: false` turns an
environment's breaker off, so every call tries its connect however many failed before. Every session
carries the application name `sql-server-plugin (agent session)`, or `connection.appName`, so a
server's session list shows which sessions an agent opened. `sql-login` resolves the user and
password through their [secret references](config.md#secret-references) when a connection opens.
`entra-default` passes a `DefaultAzureCredential` (with `clientId` as its managed identity client
id and `tenantId` as its tenant, when given) to `tedious`'s `token-credential` authentication: one
credential per identity for the process, shared by every environment with that identity and built
again after a failed build. Pools are keyed by environment and principal, so two roles signing in
as one login share a pool. When the server refuses a sign-in (error 18456), a principal with a
`command` reference drops its remembered values and fetches them again, at most once per
environment and role in each login-failure window; a read then retries its connect once with them, inside its budget
and its one retry. A write never retries, but the next call uses the values fetched again.

stderr gets one line per event: a connection discarded and why, a retry, a breaker opening, a
cancel, a timeout and an unexpected error. A line about a statement names it by a 16-hex-digit
hash, never by its text; no line holds row values, a credential or a message from the driver or
the server. A fault no handler expects is logged once by class and stack frames, and the process
exits non-zero.

The executor loads `tedious` and `@azure/identity`, the dependencies in `package.json`, on the
first call, so the server starts without them and a call made before they are installed fails
with a tool error saying so. The workspace lockfile pins their dependency tree.

## The reject list

`checkStatement(sql)` (see `src/features/read/statement.mjs`) is an early single-`SELECT` heuristic, never the read-only guarantee. Because it reads only query text and not database metadata, it refuses syntactic four-part names (`db.schema.table.column` included) yet accepts `SELECT * FROM dbo.Orders` even when `dbo.Orders` is a view or synonym over a linked server. That remote read runs under the linked server's login mapping, which can be more privileged than your read-only principal, so that principal bounds it only when no linked server maps it to a remote login.

## Limits of the guarantees

- **Other databases on the server.** The allow-list refuses a `database` argument outside it, but
  a three-part name such as `other.dbo.t` is stopped only by what `other` lets the principal do.
  Check the principal's access in every database on the server, system databases included.
- **Lock hold before the row cap fires.** The server process reads the rows itself and cancels the
  request at the row past `rowCap`; the client receives one finished result and cannot pause the
  stream. The request timeout ends a read that runs longer.
- **Load per registration.** Each registration runs one process per client session, so a session's
  connection count is at most the sum of `connection.poolMax` over the environments and principals
  it reaches, and an environment it never calls opens none ([The executor](#the-executor) covers
  the pool and the optional caps).
  The measurement's topology tables record, per process count and per environment count in one
  process, which sessions waited on which.
- **Locking reads on SQL Server.** `READ_COMMITTED_SNAPSHOT` is off by default on SQL Server, so a
  `READ COMMITTED` read takes shared locks, releasing each row lock before it reads the next row.
  The guarantee is bounded blocking, not none: the lock timeout ends the read's own lock waits,
  and the request timeout, plus the time the server takes to act on the cancel, ends the read and
  any wait it causes another session. It rests on the executor running each read in autocommit
  with `XACT_ABORT ON` and implicit transactions off, since a cancel does not end an explicit
  transaction; the measurement's forced timeouts and its `XACT_ABORT` rows show a cancelled read
  leaving no transaction open. A read can still escalate to a table lock: escalation starts at 5,000 locks taken
  by one statement on one table reference, and a read-committed bookmark lookup that uses
  `PREFETCH` can run part of a query at repeatable read
  ([locking guide](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide),
  [lock escalation](https://learn.microsoft.com/en-us/troubleshoot/sql/database-engine/performance/resolve-blocking-problems-caused-lock-escalation)).
  Azure SQL Database turns `READ_COMMITTED_SNAPSHOT` on by default and reads row versions instead,
  so reads take no row or page locks. A team that wants that on SQL Server turns the option on for
  the database itself: the row versions live in `tempdb` (or the database, under accelerated
  database recovery), each row can grow by up to 14 bytes, and the `ALTER DATABASE` needs no other
  open connection in the database.
- **Entra tokens.** Whether a connection that stays busy past its token's expiry keeps working is
  not verified.
- **Not covered.** Windows integrated and Kerberos authentication. Azure SQL Managed Instance and
  other SQL Server hosts reachable over TCP are expected to work with the same two auth types, but
  are not tested.
