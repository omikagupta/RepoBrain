# Portfolio launch decision

Reviewed 3 December 2026. Keep the existing GitHub Pages educational demo
public and run the full workspace on loopback. Monthly infrastructure
charge for this configuration is ₹0 using the existing computer and
GitHub repository. It excludes existing hardware, electricity and internet.

| Layer | Verified limits and decision |
| --- | --- |
| GitHub Pages | HTTPS static hosting for public repositories on GitHub Free. Published sites have a 1 GB cap and a 100 GB/month soft bandwidth limit. The Tomli demo requires no user credentials or API origin. [Limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https) |
| Render static frontend and FastAPI | Static sites share the workspace's build and bandwidth allowances. Hobby includes 5 GB/month outbound. Free web compute has 0.1 CPU, 512 MB and 750 shared instance hours/month. It sleeps after 15 idle minutes and loses filesystem changes on sleep or restart. In-process workers therefore cannot guarantee continuous progress. With no payment method, excess allowances can suspend service or block builds. [Free](https://render.com/docs/free) · [Compute](https://render.com/docs/compute-plans) · [Bandwidth](https://render.com/docs/outbound-bandwidth) · [Eligibility terms](https://render.com/terms) |
| PostgreSQL and Auth | Render Free Postgres expires after 30 days. Supabase Free supports pgvector, 500 MB database storage, 1 GB object storage, 5 GB egress and 50,000 Auth MAUs. Projects can pause after a week of inactivity. Free excludes automatic backups and point-in-time recovery. The default email service is team-only and limited to two messages per hour. Public email signup needs independently approved SMTP. Operator eligibility remains unverified. [Pricing](https://supabase.com/pricing) · [pgvector](https://supabase.com/docs/guides/database/extensions/pgvector) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Terms](https://supabase.com/terms) |
| Edge security | Render documents disabling its default hostname after a custom domain is attached. That setting alone supplies no evidence that direct requests to the origin with the custom host are blocked. An access gateway requires independent origin enforcement and negative tests. Custom-domain ownership and cost remain unverified. [Render domains](https://render.com/docs/custom-domains) · [Cloudflare origin token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) |

## Local launch and evidence

Follow the [loopback Docker setup](../README.md#run-the-repobrain-workspace).
The [deterministic demonstration](demo-script.md) uses disposable PostgreSQL
and in-process fixtures. Private ZIP imports and generation are governed by
the existing application restrictions. The separate [private demo guide](private-demo-release.md)
covers authenticated read-only presentation where verified TLS is available.

## Gates for a later staging approval

Before provisioning, have an eligible operator verify current terms,
free-plan entitlements, payment settings, and approved origin protection.
Follow the [operator runbook](saas-deployment.md) for exact environment
variables, TLS and pooler settings, separate migration and runtime roles,
migration-first startup, and Auth redirects and CORS. Check health and
readiness, reject direct-origin traffic and cross-workspace reads, and
keep hosted generation and private ZIP import disabled. Prove encrypted
backup and isolated restore before exposing any persisted data. If a gate
fails, keep the public release on Pages and use local Docker for the full app.

## Final release decision

The public release is the GitHub Pages educational demo. The full stack
remains local. Public full-stack deployment is **NO-GO** under the current
₹0 and eligibility requirements. Free plan list prices alone do not establish
a sustainable card-free operating path. See the [staging matrix](saas-staging-review.md)
and [operator runbook](saas-deployment.md) for local evidence and provider gates.

### Future AI work

Keep static understanding and learning available regardless of provider status.
A future provider trial should require documented eligibility, regional access,
source-data handling, and a hard zero-cost limit. Use public pinned evidence and
the existing provider interface. Compare schema acceptance, end-to-end latency,
timeouts, citation identity, and independently reviewed claim support across
the same four workflows. Keep rejected outputs out of saved conversations.

### Future deployment work

Before any new staging decision, verify eligible card-free operation, trusted
HTTPS with fail-closed origin authorization, edge rate limiting, database TLS
and least-privilege grants, Auth redirects, and workspace isolation. Rehearse
encrypted backup and isolated restore with the original Auth subject mappings.
Test cold starts and interrupted jobs within free-tier resource limits. Keep
hosted AI and private ZIP imports disabled.
