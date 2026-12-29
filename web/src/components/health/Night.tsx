import type { SleepNight, SleepStage } from '@/lib/api'
import { hours } from '@/lib/health'
import { formatClock, SLEEP_STAGE_META } from '@/lib/sleep'

const LANES: SleepStage[] = ['awake', 'rem', 'light', 'deep']

/** One night, stage by stage: a lane for each, awake on top and deep at the bottom. A night that
 * came without stages is one bar. */
export function Night({ night }: { night: SleepNight | null }) {
  const long = night === null ? 1 : night.wake_offset - night.bed_offset
  const whole = night !== null && night.segments.length === 0
  return (
    <div className="night" data-empty={night === null || undefined}>
      <dl>
        {whole && (
          <div>
            <dt>Asleep</dt>
            <dd>
              <i style={{ inset: 0, background: 'var(--plot)' }} />
            </dd>
            <dd className="night-long">{hours(night.asleep_minutes)}</dd>
          </div>
        )}
        {(whole ? [] : LANES).map((stage) => (
          <div key={stage}>
            <dt>{SLEEP_STAGE_META[stage].label}</dt>
            <dd>
              {night?.segments
                .filter((one) => one.stage === stage)
                .map((one) => (
                  <i
                    key={one.start_offset}
                    className={SLEEP_STAGE_META[stage].bg}
                    style={{
                      left: `${((one.start_offset - night.bed_offset) / long) * 100}%`,
                      width: `${((one.end_offset - one.start_offset) / long) * 100}%`,
                    }}
                  />
                ))}
            </dd>
            <dd className="night-long">{night === null ? '—' : hours(night.stages[stage])}</dd>
          </div>
        ))}
      </dl>
      <p>
        <span>{night === null ? '' : formatClock(night.bed_offset)}</span>
        <span>{night === null ? '' : formatClock(night.wake_offset)}</span>
      </p>
    </div>
  )
}
