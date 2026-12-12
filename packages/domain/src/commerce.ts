export type DeliveryZone = { id: string; name: string; fee: number; enabled: boolean }
export type Campaign = { id: string; title: string; startsAt: string; endsAt: string; enabled: boolean }
export type Quote = {
  id: string
  description: string
  total: number
  depositDue: number
  status: 'Draft' | 'Issued' | 'Accepted'
  demoDepositReceived: boolean
}
export type BillingDraft = {
  id: string
  account: string
  description: string
  total: number
  status: 'Draft' | 'Reviewed'
}
export type Reconciliation = {
  id: string
  state: 'Reviewed' | 'Refund requested' | 'Sample refund recorded'
  note: string
}
export type AuditEvent = { actor: string; action: string; resource: string; at: string }
export type Commerce = {
  zones: DeliveryZone[]
  campaigns: Campaign[]
  quotes: Quote[]
  billing: BillingDraft[]
  reconciliation: Reconciliation[]
  audit: AuditEvent[]
}
export type PublicOptions = { zones: DeliveryZone[]; campaign?: Campaign }
