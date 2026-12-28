import type { ComponentProps } from 'react'

export function Bang(props: ComponentProps<'table'>) {
  return (
    <div className="cuon-bang" tabIndex={0} role="region" aria-label={props['aria-label'] ?? 'Danh sách'}>
      <table {...props} />
    </div>
  )
}
