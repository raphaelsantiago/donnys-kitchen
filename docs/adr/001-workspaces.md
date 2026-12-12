# 001 Use TypeScript workspaces and three React views

Use npm workspaces with a shared domain package, a React browser app, an API and CDK infrastructure. Keep the three views in one React app so the local review can follow the same order through checkout, fulfilment and tracking. Owner and kitchen have direct URLs at `/admin` and `/kitchen`. Production staff routes require authenticated, server-authorized access.

Carry forward the review prototype’s ivory (#f8f5ee), charcoal (#232620), gold (#b89a65), serif headings, sample catalogue and illustrative photography. Use a light storefront and owner workspace and a dark kitchen display. Preserve the independently hosted Vercel review.

The AWS application uses invitation-only Cognito sign-in. Customer pages and catalogue endpoints are public. Admins can open Owner and Kitchen. Chefs can open Kitchen, and its API returns fulfilment details without prices or owner records. The API Gateway JWT authorizer and Lambda role checks enforce the same rules on direct requests.
