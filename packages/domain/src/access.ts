export type StaffRole = 'admin' | 'chef'

export function staffRole(groups: unknown): StaffRole | undefined {
  const names = Array.isArray(groups) ? groups : typeof groups === 'string'
    ? groups.replace(/^\[|\]$/g, '').split(',').map(value => value.trim().replace(/^"|"$/g, ''))
    : []
  if (names.includes('admin')) return 'admin'
  if (names.includes('chef')) return 'chef'
  return undefined
}

export function canUseStaffView(role: StaffRole | undefined, view: 'Owner' | 'Kitchen'): boolean {
  return role === 'admin' || (role === 'chef' && view === 'Kitchen')
}
