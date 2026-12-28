import { Hexagon } from 'lucide-react'
import { Link } from 'react-router-dom'

import '@/components/prism/figure.css'
import { Figure } from '@/components/prism/Figure'
import type { PrismView } from '@/lib/api'
import { changeLine, scoreText } from '@/lib/prism'

import { HomeBlock } from './HomeBlock'

/** Home's Balance: the figure with a corner per area, the index and how it moved, and the area
 * that is lowest. All of it is one doorway into Balance. */
export function BalanceCard({ prism, search }: { prism: PrismView | null; search: string }) {
  const lowest = prism?.areas.find((area) => area.slug === prism.lowest)
  return (
    <HomeBlock
      id="balance"
      title="Balance"
      icon={Hexagon}
      tone="accent"
      to="/prism/balance"
      search={search}
      aside={prism?.season?.name}
      unavailable={prism === null}
    >
      {prism !== null && (
        <Link
          to={{ pathname: '/prism/balance', search }}
          className="balance-body"
          aria-label={`Open Balance. ${prism.areas.map((area) => `${area.name} ${area.score === null ? 'no score' : scoreText(area.score)}`).join(', ')}`}
        >
          <p className="balance-index">
            <strong>{scoreText(prism.index)}</strong>
            <span>{prism.index === null ? 'No scores yet' : changeLine(prism.change)}</span>
          </p>
          <Figure areas={prism.areas} low />
          {lowest !== undefined && <p className="balance-low">{lowest.name} is your lowest</p>}
        </Link>
      )}
    </HomeBlock>
  )
}
