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

## AWS-hosted demo

The hosted build runs the same fictional workflows in each browser tab. Reloading the page resets demo data. Use the view links in the same tab to follow an order through all three views. The hosted build sends no demo orders or enquiries to AWS.

The separate `DonnysKitchenHosting` stack contains a private S3 bucket and a public HTTPS CloudFront distribution. Use authorized AWS credentials for the target account and run the following from the repo root.

```sh
npm run build -- --mode aws-demo
npm run synth
aws cloudformation deploy --region ap-south-1 --stack-name DonnysKitchenHosting \
  --template-file cdk.out/DonnysKitchenHosting.template.json --no-fail-on-empty-changeset
bucket=$(aws cloudformation describe-stacks --region ap-south-1 --stack-name DonnysKitchenHosting \
  --query "Stacks[0].Outputs[?OutputKey=='BucketName'].OutputValue | [0]" --output text)
aws s3 sync apps/web/dist/assets "s3://$bucket/assets/" --region ap-south-1 \
  --cache-control 'public,max-age=31536000,immutable'
aws s3 cp apps/web/dist/index.html "s3://$bucket/index.html" --region ap-south-1 \
  --cache-control 'no-cache'
```

The stack's `DemoUrl` output is the CloudFront URL. To attach a custom domain, include `--parameter-overrides DomainName=example.com HostedZoneId=ZONE_ID CertificateArn=CERT_ARN` on the deploy command. Use the public Route 53 hosted zone for the domain and an issued ACM certificate from `us-east-1`. The stack creates the domain's A and AAAA aliases and reports the address as `CustomDomainUrl`. Keep the certificate validation CNAME in DNS so ACM can renew it.

The separate `DonnysKitchenFoundation` stack contains the backend foundation for a later release.

See the [ADR register](docs/adr/README.md) for design decisions and the scope of later releases. AWS deployment and live UPI activation each require explicit approval.


## AWS application access

The AWS application build uses Cognito and the persistent API. Customer View is public. The Cognito `admin` group can use `/admin` and `/kitchen`. The `chef` group can use `/kitchen`. Assign a staff group before sending the user's Cognito invitation. The default build retains the local sample workflow. The `aws-demo` build retains the browser-only review workflow.

The `DonnysKitchenApplicationAssets` stack holds private Lambda packages. After synthesis, read the `ApplicationHandler/Code` entry from `cdk.out/DonnysKitchenApplication.assets.json`, zip the contents of its asset directory, and upload the zip to the private asset bucket using a versioned key. Deploy the `DonnysKitchenApplication` template using `CAPABILITY_IAM` with that `AssetBucket` and `AssetKey` and the intended `WebsiteOrigin`. Build the UI with `npm run build -- --mode aws-app`. Upload its versioned assets, then `staff-config.json` with the application's `ApiUrl`, `AuthUrl` and `ClientId` outputs under `apiUrl`, `authUrl` and `clientId`. Upload `index.html` last.

The AWS application is a persistent preview. Use fictional details. Payments, refunds, deposits, and billing previews do not move money or produce statutory documents. The ADRs record the remaining launch prerequisites.

## First production release

Deploy the application with `OrderMode=manual`. In **Owner → Contact**, enter the approved public restaurant contact details and turn on **Accept orders for manual UPI payment**. With this switch off, the public can browse and track existing orders without placing new ones.

1. A customer places an order and uses the displayed WhatsApp or phone contact to ask for UPI details.
2. If a delivery fee needs to be agreed individually, enter it in Owner View before asking the customer to pay.
3. After verifying receipt in the restaurant's payment account, confirm the exact amount received in Owner View. This releases the order to Kitchen View.
4. Book Porter outside the website. Paste the HTTPS Porter tracking link into the paid delivery order before marking it dispatched. The customer can find the link using the full order reference.

Use the `DonnysKitchen-Operations` CloudWatch dashboard and the stream failure queue for operational checks. The first release uses manual payment and delivery coordination.

## Staff sign-in branding

The Cognito-hosted sign-in and password recovery pages use the storefront palette and wordmark. The source assets are in `infra/branding/`. Apply both together to the application's existing Cognito client. Get `PoolId` and `ClientId` from the `DonnysKitchenApplication` stack outputs.

```sh
aws cognito-idp set-ui-customization --region ap-south-1 \
  --user-pool-id "$staff_pool" --client-id "$staff_client" \
  --css file://infra/branding/staff-sign-in.css \
  --image-file fileb://infra/branding/staff-wordmark.png
```
