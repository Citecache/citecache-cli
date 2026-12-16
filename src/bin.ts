#!/usr/bin/env node
import { run } from "./main.js";

run(process.argv.slice(2), {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
  env: process.env,
}).then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    process.stderr.write(`citecache: ${(e as Error).stack}\n`);
    process.exitCode = 1;
  },
);
