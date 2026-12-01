import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
const root = "supabase/functions";
for (const name of readdirSync(root).filter((name) => name !== "_shared")) {
  execFileSync(process.execPath, ["node_modules/deno/bin.cjs", "check", "--frozen",
    "--config", join(root, name, "deno.json"), join(root, name, "index.ts")], { stdio: "inherit" });
}
