import { useCompactViewport } from '@/components/layout/useCompactViewport.js'
import { useLedgerPagination } from './useLedgerPagination.js'

const MOBILE_PAGE_SIZES = [10, 20, 50, 100]

export function useResponsiveLedgerPagination(options) {
  const compact = useCompactViewport()
  // Remember phone and desktop sizes/pages separately. The existing desktop
  // session keys and its 20/50/100 options remain unchanged.
  const desktop = useLedgerPagination(options)
  const phone = useLedgerPagination({ ...options, defaultPageSize: 10, pageSizeOptions: MOBILE_PAGE_SIZES, storageKey: options.storageKey + ':mobile' })
  return compact ? phone : desktop
}
