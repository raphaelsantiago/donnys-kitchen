# 004 Gate production hosting and payments

The initial slice covers the menu, cart, local pickup and delivery selection, simulated checkout and receipt, order tracking, queue progression, menu availability and pricing, and catering and corporate enquiries.

Later release scope includes persistent customer and staff data, authenticated staff roles and audit history, fulfilment zones and delivery pricing, catering quotes and deposits, corporate billing, campaign scheduling, payment settlement and refunds, and statutory invoices. Confirm business identity, applicable FSSAI and GST details, allergen information, grievance contact, and customer-facing privacy, delivery, cancellation and refund policies before accepting real orders.

AWS deployment and live UPI activation are separate approval points. The local API starts without payment credentials and uses in-memory demo data.

The persistent AWS preview covers delivery zone fees, scheduled banners, catering quote issue and acceptance, simulated deposit tracking, corporate billing drafts, sample reconciliation and refunds, and staff activity history. Billing previews are pro forma. Production checkout, an approved UPI provider and verification flow, provider reconciliation, tax invoices, and verified disclosure and policy content remain launch prerequisites.
