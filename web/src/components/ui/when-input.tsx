import { useEffect, useRef, useState } from 'react'
import { Input } from './input'

/**
 * A date or time field that is used as soon as it is set, with no Save button. The browser
 * reports a new value after every digit, so a typed year goes through 0002, 0020 and 0202 on its
 * way to 2026. What you type is therefore kept here until you leave the field or press Enter; a
 * day picked from the browser's calendar counts at once.
 */
export function WhenInput({
  value,
  onCommit,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
  type: 'date' | 'time'
  value: string
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const typing = useRef(false)
  useEffect(() => setDraft(value), [value])

  function commit(next: string) {
    typing.current = false
    if (next !== value) onCommit(next)
  }

  return (
    <Input
      {...props}
      value={draft}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit(draft)
        } else typing.current = true
      }}
      onPointerDown={() => {
        typing.current = false
      }}
      onChange={(event) => {
        setDraft(event.target.value)
        if (!typing.current) commit(event.target.value)
      }}
      onBlur={() => commit(draft)}
    />
  )
}
