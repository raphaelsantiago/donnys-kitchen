# Donny’s Kitchen

TypeScript monorepo for an India-based kitchen. The React app carries forward the approved ivory, charcoal and gold design from the [Vercel review prototype](https://donnys-kitchen-review.vercel.app/?v=1.1). The prototype is hosted independently.

## Run locally

Use Node.js 22.12 or later in the Node 22 release line.

```sh
npm ci
npm run dev:api  # terminal 1
npm run dev      # terminal 2
```

Open [Customer](http://127.0.0.1:5173/), [Owner](http://127.0.0.1:5173/admin), or [Kitchen](http://127.0.0.1:5173/kitchen). Add a dish to the bag and simulate payment. In Kitchen view, progress the order, then return to Customer view to see its status. Owner view manages sample menu prices and availability, orders, and catering and corporate enquiries.

Use fictional details. The demo API is loopback-only and data resets on restart. The role switcher is for local review and offers unrestricted access to demo records. Menu photography is illustrative and uses the review prototype’s Unsplash references.

## Repository

| Workspace | Responsibility |
| --- | --- |
| `apps/web` | React storefront, owner console and kitchen display |
| `apps/api` | Local demo API and read-only cloud Lambda entry point |
| `packages/domain` | Catalogue, INR pricing and order status rules |
| `infra` | AWS CDK foundation targeting Mumbai |

```sh
npm run typecheck
npm test
npm run build
npm run synth
```

CI runs the same checks. Synthesis writes CloudFormation templates to `cdk.out/` and requires no AWS credentials.

See the [ADR register](docs/adr/README.md) for design decisions and the scope of later releases. AWS deployment and live UPI activation each require explicit approval.
