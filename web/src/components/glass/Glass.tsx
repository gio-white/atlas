import type { ComponentPropsWithoutRef, ElementType, ReactNode } from 'react'

import { useGlassRefraction } from '@/components/glass/useGlassRefraction'
import { cn } from '@/lib/utils'

type GlassProps<T extends ElementType> = {
  as?: T
  /** Corner radius in pixels, for the refraction map; use 999 for a pill. Match the class. */
  radius: number
  /** `panel` is the denser tint for cards that carry text. */
  variant?: 'control' | 'panel'
  className?: string
  children?: ReactNode
} & Omit<ComponentPropsWithoutRef<T>, 'as' | 'className' | 'children'>

/**
 * A liquid glass surface (see `.glass` in `index.css`). Controls refract at the rim where the
 * browser can; panels stay flat behind their text and only blur.
 */
export function Glass<T extends ElementType = 'div'>({
  as,
  radius,
  variant = 'control',
  className,
  children,
  ...rest
}: GlassProps<T>) {
  const Tag: ElementType = as ?? 'div'
  const refraction = useGlassRefraction<HTMLElement>({ radius })
  const panel = variant === 'panel'
  return (
    <Tag
      ref={panel ? undefined : refraction.ref}
      style={panel ? undefined : refraction.style}
      className={cn('glass', panel && 'glass-panel', className)}
      {...rest}
    >
      {children}
      {!panel && refraction.filter}
    </Tag>
  )
}
