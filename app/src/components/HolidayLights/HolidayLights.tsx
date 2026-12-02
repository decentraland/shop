import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as S from './HolidayLights.styles'

/** The width of one sag of wire, from one hook to the next. */
const SPAN_PX = 120

/** How far the wire droops at the middle of a span. */
const SAG_PX = 12

/** Where along each span a bulb hangs. Three per span, so the string reads as dense without crowding. */
const BULB_AT = [0.2, 0.5, 0.8] as const

/** The classic four, cycled in order rather than at random so no two neighbours ever match. */
const COLORS = ['#ff3b4f', '#ffc83d', '#36d97a', '#3cb8ff'] as const

type Bulb = { x: number; y: number; color: string; tilt: number }

/**
 * How the string twinkles: in a few groups, each on its own period and phase, rather than bulb by bulb. Every
 * animated bulb is a layer of its own for the compositor, and forty of them hanging off the sticky, blurred
 * sub-nav made the bars above flash while the page scrolled. Neighbours always sit in different groups, so the
 * string still never pulses as one.
 */
const TWINKLE = [
  { seconds: 2.6, delay: 0 },
  { seconds: 3.4, delay: -1.2 },
  { seconds: 4.1, delay: -2.3 }
] as const

const placeAt = (b: Bulb) => `translate(${b.x.toFixed(1)} ${b.y.toFixed(1)}) rotate(${b.tilt.toFixed(1)})`

// Shifted by one each span, so the group a bulb twinkles with does not repeat at the same spot on every
// span, while neighbours, across a hook too, still always land in different groups.
const twinkleGroup = (i: number) => (i + Math.floor(i / BULB_AT.length)) % TWINKLE.length

/** A point on one span's quadratic sag: hooked at both ends, lowest at the middle. */
function sagAt(t: number): number {
  return 4 * SAG_PX * t * (1 - t)
}

function planBulbs(width: number): { wire: string; bulbs: Bulb[] } {
  const spans = Math.max(1, Math.ceil(width / SPAN_PX))
  let wire = 'M0 0'
  const bulbs: Bulb[] = []
  for (let s = 0; s < spans; s++) {
    const x0 = s * SPAN_PX
    wire += ` Q${x0 + SPAN_PX / 2} ${SAG_PX * 2} ${x0 + SPAN_PX} 0`
    BULB_AT.forEach((t, i) => {
      bulbs.push({
        x: x0 + t * SPAN_PX,
        y: sagAt(t),
        color: COLORS[(s * BULB_AT.length + i) % COLORS.length],
        // Hanging bulbs never point straight down: each one follows the slope of the wire it is clipped to.
        tilt: (0.5 - t) * -50
      })
    })
  }
  return { wire, bulbs }
}

/**
 * A string of lights hanging off the bottom edge of the sub-nav. Mounted only while the holiday skin is on.
 *
 * Plain SVG and CSS, twinkling in a few groups (see `TWINKLE`). Recomputed from the bar's width, so the string
 * always runs edge to edge and the bulbs stay at the same spacing on any screen.
 */
export function HolidayLights() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Only the count changes the plan, so a resize that keeps the same number of spans keeps the string as it is.
  const spans = Math.max(1, Math.ceil(width / SPAN_PX))
  const { wire, bulbs } = useMemo(() => planBulbs(spans * SPAN_PX), [spans])

  return (
    <S.String ref={ref} aria-hidden data-testid="holiday-lights">
      {width ? (
        <svg width={spans * SPAN_PX} height={S.HEIGHT_PX} viewBox={`0 -2 ${spans * SPAN_PX} ${S.HEIGHT_PX}`}>
          <S.Wire d={wire} />
          {bulbs.map((b, i) => (
            <S.Socket key={i} x={-3} y={-1} width={6} height={6} rx={1.5} transform={placeAt(b)} />
          ))}
          {TWINKLE.map((group, g) => (
            <S.Twinkle
              key={g}
              data-testid="holiday-twinkle"
              style={{
                ['--twinkle-s' as string]: `${group.seconds}s`,
                ['--twinkle-delay' as string]: `${group.delay}s`
              }}
            >
              {bulbs.map((b, i) =>
                twinkleGroup(i) === g ? (
                  <S.Bulb
                    key={i}
                    data-testid="holiday-bulb"
                    transform={placeAt(b)}
                    style={{ ['--bulb' as string]: b.color }}
                  >
                    <path d="M0 4 C5 6 6.5 12 5 16 C3.8 19.5 -3.8 19.5 -5 16 C-6.5 12 -5 6 0 4 Z" />
                    <ellipse cx={-1.8} cy={10} rx={1.2} ry={2.8} fill="rgba(255,255,255,0.65)" />
                  </S.Bulb>
                ) : null
              )}
            </S.Twinkle>
          ))}
        </svg>
      ) : null}
    </S.String>
  )
}

export default HolidayLights
