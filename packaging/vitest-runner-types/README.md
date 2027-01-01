# @cldmv/vitest-runner-types

TypeScript type declarations for [@cldmv/vitest-runner](https://github.com/CLDMV/vitest-runner).

## Install

```sh
npm install -D @cldmv/vitest-runner @cldmv/vitest-runner-types
```

Keep importing from `@cldmv/vitest-runner`. Its own declaration file is a small stub that re-exports this package, so the types show up as soon as both are installed. Both packages are released together at the same version.

Upgrade both packages together, or the runner first. npm refuses later installs when the types are newer than the runner.

You only need this package if you use the runner's API from TypeScript. The runner and its command line tool work without it.

## Without it

A TypeScript project that imports the runner reports:

```text
error TS2307: Cannot find module '@cldmv/vitest-runner-types' or its corresponding type declarations.
```

With `skipLibCheck` on, TypeScript hides that error and reports each import instead:

```text
error TS2305: Module '"@cldmv/vitest-runner"' has no exported member 'run'.
```

Installing this package fixes both.
