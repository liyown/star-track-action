import type { Config } from '../config.js'
import type { Snapshot } from '../types.js'
import { Typography, escapeXml, round } from './fonts.js'

export type Theme = 'light' | 'dark'

interface Palette {
  bg: string
  border: string
  divider: string
  ink: string
  muted: string
  faint: string
  barTrack: string
}

const palettes: Record<Theme, Palette> = {
  light: {
    bg: '#fafafa',
    border: '#e5e7eb',
    divider: '#eceef2',
    ink: '#111827',
    muted: '#6b7280',
    faint: '#9ca3af',
    barTrack: '#e5e7eb'
  },
  dark: {
    bg: '#11141a',
    border: '#222730',
    divider: '#1d222b',
    ink: '#f3f4f6',
    muted: '#8b949e',
    faint: '#6b7280',
    barTrack: '#1f242e'
  }
}

const formatNumber = (value: number) =>
  new Intl.NumberFormat('en-US').format(value)

export function activityDays(
  snapshot: Snapshot
): { date: string; count: number }[] {
  const counts = new Map(
    snapshot.profile.calendar.map((day) => [day.date, day.count])
  )
  const end = Date.parse(`${snapshot.collectedAt.slice(0, 10)}T00:00:00Z`)
  return Array.from({ length: 84 }, (_, index) => {
    const date = new Date(end - (83 - index) * 86400000)
      .toISOString()
      .slice(0, 10)
    return { date, count: counts.get(date) ?? 0 }
  })
}

interface LanguageSegment {
  name: string
  count: number
  ratio: number
  percent: number
}

function summarizeLanguages(
  languages: Record<string, number>,
  otherLabel: string
): LanguageSegment[] {
  const entries = Object.entries(languages)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'))
  const total = entries.reduce((sum, [, count]) => sum + count, 0)
  if (!total) return []
  const top = entries.slice(0, 3)
  const rest = entries.slice(3).reduce((sum, [, count]) => sum + count, 0)
  const combined: [string, number][] =
    rest > 0 ? [...top, [otherLabel, rest]] : top
  let remaining = 100
  return combined.map(([name, count], index) => {
    const percent =
      index === combined.length - 1
        ? Math.max(0, remaining)
        : Math.round((count / total) * 100)
    remaining -= percent
    return { name, count, ratio: count / total, percent }
  })
}

export function renderCard(
  snapshot: Snapshot,
  config: Config,
  theme: Theme,
  compact = false,
  demo = false
): string {
  const p = palettes[theme]
  const type = new Typography()
  const en = config.appearance.locale === 'en'
  const label = (zh: string, english: string) => (en ? english : zh)
  const name = config.profile.name ?? snapshot.profile.name
  const login = `@${snapshot.profile.login}`
  const date = snapshot.collectedAt.slice(0, 10)
  const days = activityDays(snapshot)
  const activityTotal = days.reduce((sum, day) => sum + day.count, 0)
  const languages = summarizeLanguages(
    snapshot.totals.languages,
    label('其他', 'Other')
  )
  const width = compact ? 640 : 1440
  const height = compact ? 548 : 420
  const out: string[] = []

  const text = (
    value: string,
    x: number,
    y: number,
    size: number,
    color = p.ink,
    options: Parameters<Typography['text']>[5] = {}
  ) => out.push(type.text(value, x, y, size, color, options))

  const hline = (x: number, y: number, x2: number, color = p.divider) =>
    out.push(
      `<line x1="${round(x)}" y1="${round(y)}" x2="${round(x2)}" y2="${round(y)}" stroke="${color}" stroke-width="1.2"/>`
    )

  const rect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    radius = 0
  ) => {
    if (w <= 0 || h <= 0) return
    out.push(
      `<rect x="${round(x)}" y="${round(y)}" width="${round(w)}" height="${round(h)}" rx="${round(radius)}" fill="${fill}"/>`
    )
  }

  function renderLanguageBar(x: number, y: number, w: number, h: number): void {
    rect(x, y, w, h, p.barTrack, h / 2)
    if (!languages.length) return
    const fills = [p.ink, p.muted, p.faint, p.barTrack]
    const gap = 6
    const nonTrackCount = Math.min(languages.length, 3)
    const usable = Math.max(0, w - gap * Math.max(0, nonTrackCount - 1))
    let cursor = x
    for (let i = 0; i < nonTrackCount; i++) {
      const seg = languages[i]
      const segWidth = Math.max(h, usable * seg.ratio)
      const clamped = Math.min(segWidth, x + w - cursor)
      rect(cursor, y, clamped, h, fills[i], h / 2)
      cursor += clamped + gap
      if (cursor >= x + w) break
    }
  }

  function renderTicks(
    x: number,
    baselineY: number,
    w: number,
    maxHeight: number,
    binCount: number
  ): void {
    const bins = Array.from({ length: binCount }, (_, index) => {
      let total = 0
      const start = Math.floor((index * days.length) / binCount)
      const end = Math.floor(((index + 1) * days.length) / binCount)
      for (let i = start; i < end; i++) total += days[i]?.count ?? 0
      return total
    })
    const peak = Math.max(1, ...bins)
    const step = w / binCount
    const barW = Math.max(4, step * 0.5)
    bins.forEach((count, index) => {
      const ratio = count / peak
      const barH = count === 0 ? 4 : Math.max(7, ratio * maxHeight)
      const fill =
        count === 0 ? p.barTrack : ratio >= 0.6 ? p.ink : p.muted
      rect(
        x + index * step,
        baselineY - barH,
        barW,
        barH,
        fill,
        barW / 2
      )
    })
  }

  // Outer surface card
  out.push(
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="20" fill="${p.bg}" stroke="${p.border}" stroke-width="1.5"/>`
  )

  if (!compact) {
    // Top quiet header
    text(login, 56, 66, 21, p.muted, { weight: 'medium', maxWidth: 320 })
    const loginW = type.width(login, 21, false, false, false, false, 'medium')
    text('·', 56 + loginW + 14, 66, 21, p.faint, { weight: 'regular' })
    text(config.appearance.title, 56 + loginW + 34, 66, 21, p.faint, {
      weight: 'regular',
      maxWidth: 680
    })

    if (config.rating.enabled) {
      const gradeText = snapshot.rating.grade
      text(gradeText, 1384, 66, 21, p.ink, {
        weight: 'semibold',
        align: 'right'
      })
      const gradeW = type.width(
        gradeText,
        21,
        false,
        false,
        false,
        false,
        'semibold'
      )
      text(
        `${formatNumber(snapshot.rating.score)} ${label('分', 'pts')} ·`,
        1384 - gradeW - 10,
        66,
        19,
        p.faint,
        { weight: 'regular', align: 'right' }
      )
    } else {
      text(date, 1384, 66, 19, p.faint, { weight: 'regular', align: 'right' })
    }

    hline(56, 98, 1384)

    // Spacious 4-metric typographic row
    const metrics: [string, string, number, number][] = [
      [formatNumber(snapshot.totals.stars), label('Stars', 'Stars'), 56, 300],
      [
        formatNumber(snapshot.totals.repositories),
        label('Repositories', 'Repositories'),
        406,
        260
      ],
      [
        formatNumber(snapshot.profile.contributions),
        label('近一年贡献', 'Contributions (1y)'),
        724,
        320
      ],
      [formatNumber(snapshot.totals.forks), label('Forks', 'Forks'), 1122, 260]
    ]
    for (const [value, caption, x, maxWidth] of metrics) {
      text(value, x, 190, 62, p.ink, {
        weight: 'semibold',
        maxWidth,
        shrink: true
      })
      text(caption, x, 228, 20, p.muted, { weight: 'regular', maxWidth })
    }

    hline(56, 268, 1384)

    // Bottom left: Languages hairline + legend
    text(label('主要语言', 'Languages'), 56, 306, 18, p.faint, {
      weight: 'regular'
    })
    renderLanguageBar(56, 326, 780, 9)
    const legend = languages.length
      ? languages.map((seg) => `${seg.name} ${seg.percent}%`).join('  ·  ')
      : label('暂无语言统计', 'No language data')
    text(legend, 56, 372, 18, p.muted, {
      weight: 'regular',
      maxWidth: 780
    })

    // Bottom right: Last 12 weeks activity ticks
    text(label('过去 12 周', 'Last 12 weeks'), 976, 306, 18, p.faint, {
      weight: 'regular'
    })
    text(
      label(
        `${formatNumber(activityTotal)} 次贡献`,
        `${formatNumber(activityTotal)} contributions`
      ),
      1384,
      306,
      18,
      p.muted,
      { weight: 'regular', align: 'right', maxWidth: 230 }
    )
    renderTicks(976, 356, 408, 34, 28)
    text(
      `${demo ? label('示例 · ', 'Demo · ') : ''}${label('更新于 ', 'Updated ')}${date} UTC`,
      1384,
      384,
      16,
      p.faint,
      { weight: 'regular', align: 'right' }
    )
  } else {
    // Compact mobile card (640 x 548)
    text(login, 40, 58, 22, p.muted, { weight: 'medium', maxWidth: 320 })
    if (config.rating.enabled) {
      text(
        `${snapshot.rating.grade} · ${formatNumber(snapshot.rating.score)}`,
        600,
        58,
        21,
        p.ink,
        { weight: 'semibold', align: 'right' }
      )
    } else {
      text(date, 600, 58, 19, p.faint, { weight: 'regular', align: 'right' })
    }

    hline(40, 86, 600)

    const grid: [string, string, number, number][] = [
      [formatNumber(snapshot.totals.stars), 'Stars', 40, 162],
      [formatNumber(snapshot.totals.repositories), 'Repositories', 340, 162],
      [
        formatNumber(snapshot.profile.contributions),
        label('近一年贡献', 'Contributions (1y)'),
        40,
        282
      ],
      [formatNumber(snapshot.totals.forks), 'Forks', 340, 282]
    ]
    for (const [value, caption, x, y] of grid) {
      text(value, x, y, 52, p.ink, {
        weight: 'semibold',
        maxWidth: 260,
        shrink: true
      })
      text(caption, x, y + 32, 19, p.muted, {
        weight: 'regular',
        maxWidth: 260
      })
    }

    hline(40, 348, 600)

    renderLanguageBar(40, 376, 560, 8)
    const compactLegend = languages.length
      ? languages.map((seg) => `${seg.name} ${seg.percent}%`).join(' · ')
      : label('暂无语言统计', 'No language data')
    text(compactLegend, 40, 412, 17, p.muted, {
      weight: 'regular',
      maxWidth: 560
    })

    text(
      label(
        `过去 12 周 · ${formatNumber(activityTotal)} 次贡献`,
        `Last 12 weeks · ${formatNumber(activityTotal)} contributions`
      ),
      40,
      450,
      17,
      p.faint,
      { weight: 'regular', maxWidth: 420 }
    )
    renderTicks(40, 504, 560, 36, 21)
    text(`${demo ? 'DEMO · ' : ''}${date} UTC`, 600, 528, 15, p.faint, {
      weight: 'regular',
      align: 'right'
    })
  }

  const description = `${name}. ${snapshot.rating.grade}, ${snapshot.rating.score} points. ${snapshot.totals.stars} stars across ${snapshot.totals.repositories} public repositories. ${snapshot.profile.contributions} personal contributions in the past 365 days.`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title description"><title id="title">${escapeXml(`${name} · Star Track${demo ? ' · Demo data' : ''}`)}</title><desc id="description">${escapeXml(description)}</desc><defs>${type.defs()}</defs>${out.join('')}</svg>\n`
}
