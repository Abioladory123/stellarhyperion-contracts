// Validates a claim maintenance manifest: what an operator proposes to inspect.
// Pure data check. It never signs, simulates or submits anything.
export const MANIFEST_SCHEMA = "hyperion.claim-maintenance-manifest";
export const SUPPORTED_VERSIONS = [1];
export const KEY_CLASSES = ["Claim", "ClaimProvenance", "ClaimSettledAt"];
export const MAX_IDS = 32;
// Authorization material belongs to the transaction, never to the manifest.
const FORBIDDEN = ["auth", "signature", "secret", "seed", "sourceAccount", "xdr"];
const TOP = ["schema", "version", "deployment", "fixtureLedger", "inspect"];

function fail(message) {
  throw new Error(`Invalid claim maintenance manifest: ${message}`);
}

export function validateManifest(manifest) {
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest))
    fail("expected an object");
  for (const key of Object.keys(manifest)) {
    if (FORBIDDEN.includes(key)) fail(`${key} is transaction authorization, not manifest data`);
    if (!TOP.includes(key)) fail(`unknown field ${key}`);
  }
  if (manifest.schema !== MANIFEST_SCHEMA) fail("unknown schema");
  if (!SUPPORTED_VERSIONS.includes(manifest.version)) fail("unsupported schema version");
  if (typeof manifest.deployment !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(manifest.deployment))
    fail("deployment must be named explicitly");
  if (!Number.isSafeInteger(manifest.fixtureLedger) || manifest.fixtureLedger < 1)
    fail("fixtureLedger must be a positive integer");
  if (!Array.isArray(manifest.inspect) || manifest.inspect.length < 1 || manifest.inspect.length > KEY_CLASSES.length)
    fail("inspect must list 1 to 3 key classes");
  const seen = new Set();
  for (const entry of manifest.inspect) {
    if (!KEY_CLASSES.includes(entry?.keyClass)) fail("unknown key class");
    if (seen.has(entry.keyClass)) fail(`duplicate key class ${entry.keyClass}`);
    seen.add(entry.keyClass);
    if (!Array.isArray(entry.ids) || entry.ids.length < 1 || entry.ids.length > MAX_IDS)
      fail(`ids must hold 1 to ${MAX_IDS} claim ids`);
    for (const id of entry.ids)
      if (!Number.isSafeInteger(id) || id < 1) fail("claim ids must be positive integers");
    if (new Set(entry.ids).size !== entry.ids.length) fail("duplicate claim id");
  }
  return manifest;
}
