import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDownToLine, HardDrive } from 'lucide-react'
import { DownloadManagerState, Runner } from 'common/types'
import { formatSpeed } from 'common/format'
import { StatCard } from 'frontend/components/UI'
import { useProgress } from 'frontend/state/InstallProgress'
import { useDisplayUnits } from 'frontend/state/DisplayUnits'

interface Point {
  download: number
  disk: number
}

// Steam mirrors the download speed, itch sends none, zoom pins it to 0 and
// sideload has no progress at all.
const RUNNERS_WITH_DISK_SPEED: Runner[] = ['legendary', 'gog', 'nile']

const SMOOTHING = 0.3
const SAMPLES = 100
const HEIGHT = 88

const EMPTY = {
  points: Array<Point>(SAMPLES).fill({ download: 0, disk: 0 }),
  // whether the store ever told us these
  download: false,
  disk: false
}

const COLORS = {
  download: 'var(--success, #10b981)',
  disk: 'var(--secondary, var(--accent))'
}

interface AreaProps {
  values: number[]
  max: number
  color: string
}

function smoothPoints(points: Point[]): Point[] {
  let { download, disk } = points[0]
  return points.map((point) => {
    download += SMOOTHING * (point.download - download)
    disk += SMOOTHING * (point.disk - disk)
    return { download, disk }
  })
}

/** One speed over time, stretched over the whole chart */
function Area({ values, max, color }: AreaProps) {
  const line = values
    .map((value, x) => `${x},${(HEIGHT * (1 - value / max)).toFixed(2)}`)
    .join('L')
  return (
    <>
      <path
        d={`M${line}L${values.length - 1},${HEIGHT}L0,${HEIGHT}Z`}
        fill={color}
        fillOpacity={0.15}
      />
      <path
        d={`M${line}`}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </>
  )
}

export default function ProgressHeader({
  appName,
  runner,
  state
}: {
  appName: string
  runner: Runner
  state: DownloadManagerState
}) {
  const { t } = useTranslation()
  const units = useDisplayUnits((state) => state.units)
  const progress = useProgress(appName, runner)
  const [speeds, setSpeeds] = useState(EMPTY)

  useEffect(() => {
    if (state === 'idle') {
      setSpeeds(EMPTY)
      return
    }
    const { downSpeed, diskSpeed } = progress
    setSpeeds(({ points, download, disk }) => {
      const last = points[points.length - 1]
      return {
        points: [
          ...points.slice(1),
          {
            download: downSpeed ?? last.download,
            disk: diskSpeed ?? last.disk
          }
        ],
        download: download || downSpeed !== undefined,
        disk: disk || diskSpeed !== undefined
      }
    })
  }, [progress, state])

  const chart = useMemo(() => smoothPoints(speeds.points), [speeds.points])
  const showDiskSpeed = RUNNERS_WITH_DISK_SPEED.includes(runner)
  const shown = showDiskSpeed
    ? (['disk', 'download'] as const)
    : (['download'] as const)
  // at least 1 keeps the line at the bottom while nothing downloads
  const max = Math.max(
    1,
    ...chart.flatMap((point) => shown.map((kind) => point[kind]))
  )
  const speedText = (kind: keyof Point) =>
    speeds[kind] ? formatSpeed(speeds.points[SAMPLES - 1][kind], units) : '-'

  return (
    <div className="DownloadStats">
      <div className="DownloadStats__chart">
        <svg
          viewBox={`0 0 ${SAMPLES - 1} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden
        >
          {shown.map((kind) => (
            <Area
              key={kind}
              values={chart.map((point) => point[kind])}
              max={max}
              color={COLORS[kind]}
            />
          ))}
        </svg>
      </div>

      <div
        className={`DownloadStats__cards${
          showDiskSpeed ? '' : ' DownloadStats__cards--single'
        }`}
      >
        <StatCard
          glyph={ArrowDownToLine}
          label={t('download-manager.label.speed')}
          value={speedText('download')}
          className="DownloadStats__card DownloadStats__card--download"
        />
        {showDiskSpeed && (
          <StatCard
            glyph={HardDrive}
            label={t('download-manager.label.disk-write')}
            value={speedText('disk')}
            className="DownloadStats__card DownloadStats__card--disk"
          />
        )}
      </div>
    </div>
  )
}
