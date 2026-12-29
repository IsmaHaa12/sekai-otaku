import type { ComponentPropsWithRef, ComponentPropsWithoutRef } from 'react'
import { Link } from 'react-router'

export function Button({ className, type = 'button', ...props }: ComponentPropsWithRef<'button'>) {
  return <button type={type} className={`control ${className ?? ''}`} {...props} />
}

export function ActionLink({ className, ...props }: ComponentPropsWithoutRef<typeof Link>) {
  return <Link className={`control ${className ?? ''}`} {...props} />
}

export function Panel({ className, ...props }: ComponentPropsWithoutRef<'section'>) {
  return <section className={`panel ${className ?? ''}`} {...props} />
}
