// Bundle engine + API with esbuild, deploy as Supabase Edge Functions, push secrets from local .env. Requires `npx supabase login` once.
import { execSync } from "node:child_process"; import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
const REF = process.env.SUPABASE_PROJECT_REF || "udgxqkuecqvkdvvpisis";
const sh = (c, o = {}) => execSync(c, { stdio: "inherit", ...o });
const maps = { zod: "npm:zod@3.23.8", luxon: "npm:luxon@3.5.0", "postal-mime": "npm:postal-mime@2.4.3", "@neondatabase/serverless": "npm:@neondatabase/serverless@1.2.2" };
mkdirSync(".deploy/supabase", { recursive: true }); writeFileSync(".deploy/supabase/config.toml", 'project_id = "anchorline"\n');
for (const f of ["tick", "api"]) {
  mkdirSync(`.deploy/supabase/functions/${f}`, { recursive: true });
  sh(`npx esbuild supabase/functions/${f}/index.ts --bundle --format=esm --platform=neutral --target=esnext --external:zod --external:luxon --external:postal-mime --external:@neondatabase/serverless "--external:https://*" --outfile=.deploy/supabase/functions/${f}/index.ts`);
  let s = readFileSync(`.deploy/supabase/functions/${f}/index.ts`, "utf8"); for (const [k, v] of Object.entries(maps)) s = s.split(`from "${k}"`).join(`from "${v}"`); writeFileSync(`.deploy/supabase/functions/${f}/index.ts`, s);
  sh(`npx supabase functions deploy ${f} --project-ref ${REF} --no-verify-jwt --use-api --yes`, { cwd: ".deploy" });
}
if (process.argv.includes("--secrets")) sh(`npx supabase secrets set --env-file ../.env --project-ref ${REF} --yes`, { cwd: ".deploy" });
console.log("deployed:", `https://${REF}.supabase.co/functions/v1/tick`, `https://${REF}.supabase.co/functions/v1/api`);
