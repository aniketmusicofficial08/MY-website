// Reproducible, local bundle from npm's integrity-locked dependency graph.
import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
await mkdir("admin/vendor", { recursive: true });
const file = "admin/vendor/supabase-2.115.0.js";
await build({ stdin: { contents: 'export { createClient } from "@supabase/supabase-js";', resolveDir: process.cwd(), sourcefile: "supabase-browser-entry.js" },
  outfile: file, bundle: true, format: "iife", globalName: "APBSupabase", platform: "browser", minify: true, legalComments: "eof" });
const bytes = await readFile(file);
const integrity = "sha384-" + createHash("sha384").update(bytes).digest("base64");
const licences = [];
for (const name of ["supabase-js", "auth-js", "functions-js", "postgrest-js", "realtime-js", "storage-js"]) {
  licences.push(`@supabase/${name}\n${await readFile(`node_modules/@supabase/${name}/LICENSE`, "utf8")}`);
}
licences.push(`@supabase/phoenix\n${await readFile("node_modules/@supabase/phoenix/LICENSE.md", "utf8")}`);
licences.push(`iceberg-js\n${await readFile("node_modules/iceberg-js/LICENSE", "utf8")}`);
await writeFile("admin/vendor/LICENSES.txt", licences.join("\n\n"));
await writeFile("admin/vendor/manifest.json", JSON.stringify({ file, package: "@supabase/supabase-js", version: "2.115.0", integrity,
  source: "https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-2.115.0.tgz", build: "node tests/build_vendor.mjs" }, null, 2) + "\n");
console.log(`${file}: ${bytes.length} bytes; ${integrity}`);
