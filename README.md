# SourceSpec

You’re taking over a TypeScript or JavaScript app. An agent wrote most of it. You need to change how the app counts finished books. Where would you start?

SourceSpec is a local command-line tool that maps functions, tests, routes and database fields. Start with a name you recognize and follow the links into the code. If the project also has Gherkin scenarios, you can work backwards from a field to behaviors worth checking.

## Example · Who reads a book’s page count?

Here’s an excerpt from `sourcespec inspect Book.pageCount` in [MyLibrary](https://github.com/TaylorHuston/mylibrary-bench-sdd-sourcespec-sol62).

```text
# Column: Book.pageCount
Schema: prisma/schema.prisma:L38
Type: Int?
## Application readers explicitly referencing Book.pageCount (static)
  - server/shelf.ts#writeShelf (L77)  via book.findUnique cols=[isbn13, pageCount] (L92)
  - server/reading-stats.ts#loadReadingStats (L14)  via readSession.findMany (nested) cols=[pageCount] (L16)
```

The stats calculation reads the field through a related record. The shelf code reads it directly from the book. You now have two places to inspect, even without a behavior spec or a test run.

## Get started

With Git, Node.js 24+, npm and pnpm installed, run the following from a directory where you keep source checkouts.

```bash
git clone https://github.com/TaylorHuston/sourcespec.git
cd sourcespec
pnpm --dir cli install --frozen-lockfile
node cli/scripts/install-local.mjs
```

The installer puts the executable in `~/.sourcespec/bin` and leaves your shell configuration alone. **Switch to the root of the application you want to explore** and run these queries.

```bash
~/.sourcespec/bin/sourcespec list functions
~/.sourcespec/bin/sourcespec list endpoints
~/.sourcespec/bin/sourcespec list tests
```

Pick a name from the results and pass it to `inspect`. The examples below assume `~/.sourcespec/bin` is on your `PATH`. You can also keep using the full path.

By default the first query creates `.sourcespec/.gitignore` if needed and saves a local graph in `.sourcespec/cache/graph.json` when safe. Add `--no-cache` to query without reading or writing the graph cache. You can skip `init` entirely.

## What can I find?

| Question | MyLibrary example |
| --- | --- |
| Which functions mention reading in their name? | `sourcespec list functions --match reading` |
| What calls this function, and what does it call? | `sourcespec inspect loadReadingStats` |
| Where does this field appear? | `sourcespec inspect Book.pageCount` |
| Which behavior should I recheck if I change a session’s status? | `sourcespec impact ReadSession.status` |

**Without Gherkin**, SourceSpec follows static TypeScript and JavaScript calls, inventories test declarations and recognizes Express-style routes, Next.js App Router endpoints, Prisma schemas and supported decorator-based models.

**With Gherkin**, SourceSpec matches `.feature` steps to definitions. `inspect` can follow a scenario into code. `impact` traces the other way, returning candidate rules and scenarios. It groups widely shared endpoints by default. Use `--all` to expand them.

**With browser tests**, have your suite [record HTTP requests per scenario](cli/README.md#cache--runtime-bridge) in `.sourcespec/cache/runtime-edges.json`. SourceSpec reads that file when present. The MyLibrary run used these observations to connect `ReadSession.status` to the rule that abandoned attempts never count as finishes. A fresh checkout without those observations may show fewer paths.

## How much can I trust a result?

A static reference tells you where to read. An observed request tells you what ran during one scenario. Neither tells you what the test asserted. Dynamic calls, generated handlers and unrecorded requests can leave gaps. Check the source and run the relevant tests before deleting code or ruling out a regression.

## Optional setup for agents

`sourcespec init` adds project notes and warms the cache. Use `sourcespec init --skill` to also install the [optional agent skill](skills/README.md). `sourcespec update` refreshes an installed skill. Review any local edits before using `--force`.

## Further reading

- [One-page walkthrough](https://taylorhuston.me/sourcespec/) · [CLI reference and runtime file format](cli/README.md) · [Changelog](CHANGELOG.md)
- [Four Concerns](https://github.com/TaylorHuston/four-concerns) calls this map of the current code *Implementation Truth*. SourceSpec helps investigate a proposed change. The team decides what behavior to keep and runs the checks.
- [MyLibrary benchmark results and limitations](https://github.com/TaylorHuston/four-concerns/blob/main/benchmarks/mylibrary-spec/SUMMARY.md)

## Contributor checks

Run these from the SourceSpec checkout after installing dependencies.

```bash
pnpm --dir cli typecheck
pnpm --dir cli test
```
