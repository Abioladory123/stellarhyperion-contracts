#!/usr/bin/env node
/**
 * Execute the shared amount-parse boundary vectors against the built `@hyperion/protocol` bundle.
 *
 * Works under Node (>=20.11), Bun, and Deno so CI or a developer can confirm identical error codes
 * and outcomes across JavaScript engines without matching engine-dependent exception wording.
 */
import * as protocol from "../dist/index.js";
import { assertStableAmountParseVectors } from "../test/amount-parse-vectors.mjs";

const runtime =
  typeof globalThis.Deno !== "undefined"
    ? `deno ${globalThis.Deno.version.deno}`
    : typeof globalThis.Bun !== "undefined"
      ? `bun ${globalThis.Bun.version}`
      : `node ${process.versions.node}`;

const results = assertStableAmountParseVectors(protocol);
console.log(`${runtime}: verified ${results.length} amount parse vectors`);
