import { Icon } from '~/components/Icon'
import { t } from '~/intl/i18n'
import { pageWindow } from '~/lib/pageWindow'
import * as S from './Pager.styles'

/**
 * A table's pager: an arrow each side of the page numbers, which keep the same number of slots on every page.
 *
 * Arrows rather than the words, which is both what the design draws and what keeps the control the same
 * width in any language; the label they lose is carried on `aria-label` instead.
 */
export function Pager({
  page,
  pages,
  onChange,
  label,
  testId
}: {
  /** Zero-based. */
  page: number
  pages: number
  onChange: (next: number) => void
  /** What the pages are of, for assistive tech. */
  label: string
  /** Prefix of the controls' test hooks: `-prev`, `-page-<n>` (one-based) and `-next`. */
  testId: string
}) {
  if (pages <= 1) return null
  return (
    <S.Root aria-label={label}>
      <S.PageBtn
        type="button"
        onClick={() => onChange(Math.max(0, page - 1))}
        disabled={page === 0}
        aria-label={t('common.prev')}
        data-testid={`${testId}-prev`}
      >
        <Icon name="chevron-down" size={16} aria-hidden style={{ transform: 'rotate(90deg)' }} />
      </S.PageBtn>
      {pageWindow(page, pages).map((n, i) =>
        n === 'gap' ? (
          <S.PageGap key={`gap-${i}`}>…</S.PageGap>
        ) : (
          <S.PageNum
            key={n}
            type="button"
            aria-current={n === page ? 'page' : undefined}
            onClick={() => onChange(n)}
            data-testid={`${testId}-page-${n + 1}`}
          >
            {(n + 1).toLocaleString()}
          </S.PageNum>
        )
      )}
      <S.PageBtn
        type="button"
        onClick={() => onChange(Math.min(pages - 1, page + 1))}
        disabled={page >= pages - 1}
        aria-label={t('common.next')}
        data-testid={`${testId}-next`}
      >
        <Icon name="chevron-down" size={16} aria-hidden style={{ transform: 'rotate(-90deg)' }} />
      </S.PageBtn>
    </S.Root>
  )
}
