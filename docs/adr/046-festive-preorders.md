# ADR 046 Festive feast packages and date-based pre-orders

## Decision

Extend the existing seasonal Campaigns feature with versioned feast packages and shared fulfilment slots. Admins configure packages in Owner View. A package starts in draft. Publishing requires the approved package name, description, components and quantities, servings, dietary and allergen details, final INR price, tax classification, opening time, cutoff, lead time and enabled slots. Wine and wine add-ons are excluded from festive packages.

Forms and staff schedules use Asia/Kolkata. The API converts dates to UTC and checks campaign dates, booking cutoff and lead time. Each slot's capacity counts package units across every package associated with that slot. DynamoDB checks the package and campaign revisions and atomically reserves capacity with the order and its request key. Repeating a request with the same key retrieves that order.

Each order retains the version, unit price, components, dietary and allergen details, tax classification and fulfilment time that were in effect at booking. Unpaid cancellations return reserved units. Existing reservations retain their dates and methods when the Owner changes the catalogue.

## Release controls

Festive reservations are disabled by default. The proposed first release uses a separate reservation form with the existing manual UPI workflow. It requires scope approval and the `FestivePreorders=enabled` deployment setting. The usual restaurant ordering switch must also be on. Keep unknown package prices and dates blank and verify the written menu with the business owner before publishing. No production deployment or live payment activation is implied by this ADR.

## SOP pages

- Owner → Festive pre-order SOP at `/admin?guide=festive`
- Kitchen View SOP at `/kitchen?guide=1`

The built pages require staff sign-in. The Owner guide covers setup, publication and unpaid cancellation. The Kitchen guide covers the scheduled queue, preparation, allergen checks and handoff.
