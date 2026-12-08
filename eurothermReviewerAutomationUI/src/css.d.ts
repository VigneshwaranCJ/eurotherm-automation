// CSS custom properties set from React's style prop.
import 'react'

declare module 'react' {
  interface CSSProperties {
    /** Card order in the two-column Run layout (see [data-order] in app.css). */
    '--o'?: number
  }
}
