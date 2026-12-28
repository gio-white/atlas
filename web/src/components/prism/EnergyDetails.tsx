import '@/components/prism/figure.css'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Energy } from '@/lib/api'
import { listNames, partName, partNote, scoreText } from '@/lib/prism'

/** What makes up the energy level: each part's score beside what it is compared with. */
export function EnergyDetails({ energy, onClose }: { energy: Energy; onClose: () => void }) {
  const { level, parts, missing } = energy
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
      </DialogContent>
    </Dialog>
  )
}
