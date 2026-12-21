import { useSearchParams } from 'react-router-dom'

/** Search params worth carrying between Library pages (the `?on=` review date). */
export function useCarriedSearch(): string {
  const [params] = useSearchParams()
  const on = params.get('on')
  return on ? `?on=${on}` : ''
}
