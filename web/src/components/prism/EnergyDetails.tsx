import { Link } from 'react-router-dom'

import '@/components/prism/figure.css'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Energy } from '@/lib/api'
import { useDaySearch } from '@/lib/asOf'
import { listNames, partName, partNote, scoreText } from '@/lib/prism'

/** What makes up the energy level: each part's score beside what it is compared with. */
export function EnergyDetails({ energy, onClose }: { energy: Energy; onClose: () => void }) {
  const { level, parts, missing } = energy
  const search = useDaySearch()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{level === null ? 'Energy' : `Energy ${scoreText(level)}`}</DialogTitle>
          <DialogDescription>
            {level === null
              ? 'Energy needs last night’s sleep, which has not arrived.'
              : 'Worked out each morning from your night and your heart. The parts that count most come first.'}
          </DialogDescription>
        </DialogHeader>
        {parts.length > 0 && (
          <dl className="energy-parts">
            {parts.map((part) => (
              <div key={part.kind}>
                <dt>{partName(part.kind)}</dt>
                <dd>{scoreText(part.score)}</dd>
                <span aria-hidden>
                  <i style={{ width: `${part.score}%` }} />
                </span>
                <small>{partNote(part)}</small>
              </div>
            ))}
          </dl>
        )}
        {level !== null && missing.length > 0 && (
          <p className="text-xs text-muted">
            Not enough data yet for: {listNames(missing.map(partName)).toLowerCase()}.
          </p>
        )}
        <Button asChild size="sm" variant="secondary" className="justify-self-start">
          <Link to={{ pathname: '/prism/health', search }}>See your heart in Health</Link>
        </Button>
      </DialogContent>
    </Dialog>
  )
}
